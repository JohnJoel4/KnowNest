import "server-only";
import { sql } from "../db";
import { sha256 } from "../crypto";
import { errors } from "../http";
import { detectFileType, safeFileName, UploadRejected } from "../ingest/validate";
import { audit, requireMember } from "./access";
import { kbInWorkspace } from "./knowledge";

export interface DocumentDto {
  id: string;
  kbId: string;
  collectionId: string | null;
  title: string;
  sourceType: "upload" | "manual";
  fileName: string | null;
  fileType: string;
  sizeBytes: number;
  status: "queued" | "processing" | "ready" | "failed";
  stage: string;
  progress: number;
  error: string | null;
  warnings: string[];
  metadata: Record<string, unknown>;
  charCount: number;
  chunkCount: number;
  embedded: boolean;
  version: number;
  createdAt: string;
  updatedAt: string;
  processedAt: string | null;
  createdBy: string | null;
}

type DocRow = Record<string, unknown>;

export function toDocument(r: DocRow): DocumentDto {
  return {
    id: r.id as string,
    kbId: r.kb_id as string,
    collectionId: (r.collection_id as string) ?? null,
    title: r.title as string,
    sourceType: r.source_type as "upload" | "manual",
    fileName: (r.file_name as string) ?? null,
    fileType: r.file_type as string,
    sizeBytes: r.size_bytes as number,
    status: r.status as DocumentDto["status"],
    stage: r.stage as string,
    progress: r.progress as number,
    error: (r.error as string) ?? null,
    warnings: (r.warnings as string[]) ?? [],
    metadata: (r.metadata as Record<string, unknown>) ?? {},
    charCount: r.char_count as number,
    chunkCount: r.chunk_count as number,
    embedded: r.embedded as boolean,
    version: r.version as number,
    createdAt: new Date(r.created_at as Date).toISOString(),
    updatedAt: new Date(r.updated_at as Date).toISOString(),
    processedAt: r.processed_at ? new Date(r.processed_at as Date).toISOString() : null,
    createdBy: (r.creator_name as string) ?? null,
  };
}

const docColumns = () => sql`
  d.id, d.kb_id, d.collection_id, d.title, d.source_type, d.file_name, d.file_type, d.size_bytes, d.status, d.stage,
  d.progress, d.error, d.warnings, d.metadata, d.char_count, d.chunk_count, d.embedded, d.version, d.created_at,
  d.updated_at, d.processed_at, u.display_name as creator_name
`;

/** Workspace-scoped lookup of a single document row. */
export async function docInWorkspace(workspaceId: string, documentId: string): Promise<DocumentDto> {
  if (!/^[0-9a-f-]{36}$/i.test(documentId)) throw errors.notFound("Document not found.");
  const [row] = await sql`
    select ${docColumns()} from kn.documents d left join kn.users u on u.id = d.created_by
    where d.id = ${documentId} and d.workspace_id = ${workspaceId}
  `;
  if (!row) throw errors.notFound("Document not found.");
  return toDocument(row);
}

async function collectionInKb(workspaceId: string, kbId: string, collectionId: string | null | undefined): Promise<string | null> {
  if (!collectionId) return null;
  const [c] = await sql`select id from kn.collections where id = ${collectionId} and kb_id = ${kbId} and workspace_id = ${workspaceId}`;
  if (!c) throw errors.badRequest("That collection does not belong to this knowledge base.");
  return c.id as string;
}

function titleFromFile(name: string): string {
  return name.replace(/\.[A-Za-z0-9]{1,10}$/, "").replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 200) || "Untitled document";
}

export interface UploadInput {
  kbId: string;
  collectionId?: string | null;
  fileName: string;
  bytes: Uint8Array;
}

/** Validates an uploaded file and stores it as a queued document. Processing happens separately. */
export async function createUploadedDocument(userId: string, workspaceId: string, input: UploadInput, ipHash: string): Promise<DocumentDto> {
  await requireMember(userId, workspaceId, "editor");
  await kbInWorkspace(workspaceId, input.kbId);
  const collectionId = await collectionInKb(workspaceId, input.kbId, input.collectionId);
  const fileName = safeFileName(input.fileName);
  let fileType;
  try {
    fileType = detectFileType(fileName, input.bytes);
  } catch (err) {
    if (err instanceof UploadRejected) {
      await audit({ workspaceId, actorId: userId, action: "document.upload_rejected", detail: { reason: err.message, size: input.bytes.length }, ipHash });
      throw errors.badRequest(err.message);
    }
    throw err;
  }
  const checksum = sha256(Buffer.from(input.bytes).toString("base64"));
  const [dup] = await sql`select id, title from kn.documents where kb_id = ${input.kbId} and checksum = ${checksum} limit 1`;
  if (dup) throw errors.conflict(`This file is already in the knowledge base as "${dup.title}".`);
  const [{ total }] = await sql<{ total: string }[]>`select coalesce(sum(size_bytes), 0)::bigint as total from kn.documents where workspace_id = ${workspaceId}`;
  if (Number(total) + input.bytes.length > 500 * 1024 * 1024) throw errors.badRequest("This workspace has reached its 500 MB storage limit.");

  const doc = await sql.begin(async (tx) => {
    const [row] = await tx`
      insert into kn.documents (workspace_id, kb_id, collection_id, title, source_type, file_name, file_type, size_bytes, checksum, created_by)
      values (${workspaceId}, ${input.kbId}, ${collectionId}, ${titleFromFile(fileName)}, 'upload', ${fileName}, ${fileType},
              ${input.bytes.length}, ${checksum}, ${userId})
      returning id
    `;
    await tx`insert into kn.document_files (document_id, data) values (${row.id}, ${Buffer.from(input.bytes)})`;
    return row;
  });
  await audit({ workspaceId, actorId: userId, action: "document.upload", targetType: "document", targetId: doc.id, detail: { fileType, size: input.bytes.length }, ipHash });
  return docInWorkspace(workspaceId, doc.id);
}

/** "Add information manually": stored as Markdown and processed exactly like an uploaded file. */
export async function createManualDocument(
  userId: string,
  workspaceId: string,
  input: { kbId: string; collectionId?: string | null; title: string; content: string },
  ipHash: string,
): Promise<DocumentDto> {
  await requireMember(userId, workspaceId, "editor");
  await kbInWorkspace(workspaceId, input.kbId);
  const collectionId = await collectionInKb(workspaceId, input.kbId, input.collectionId);
  const bytes = Buffer.from(input.content, "utf8");
  const doc = await sql.begin(async (tx) => {
    const [row] = await tx`
      insert into kn.documents (workspace_id, kb_id, collection_id, title, source_type, file_type, size_bytes, checksum, created_by)
      values (${workspaceId}, ${input.kbId}, ${collectionId}, ${input.title}, 'manual', 'manual', ${bytes.length},
              ${sha256(input.content)}, ${userId})
      returning id
    `;
    await tx`insert into kn.document_files (document_id, data) values (${row.id}, ${bytes})`;
    return row;
  });
  await audit({ workspaceId, actorId: userId, action: "document.create_manual", targetType: "document", targetId: doc.id, ipHash });
  return docInWorkspace(workspaceId, doc.id);
}

/** Updates the text of a manual entry and re-indexes it. */
export async function updateManualContent(userId: string, workspaceId: string, documentId: string, content: string, ipHash: string): Promise<DocumentDto> {
  await requireMember(userId, workspaceId, "editor");
  const doc = await docInWorkspace(workspaceId, documentId);
  if (doc.sourceType !== "manual") throw errors.badRequest("Only manually added entries can be edited. Replace the file instead.");
  const bytes = Buffer.from(content, "utf8");
  await sql.begin(async (tx) => {
    await tx`update kn.document_files set data = ${bytes} where document_id = ${documentId}`;
    await tx`
      update kn.documents set size_bytes = ${bytes.length}, checksum = ${sha256(content)}, version = version + 1, status = 'queued',
        stage = 'queued', progress = 0, attempts = 0, error = null, updated_at = now()
      where id = ${documentId}
    `;
  });
  await audit({ workspaceId, actorId: userId, action: "document.edit", targetType: "document", targetId: documentId, ipHash });
  return docInWorkspace(workspaceId, documentId);
}

/** Replaces a document's file with a new version, keeping its id, title, collection and citations history. */
export async function replaceDocument(userId: string, workspaceId: string, documentId: string, fileName: string, bytes: Uint8Array, ipHash: string): Promise<DocumentDto> {
  await requireMember(userId, workspaceId, "editor");
  const doc = await docInWorkspace(workspaceId, documentId);
  if (doc.status === "processing") throw errors.conflict("This document is being processed. Try again when it finishes.");
  const clean = safeFileName(fileName);
  let fileType;
  try {
    fileType = detectFileType(clean, bytes);
  } catch (err) {
    if (err instanceof UploadRejected) throw errors.badRequest(err.message);
    throw err;
  }
  await sql.begin(async (tx) => {
    await tx`update kn.document_files set data = ${Buffer.from(bytes)} where document_id = ${documentId}`;
    await tx`
      update kn.documents set file_name = ${clean}, file_type = ${fileType}, size_bytes = ${bytes.length},
        checksum = ${sha256(Buffer.from(bytes).toString("base64"))}, version = version + 1, status = 'queued', stage = 'queued',
        progress = 0, attempts = 0, error = null, warnings = '[]'::jsonb, updated_at = now()
      where id = ${documentId}
    `;
  });
  await audit({ workspaceId, actorId: userId, action: "document.replace", targetType: "document", targetId: documentId, detail: { fileType, size: bytes.length }, ipHash });
  return docInWorkspace(workspaceId, documentId);
}

export async function requeueDocument(userId: string, workspaceId: string, documentId: string, ipHash: string): Promise<DocumentDto> {
  await requireMember(userId, workspaceId, "editor");
  const doc = await docInWorkspace(workspaceId, documentId);
  if (doc.status === "processing") return doc;
  await sql`
    update kn.documents set status = 'queued', stage = 'queued', progress = 0, attempts = 0, error = null, updated_at = now()
    where id = ${documentId} and workspace_id = ${workspaceId}
  `;
  await audit({ workspaceId, actorId: userId, action: "document.reprocess", targetType: "document", targetId: documentId, ipHash });
  return docInWorkspace(workspaceId, documentId);
}

export async function updateDocument(
  userId: string,
  workspaceId: string,
  documentId: string,
  patch: { title?: string; collectionId?: string | null },
  ipHash: string,
): Promise<DocumentDto> {
  await requireMember(userId, workspaceId, "editor");
  const doc = await docInWorkspace(workspaceId, documentId);
  const collectionId = patch.collectionId === undefined ? doc.collectionId : await collectionInKb(workspaceId, doc.kbId, patch.collectionId);
  await sql`
    update kn.documents set title = coalesce(${patch.title ?? null}, title), collection_id = ${collectionId}, updated_at = now()
    where id = ${documentId} and workspace_id = ${workspaceId}
  `;
  await audit({ workspaceId, actorId: userId, action: "document.update", targetType: "document", targetId: documentId, detail: { fields: Object.keys(patch) }, ipHash });
  return docInWorkspace(workspaceId, documentId);
}

export async function deleteDocument(userId: string, workspaceId: string, documentId: string, ipHash: string): Promise<void> {
  await requireMember(userId, workspaceId, "editor");
  const doc = await docInWorkspace(workspaceId, documentId);
  await sql`delete from kn.documents where id = ${documentId} and workspace_id = ${workspaceId}`;
  await audit({ workspaceId, actorId: userId, action: "document.delete", targetType: "document", targetId: documentId, detail: { title: doc.title }, ipHash });
}

export interface DocumentQuery {
  kbId?: string;
  collectionId?: string | "none";
  status?: string;
  q?: string;
}

/** Lists documents; `q` matches titles, file names and document content (full-text). */
export async function listDocuments(userId: string, workspaceId: string, query: DocumentQuery): Promise<DocumentDto[]> {
  await requireMember(userId, workspaceId);
  const q = query.q?.trim().slice(0, 200) || null;
  const rows = await sql`
    select ${docColumns()} from kn.documents d left join kn.users u on u.id = d.created_by
    where d.workspace_id = ${workspaceId}
      ${query.kbId ? sql`and d.kb_id = ${query.kbId}` : sql``}
      ${query.collectionId === "none" ? sql`and d.collection_id is null` : query.collectionId ? sql`and d.collection_id = ${query.collectionId}` : sql``}
      ${query.status ? sql`and d.status = ${query.status}` : sql``}
      ${
        q
          ? sql`and (d.title ilike ${"%" + q.replace(/[%_\\]/g, "\\$&") + "%"} or d.file_name ilike ${"%" + q.replace(/[%_\\]/g, "\\$&") + "%"}
                or exists (select 1 from kn.chunks c where c.document_id = d.id and c.tsv @@ websearch_to_tsquery('english', ${q})))`
          : sql``
      }
    order by d.created_at desc
    limit 500
  `;
  return rows.map(toDocument);
}

export interface PreviewDto {
  document: DocumentDto;
  text: string;
  truncated: boolean;
  chunks: { id: string; ord: number; heading: string; pageFrom: number | null; pageTo: number | null; tokenCount: number; flagged: boolean; embedded: boolean; content: string }[];
}

const PREVIEW_CHARS = 200_000;

export async function documentPreview(userId: string, workspaceId: string, documentId: string): Promise<PreviewDto> {
  await requireMember(userId, workspaceId);
  const document = await docInWorkspace(workspaceId, documentId);
  const [t] = await sql`select content from kn.document_texts where document_id = ${documentId}`;
  const text = (t?.content as string | undefined) ?? "";
  const chunks = await sql`
    select id, ord, heading, page_from, page_to, token_count, flagged, embedding is not null as embedded, content
    from kn.chunks where document_id = ${documentId} and workspace_id = ${workspaceId} order by ord limit 2000
  `;
  return {
    document,
    text: text.slice(0, PREVIEW_CHARS),
    truncated: text.length > PREVIEW_CHARS,
    chunks: chunks.map((c) => ({
      id: c.id,
      ord: c.ord,
      heading: c.heading,
      pageFrom: c.page_from,
      pageTo: c.page_to,
      tokenCount: c.token_count,
      flagged: c.flagged,
      embedded: c.embedded,
      content: c.content,
    })),
  };
}

/** Returns the original file for download, only to members of the owning workspace. */
export async function documentFile(userId: string, workspaceId: string, documentId: string) {
  await requireMember(userId, workspaceId);
  const doc = await docInWorkspace(workspaceId, documentId);
  const [f] = await sql<{ data: Buffer }[]>`select data from kn.document_files where document_id = ${documentId}`;
  if (!f) throw errors.notFound("File not found.");
  return { doc, data: f.data };
}

/** Status of a set of documents, for upload progress polling. */
export async function documentStatuses(userId: string, workspaceId: string, ids: string[]) {
  await requireMember(userId, workspaceId);
  if (!ids.length) return [];
  const rows = await sql`
    select ${docColumns()} from kn.documents d left join kn.users u on u.id = d.created_by
    where d.workspace_id = ${workspaceId} and d.id = any(${ids}::uuid[])
  `;
  return rows.map(toDocument);
}
