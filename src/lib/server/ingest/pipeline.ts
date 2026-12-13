import "server-only";
import { sql } from "../db";
import { logger } from "../logger";
import { embedAll, getEmbeddingAdapter } from "@/lib/providers/embeddings";
import { ProviderError } from "@/lib/providers/types";
import { getApiKey } from "../services/credentials";
import { recordUsage } from "../services/usage";
import { blocksToText, chunkBlocks, cleanBlocks, embeddingInput } from "./chunk";
import { extract, ExtractionError } from "./extract";
import { deriveMetadata } from "./metadata";
import { looksLikeInjection } from "./safety";
import type { FileType } from "./validate";

/** A document stuck in "processing" longer than this is assumed to have crashed and can be claimed again. */
const STALE_MINUTES = 10;
const MAX_ATTEMPTS = 5;

interface ClaimedDoc {
  id: string;
  workspace_id: string;
  kb_id: string;
  title: string;
  file_type: FileType;
  embedding_provider: string | null;
  embedding_model: string | null;
  created_by: string | null;
}

async function setStage(id: string, stage: string, progress: number) {
  await sql`update kn.documents set stage = ${stage}, progress = ${progress}, updated_at = now() where id = ${id}`;
}

/** Atomically moves a queued (or stale) document to "processing" so only one worker handles it. */
async function claim(documentId: string): Promise<ClaimedDoc | null> {
  const [row] = await sql<ClaimedDoc[]>`
    with claimed as (
      update kn.documents d set status = 'processing', stage = 'extracting', progress = 5, error = null,
        attempts = d.attempts + 1, processing_started_at = now(), updated_at = now()
      where d.id = ${documentId} and d.attempts < ${MAX_ATTEMPTS}
        and (d.status = 'queued' or (d.status = 'processing' and d.processing_started_at < now() - make_interval(mins => ${STALE_MINUTES})))
      returning d.*
    )
    select c.id, c.workspace_id, c.kb_id, c.title, c.file_type, c.created_by, k.embedding_provider, k.embedding_model
    from claimed c join kn.knowledge_bases k on k.id = c.kb_id
  `;
  return row ?? null;
}

export interface ProcessResult {
  status: "ready" | "failed" | "skipped";
  chunks?: number;
  embedded?: boolean;
  error?: string;
}

/**
 * The ingestion pipeline: extract → clean → derive metadata → chunk → flag
 * suspicious text → store chunks (keyword index) → embed (vector index).
 * Progress is written to the document row so the UI can show live status.
 */
export async function processDocument(documentId: string): Promise<ProcessResult> {
  const doc = await claim(documentId);
  if (!doc) return { status: "skipped" };
  const warnings: string[] = [];
  try {
    const [file] = await sql<{ data: Buffer }[]>`select data from kn.document_files where document_id = ${doc.id}`;
    if (!file) throw new ExtractionError("The original file is missing. Upload it again.");

    const extracted = await extract(doc.file_type, new Uint8Array(file.data));
    warnings.push(...extracted.warnings);
    await setStage(doc.id, "cleaning", 25);
    const blocks = cleanBlocks(extracted.blocks);
    if (!blocks.length) throw new ExtractionError("No readable text was left after cleaning this document.");
    const metadata = deriveMetadata(blocks, extracted.meta);
    const preview = blocksToText(blocks);

    await setStage(doc.id, "chunking", 40);
    const chunks = chunkBlocks(blocks);
    const flagged = chunks.filter((c) => looksLikeInjection(c.content)).length;
    if (flagged) {
      warnings.push(`${flagged} passage(s) contain instruction-like text (possible prompt injection). They are treated as plain data when answering.`);
    }

    // Keyword index first: the document is searchable even if embedding fails later.
    const chunkIds = await sql.begin(async (tx) => {
      await tx`delete from kn.chunks where document_id = ${doc.id}`;
      await tx`
        insert into kn.document_texts (document_id, content) values (${doc.id}, ${preview})
        on conflict (document_id) do update set content = excluded.content
      `;
      const ids: string[] = [];
      for (let i = 0; i < chunks.length; i += 500) {
        const rows = chunks.slice(i, i + 500).map((c) => ({
          workspace_id: doc.workspace_id,
          kb_id: doc.kb_id,
          document_id: doc.id,
          ord: c.ord,
          content: c.content,
          heading: c.heading,
          page_from: c.pageFrom,
          page_to: c.pageTo,
          char_start: c.charStart,
          token_count: c.tokenCount,
          flagged: looksLikeInjection(c.content),
        }));
        const inserted = await tx`insert into kn.chunks ${tx(rows)} returning id, ord`;
        ids.push(...[...inserted].sort((a, b) => a.ord - b.ord).map((r) => r.id as string));
      }
      return ids;
    });

    let embedded = false;
    const adapter = getEmbeddingAdapter(doc.embedding_provider);
    if (adapter && chunks.length) {
      const apiKey = await getApiKey(doc.workspace_id, adapter.provider);
      if (!apiKey) {
        warnings.push(`Semantic search is off for this document: connect a ${adapter.provider} key in Settings → AI providers, then reprocess. Keyword search works now.`);
      } else {
        await setStage(doc.id, "embedding", 50);
        const started = Date.now();
        try {
          const inputs = chunks.map((c) => embeddingInput(doc.title, c));
          const result = await embedAll(adapter, apiKey, inputs, "document", async (done, total) => {
            await setStage(doc.id, "embedding", 50 + Math.round((done / total) * 45));
          });
          for (let i = 0; i < chunkIds.length; i += 200) {
            const ids = chunkIds.slice(i, i + 200);
            const vecs = result.vectors.slice(i, i + 200).map((v) => `[${v.join(",")}]`);
            await sql`
              update kn.chunks c set embedding = v.e::extensions.vector
              from (select unnest(${ids}::uuid[]) as id, unnest(${vecs}::text[]) as e) v
              where c.id = v.id and c.document_id = ${doc.id}
            `;
          }
          embedded = true;
          await recordUsage({ workspaceId: doc.workspace_id, userId: doc.created_by, documentId: doc.id, provider: adapter.provider, model: adapter.model, kind: "embed", success: true, inputTokens: result.inputTokens ?? Math.ceil(inputs.join("").length / 4), latencyMs: Date.now() - started });
        } catch (err) {
          const pe = err instanceof ProviderError ? err : null;
          await recordUsage({ workspaceId: doc.workspace_id, userId: doc.created_by, documentId: doc.id, provider: adapter.provider, model: adapter.model, kind: "embed", success: false, errorCode: pe?.code ?? "unknown", latencyMs: Date.now() - started });
          warnings.push(`Semantic indexing failed (${pe ? pe.userMessage : "unexpected error"}). Keyword search still works; reprocess to retry.`);
        }
      }
    } else if (!adapter) {
      warnings.push("This knowledge base uses keyword search only. Choose an embedding provider in the knowledge base settings for semantic search.");
    }

    await sql`
      update kn.documents set status = 'ready', stage = 'ready', progress = 100, error = null,
        warnings = ${JSON.stringify(warnings)}::text::jsonb, metadata = ${JSON.stringify(metadata)}::text::jsonb,
        char_count = ${preview.length}, chunk_count = ${chunks.length}, embedded = ${embedded},
        processed_at = now(), updated_at = now()
      where id = ${doc.id}
    `;
    return { status: "ready", chunks: chunks.length, embedded };
  } catch (err) {
    const message =
      err instanceof ExtractionError
        ? err.message
        : "Processing failed unexpectedly. Try reprocessing; if it fails again, re-save the file in another format (for example PDF or DOCX).";
    if (!(err instanceof ExtractionError)) logger.error("document_processing_failed", { documentId: doc.id, error: err instanceof Error ? err.message : String(err) });
    await sql`
      update kn.documents set status = 'failed', stage = 'failed', progress = 100, error = ${message},
        warnings = ${JSON.stringify(warnings)}::text::jsonb, updated_at = now()
      where id = ${doc.id}
    `;
    return { status: "failed", error: message };
  }
}

/** Processes queued documents of a workspace one after another (bounded per call). */
export async function processQueued(workspaceId: string, limit = 5): Promise<number> {
  const rows = await sql<{ id: string }[]>`
    select id from kn.documents
    where workspace_id = ${workspaceId} and attempts < ${MAX_ATTEMPTS}
      and (status = 'queued' or (status = 'processing' and processing_started_at < now() - make_interval(mins => ${STALE_MINUTES})))
    order by created_at limit ${limit}
  `;
  let n = 0;
  for (const r of rows) {
    const res = await processDocument(r.id);
    if (res.status !== "skipped") n++;
  }
  return n;
}
