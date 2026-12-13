
import { errors, json, route, ipHash } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { uuidParam } from "@/lib/server/schemas";
import { enforceLimit, LIMITS } from "@/lib/server/ratelimit";
import { background } from "@/lib/server/background";
import { processQueued } from "@/lib/server/ingest/pipeline";
import { MAX_FILE_BYTES } from "@/lib/server/ingest/validate";
import { createUploadedDocument, listDocuments } from "@/lib/server/services/documents";

type P<T> = { params: Promise<T> };

export const maxDuration = 300;

export const GET = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  const sp = new URL(req.url).searchParams;
  const kbId = sp.get("kbId") ?? undefined;
  const collectionId = sp.get("collectionId") ?? undefined;
  const status = sp.get("status") ?? undefined;
  if (kbId && !uuidParam.safeParse(kbId).success) throw errors.badRequest("Invalid knowledge base.");
  if (collectionId && collectionId !== "none" && !uuidParam.safeParse(collectionId).success) throw errors.badRequest("Invalid collection.");
  if (status && !["queued", "processing", "ready", "failed"].includes(status)) throw errors.badRequest("Invalid status.");
  return json({ documents: await listDocuments(user.id, ws, { kbId, collectionId, status, q: sp.get("q") ?? undefined }) });
});

/** Upload one file (multipart/form-data: kbId, collectionId?, file). Processing starts in the background. */
export const POST = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  await enforceLimit(LIMITS.upload, user.id);
  const length = Number(req.headers.get("content-length") ?? 0);
  if (length > MAX_FILE_BYTES + 64 * 1024) throw errors.badRequest("Files must be 4 MB or smaller.");
  if (!(req.headers.get("content-type") ?? "").includes("multipart/form-data")) throw errors.badRequest("Expected a file upload.");
  const form = await req.formData();
  const file = form.get("file");
  const kbId = String(form.get("kbId") ?? "");
  const collectionId = form.get("collectionId") ? String(form.get("collectionId")) : null;
  if (!(file instanceof File)) throw errors.badRequest("Choose a file to upload.");
  if (!uuidParam.safeParse(kbId).success) throw errors.badRequest("Choose a knowledge base.");
  if (collectionId && !uuidParam.safeParse(collectionId).success) throw errors.badRequest("Invalid collection.");
  if (file.size > MAX_FILE_BYTES) throw errors.badRequest("Files must be 4 MB or smaller.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const document = await createUploadedDocument(user.id, ws, { kbId, collectionId, fileName: file.name, bytes }, ipHash(req));
  background("process-upload", () => processQueued(ws, 3));
  return json({ document }, { status: 201 });
});
