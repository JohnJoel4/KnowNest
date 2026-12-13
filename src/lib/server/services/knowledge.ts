import "server-only";
import { sql } from "../db";
import { errors } from "../http";
import { getEmbeddingAdapter } from "@/lib/providers/embeddings";
import { audit, requireMember } from "./access";

export interface KnowledgeBaseDto {
  id: string;
  workspaceId: string;
  name: string;
  description: string;
  embeddingProvider: string | null;
  embeddingModel: string | null;
  createdAt: string;
  updatedAt: string;
  stats: { documents: number; ready: number; processing: number; failed: number; chunks: number; embeddedChunks: number; bytes: number };
  collections: { id: string; name: string; documents: number }[];
}

export async function listKnowledgeBases(userId: string, workspaceId: string): Promise<KnowledgeBaseDto[]> {
  await requireMember(userId, workspaceId);
  const kbs = await sql`
    select k.*,
      (select count(*)::int from kn.documents d where d.kb_id = k.id) as documents,
      (select count(*)::int from kn.documents d where d.kb_id = k.id and d.status = 'ready') as ready,
      (select count(*)::int from kn.documents d where d.kb_id = k.id and d.status in ('queued', 'processing')) as processing,
      (select count(*)::int from kn.documents d where d.kb_id = k.id and d.status = 'failed') as failed,
      (select coalesce(sum(d.size_bytes), 0)::bigint from kn.documents d where d.kb_id = k.id) as bytes,
      (select count(*)::int from kn.chunks c where c.kb_id = k.id) as chunks,
      (select count(*)::int from kn.chunks c where c.kb_id = k.id and c.embedding is not null) as embedded_chunks
    from kn.knowledge_bases k where k.workspace_id = ${workspaceId} order by k.created_at
  `;
  const cols = await sql`
    select c.id, c.kb_id, c.name, (select count(*)::int from kn.documents d where d.collection_id = c.id) as documents
    from kn.collections c where c.workspace_id = ${workspaceId} order by c.name
  `;
  return kbs.map((k) => ({
    id: k.id,
    workspaceId: k.workspace_id,
    name: k.name,
    description: k.description,
    embeddingProvider: k.embedding_provider,
    embeddingModel: k.embedding_model,
    createdAt: new Date(k.created_at).toISOString(),
    updatedAt: new Date(k.updated_at).toISOString(),
    stats: {
      documents: k.documents,
      ready: k.ready,
      processing: k.processing,
      failed: k.failed,
      chunks: k.chunks,
      embeddedChunks: k.embedded_chunks,
      bytes: Number(k.bytes),
    },
    collections: cols.filter((c) => c.kb_id === k.id).map((c) => ({ id: c.id, name: c.name, documents: c.documents })),
  }));
}

export async function getKnowledgeBase(userId: string, workspaceId: string, kbId: string): Promise<KnowledgeBaseDto> {
  const all = await listKnowledgeBases(userId, workspaceId);
  const kb = all.find((k) => k.id === kbId);
  if (!kb) throw errors.notFound("Knowledge base not found.");
  return kb;
}

/** Owner-scoped lookup used by other services; throws not found for other workspaces' ids. */
export async function kbInWorkspace(workspaceId: string, kbId: string) {
  const [kb] = await sql`select * from kn.knowledge_bases where id = ${kbId} and workspace_id = ${workspaceId}`;
  if (!kb) throw errors.notFound("Knowledge base not found.");
  return kb as { id: string; workspace_id: string; name: string; embedding_provider: string | null; embedding_model: string | null };
}

function embeddingConfig(provider: string | null | undefined) {
  if (!provider) return { provider: null, model: null };
  const adapter = getEmbeddingAdapter(provider);
  if (!adapter) throw errors.badRequest("That provider does not offer embeddings. Choose OpenAI or Google Gemini, or keyword search only.");
  return { provider: adapter.provider, model: adapter.model };
}

export async function createKnowledgeBase(
  userId: string,
  workspaceId: string,
  input: { name: string; description: string; embeddingProvider: string | null },
  ipHash: string,
): Promise<KnowledgeBaseDto> {
  await requireMember(userId, workspaceId, "editor");
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from kn.knowledge_bases where workspace_id = ${workspaceId}`;
  if (n >= 50) throw errors.badRequest("A workspace can have up to 50 knowledge bases.");
  const emb = embeddingConfig(input.embeddingProvider);
  const [kb] = await sql`
    insert into kn.knowledge_bases (workspace_id, name, description, embedding_provider, embedding_model, created_by)
    values (${workspaceId}, ${input.name}, ${input.description}, ${emb.provider}, ${emb.model}, ${userId}) returning id
  `;
  await audit({ workspaceId, actorId: userId, action: "kb.create", targetType: "knowledge_base", targetId: kb.id, detail: { embedding: emb.provider }, ipHash });
  return getKnowledgeBase(userId, workspaceId, kb.id);
}

/**
 * Updates a knowledge base. Changing the embedding provider invalidates every
 * stored vector (different models live in different vector spaces), so the
 * vectors are cleared and every document is queued for re-indexing.
 */
export async function updateKnowledgeBase(
  userId: string,
  workspaceId: string,
  kbId: string,
  patch: { name?: string; description?: string; embeddingProvider?: string | null },
  ipHash: string,
): Promise<{ kb: KnowledgeBaseDto; requeued: number }> {
  await requireMember(userId, workspaceId, "editor");
  const current = await kbInWorkspace(workspaceId, kbId);
  let requeued = 0;
  await sql.begin(async (tx) => {
    await tx`
      update kn.knowledge_bases set name = coalesce(${patch.name ?? null}, name),
        description = coalesce(${patch.description ?? null}, description), updated_at = now()
      where id = ${kbId}
    `;
    if (patch.embeddingProvider !== undefined) {
      const emb = embeddingConfig(patch.embeddingProvider);
      if (emb.provider !== current.embedding_provider) {
        await tx`
          update kn.knowledge_bases set embedding_provider = ${emb.provider}, embedding_model = ${emb.model},
            index_version = index_version + 1, updated_at = now()
          where id = ${kbId}
        `;
        await tx`update kn.chunks set embedding = null where kb_id = ${kbId}`;
        const r = await tx`
          update kn.documents set status = 'queued', stage = 'queued', progress = 0, attempts = 0, embedded = false, updated_at = now()
          where kb_id = ${kbId} and status <> 'processing' returning id
        `;
        requeued = r.length;
      }
    }
  });
  await audit({ workspaceId, actorId: userId, action: "kb.update", targetType: "knowledge_base", targetId: kbId, detail: { fields: Object.keys(patch), requeued }, ipHash });
  return { kb: await getKnowledgeBase(userId, workspaceId, kbId), requeued };
}

/** Rebuilds the index: every document in the knowledge base is re-extracted, re-chunked and re-embedded. */
export async function rebuildIndex(userId: string, workspaceId: string, kbId: string, ipHash: string): Promise<number> {
  await requireMember(userId, workspaceId, "editor");
  await kbInWorkspace(workspaceId, kbId);
  const rows = await sql`
    update kn.documents set status = 'queued', stage = 'queued', progress = 0, attempts = 0, updated_at = now()
    where kb_id = ${kbId} and workspace_id = ${workspaceId} and status <> 'processing' returning id
  `;
  await sql`update kn.knowledge_bases set index_version = index_version + 1, updated_at = now() where id = ${kbId}`;
  await audit({ workspaceId, actorId: userId, action: "kb.rebuild", targetType: "knowledge_base", targetId: kbId, detail: { documents: rows.length }, ipHash });
  return rows.length;
}

export async function deleteKnowledgeBase(userId: string, workspaceId: string, kbId: string, ipHash: string): Promise<void> {
  await requireMember(userId, workspaceId, "admin");
  const kb = await kbInWorkspace(workspaceId, kbId);
  await sql`delete from kn.knowledge_bases where id = ${kbId} and workspace_id = ${workspaceId}`;
  await audit({ workspaceId, actorId: userId, action: "kb.delete", targetType: "knowledge_base", targetId: kbId, detail: { name: kb.name }, ipHash });
}

/* ------------------------------------------------------------------ */
/* Collections                                                         */
/* ------------------------------------------------------------------ */

export async function createCollection(userId: string, workspaceId: string, kbId: string, name: string, ipHash: string) {
  await requireMember(userId, workspaceId, "editor");
  await kbInWorkspace(workspaceId, kbId);
  const [row] = await sql`
    insert into kn.collections (workspace_id, kb_id, name) values (${workspaceId}, ${kbId}, ${name})
    on conflict (kb_id, name) do nothing returning id, name
  `;
  if (!row) throw errors.conflict("A collection with this name already exists.");
  await audit({ workspaceId, actorId: userId, action: "collection.create", targetType: "collection", targetId: row.id, ipHash });
  return { id: row.id as string, name: row.name as string, documents: 0 };
}

export async function renameCollection(userId: string, workspaceId: string, collectionId: string, name: string) {
  await requireMember(userId, workspaceId, "editor");
  const rows = await sql`update kn.collections set name = ${name} where id = ${collectionId} and workspace_id = ${workspaceId} returning id`.catch((e) => {
    if (String(e?.code) === "23505") throw errors.conflict("A collection with this name already exists.");
    throw e;
  });
  if (!rows.length) throw errors.notFound("Collection not found.");
}

export async function deleteCollection(userId: string, workspaceId: string, collectionId: string, ipHash: string) {
  await requireMember(userId, workspaceId, "editor");
  // Documents are kept; they move back to "Unsorted" (collection_id set null by the foreign key).
  const rows = await sql`delete from kn.collections where id = ${collectionId} and workspace_id = ${workspaceId} returning id`;
  if (!rows.length) throw errors.notFound("Collection not found.");
  await audit({ workspaceId, actorId: userId, action: "collection.delete", targetType: "collection", targetId: collectionId, ipHash });
}
