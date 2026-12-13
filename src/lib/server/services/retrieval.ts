import "server-only";
import { sql } from "../db";
import { logger } from "../logger";
import { getEmbeddingAdapter } from "@/lib/providers/embeddings";
import { ProviderError } from "@/lib/providers/types";
import { getApiKey } from "./credentials";
import { recordUsage } from "./usage";

export interface Scope {
  documentIds?: string[];
  collectionId?: string;
}

export interface RetrievedChunk {
  chunkId: string;
  documentId: string;
  title: string;
  heading: string;
  pageFrom: number | null;
  pageTo: number | null;
  ord: number;
  content: string;
  score: number;
  similarity: number | null;
  keywordRank: number | null;
}

export interface RetrievalInfo {
  mode: "hybrid" | "keyword" | "summary";
  candidates: number;
  used: number;
  semanticError?: string;
  coverage?: string;
}

interface Row {
  id: string;
  document_id: string;
  title: string;
  heading: string;
  page_from: number | null;
  page_to: number | null;
  ord: number;
  content: string;
  sim?: number;
  rank?: number;
}

const RRF_K = 60;
const CANDIDATES = 24;

function scopeFilter(scope: Scope) {
  if (scope.documentIds?.length) return sql`and c.document_id = any(${scope.documentIds}::uuid[])`;
  if (scope.collectionId) return sql`and d.collection_id = ${scope.collectionId}`;
  return sql``;
}

/** Keyword search: any query term may match (OR), ranked by cover density. Stop words are dropped by the parser. */
async function keywordSearch(workspaceId: string, kbId: string, query: string, scope: Scope, limit: number): Promise<Row[]> {
  return sql<Row[]>`
    with q as (
      select to_tsquery('english', string_agg(quote_literal(lexeme), ' | ')) as tq
      from unnest(to_tsvector('english', ${query.slice(0, 2000)}))
    )
    select c.id, c.document_id, d.title, c.heading, c.page_from, c.page_to, c.ord, c.content,
           ts_rank_cd(c.tsv, q.tq, 32) as rank
    from q, kn.chunks c join kn.documents d on d.id = c.document_id
    where q.tq is not null and c.kb_id = ${kbId} and c.workspace_id = ${workspaceId} and d.status = 'ready'
      and c.tsv @@ q.tq ${scopeFilter(scope)}
    order by rank desc, c.ord
    limit ${limit}
  `;
}

let iterativeScan: Promise<boolean> | null = null;

/** pgvector added iterative index scans in 0.8.0. */
function supportsIterativeScan(): Promise<boolean> {
  iterativeScan ??= sql`select extversion from pg_extension where extname = 'vector'`
    .then(([r]) => {
      const [major, minor] = String(r?.extversion ?? "0.0").split(".").map(Number);
      return major > 0 || minor >= 8;
    })
    .catch(() => false);
  return iterativeScan;
}

async function vectorSearch(workspaceId: string, kbId: string, vector: number[], scope: Scope, limit: number): Promise<Row[]> {
  const v = `[${vector.join(",")}]`;
  const iterative = await supportsIterativeScan();
  return sql.begin(async (tx) => {
    // Keep scanning the HNSW graph until enough rows pass the workspace and scope filters
    // (pgvector 0.8+). Older versions fall back to a wider candidate list.
    if (iterative) await tx`set local hnsw.iterative_scan = relaxed_order`;
    await tx`select set_config(${"hnsw.ef_search"}, ${iterative ? "100" : "200"}, true)`;
    return tx<Row[]>`
      select c.id, c.document_id, d.title, c.heading, c.page_from, c.page_to, c.ord, c.content,
             1 - (c.embedding <=> ${v}::extensions.vector) as sim
      from kn.chunks c join kn.documents d on d.id = c.document_id
      where c.kb_id = ${kbId} and c.workspace_id = ${workspaceId} and d.status = 'ready' and c.embedding is not null
        ${scopeFilter(scope)}
      order by c.embedding <=> ${v}::extensions.vector
      limit ${limit}
    `;
  });
}

/**
 * Reciprocal rank fusion of the semantic and keyword result lists, followed
 * by a per-document cap (so one long document cannot crowd out the rest)
 * and a context budget.
 */
export function fuse(vectorRows: Row[], keywordRows: Row[], opts: { k: number; perDoc: number; charBudget: number; minSimilarity: number }): RetrievedChunk[] {
  const byId = new Map<string, RetrievedChunk>();
  const add = (rows: Row[], kind: "v" | "k") =>
    rows.forEach((r, i) => {
      if (kind === "v" && (r.sim ?? 0) < opts.minSimilarity) return;
      const cur =
        byId.get(r.id) ??
        ({
          chunkId: r.id,
          documentId: r.document_id,
          title: r.title,
          heading: r.heading,
          pageFrom: r.page_from,
          pageTo: r.page_to,
          ord: r.ord,
          content: r.content,
          score: 0,
          similarity: null,
          keywordRank: null,
        } satisfies RetrievedChunk);
      cur.score += 1 / (RRF_K + i + 1);
      if (kind === "v") cur.similarity = r.sim ?? null;
      else cur.keywordRank = r.rank ?? null;
      byId.set(r.id, cur);
    });
  add(vectorRows, "v");
  add(keywordRows, "k");
  const ranked = [...byId.values()].sort((a, b) => b.score - a.score);
  const perDoc = new Map<string, number>();
  const out: RetrievedChunk[] = [];
  let chars = 0;
  for (const c of ranked) {
    if (out.length >= opts.k) break;
    const n = perDoc.get(c.documentId) ?? 0;
    if (n >= opts.perDoc) continue;
    if (chars + c.content.length > opts.charBudget && out.length > 0) continue;
    perDoc.set(c.documentId, n + 1);
    chars += c.content.length;
    out.push(c);
  }
  return out;
}

export interface RetrieveInput {
  workspaceId: string;
  kbId: string;
  userId: string;
  conversationId?: string;
  query: string;
  scope: Scope;
  k?: number;
}

/** Hybrid retrieval: semantic (pgvector) when the knowledge base has embeddings and a key, plus keyword (Postgres FTS). */
export async function retrieve(input: RetrieveInput): Promise<{ chunks: RetrievedChunk[]; info: RetrievalInfo }> {
  const [kb] = await sql`select embedding_provider from kn.knowledge_bases where id = ${input.kbId} and workspace_id = ${input.workspaceId}`;
  const k = input.k ?? 8;
  const scopedDocs = input.scope.documentIds?.length ?? 0;
  const perDoc = scopedDocs === 1 ? k : scopedDocs > 1 ? Math.max(2, Math.ceil(k / scopedDocs) + 1) : 4;

  let vectorRows: Row[] = [];
  let semanticError: string | undefined;
  const adapter = getEmbeddingAdapter(kb?.embedding_provider);
  if (adapter) {
    const apiKey = await getApiKey(input.workspaceId, adapter.provider);
    if (apiKey) {
      const started = Date.now();
      try {
        const { vectors, inputTokens } = await adapter.embed(apiKey, [input.query], "query", AbortSignal.timeout(15_000));
        vectorRows = await vectorSearch(input.workspaceId, input.kbId, vectors[0], input.scope, CANDIDATES);
        await recordUsage({ workspaceId: input.workspaceId, userId: input.userId, conversationId: input.conversationId, provider: adapter.provider, model: adapter.model, kind: "query", success: true, inputTokens: inputTokens ?? Math.ceil(input.query.length / 4), latencyMs: Date.now() - started });
      } catch (err) {
        semanticError = err instanceof ProviderError ? err.userMessage : "Semantic search is temporarily unavailable.";
        if (!(err instanceof ProviderError)) logger.error("vector_search_failed", { error: err instanceof Error ? err.message : String(err) });
        await recordUsage({ workspaceId: input.workspaceId, userId: input.userId, conversationId: input.conversationId, provider: adapter.provider, model: adapter.model, kind: "query", success: false, errorCode: err instanceof ProviderError ? err.code : "unknown", latencyMs: Date.now() - started });
      }
    } else {
      semanticError = `No ${adapter.provider} key is connected, so only keyword search was used.`;
    }
  }
  const keywordRows = await keywordSearch(input.workspaceId, input.kbId, input.query, input.scope, CANDIDATES);
  const chunks = fuse(vectorRows, keywordRows, { k, perDoc, charBudget: 18_000, minSimilarity: adapter?.provider === "mock" ? 0.2 : 0.15 });
  return {
    chunks,
    info: { mode: vectorRows.length ? "hybrid" : "keyword", candidates: new Set([...vectorRows, ...keywordRows].map((r) => r.id)).size, used: chunks.length, semanticError },
  };
}

/**
 * Context for summaries: the chunks of the scoped documents in reading order.
 * When everything does not fit, each document gets an equal share and its
 * chunks are sampled evenly (first and last always included).
 */
export async function summaryContext(workspaceId: string, kbId: string, scope: Scope, budget = 48_000): Promise<{ chunks: RetrievedChunk[]; info: RetrievalInfo }> {
  const rows = await sql<Row[]>`
    select c.id, c.document_id, d.title, c.heading, c.page_from, c.page_to, c.ord, c.content
    from kn.chunks c join kn.documents d on d.id = c.document_id
    where c.kb_id = ${kbId} and c.workspace_id = ${workspaceId} and d.status = 'ready' ${scopeFilter(scope)}
    order by d.created_at, c.document_id, c.ord
    limit 5000
  `;
  const docs = new Map<string, Row[]>();
  for (const r of rows) {
    if (!docs.has(r.document_id)) docs.set(r.document_id, []);
    docs.get(r.document_id)!.push(r);
  }
  const docList = [...docs.values()].slice(0, 40);
  const share = Math.floor(budget / Math.max(1, docList.length));
  const out: RetrievedChunk[] = [];
  let included = 0;
  for (const list of docList) {
    const total = list.reduce((n, r) => n + r.content.length, 0);
    let picked = list;
    if (total > share) {
      const avg = total / list.length;
      const n = Math.max(1, Math.floor(share / avg));
      picked = n >= list.length ? list : Array.from({ length: n }, (_, i) => list[Math.round((i * (list.length - 1)) / Math.max(1, n - 1))]);
      picked = [...new Map(picked.map((r) => [r.id, r])).values()];
    }
    included += picked.length;
    for (const r of picked) {
      out.push({ chunkId: r.id, documentId: r.document_id, title: r.title, heading: r.heading, pageFrom: r.page_from, pageTo: r.page_to, ord: r.ord, content: r.content, score: 1, similarity: null, keywordRank: null });
    }
  }
  const coverage =
    included < rows.length || docs.size > docList.length
      ? `Covers ${included} of ${rows.length} passages across ${docList.length} of ${docs.size} document(s); long documents were sampled.`
      : `Covers all ${rows.length} passages across ${docs.size} document(s).`;
  return { chunks: out, info: { mode: "summary", candidates: rows.length, used: out.length, coverage } };
}
