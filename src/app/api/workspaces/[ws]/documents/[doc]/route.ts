
import { errors, json, readJson, route, ipHash } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { documentPatchSchema, uuidParam } from "@/lib/server/schemas";
import { background } from "@/lib/server/background";
import { processQueued } from "@/lib/server/ingest/pipeline";
import { deleteDocument, documentPreview, updateDocument, updateManualContent } from "@/lib/server/services/documents";

type P<T> = { params: Promise<T> };

export const maxDuration = 300;

function check(doc: string) {
  if (!uuidParam.safeParse(doc).success) throw errors.notFound("Document not found.");
}

export const GET = route<P<{ ws: string; doc: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, doc } = await params;
  check(doc);
  return json(await documentPreview(user.id, ws, doc));
});

export const PATCH = route<P<{ ws: string; doc: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, doc } = await params;
  check(doc);
  const { content, ...rest } = await readJson(req, documentPatchSchema);
  let document = Object.keys(rest).length ? await updateDocument(user.id, ws, doc, rest, ipHash(req)) : null;
  if (content !== undefined) {
    document = await updateManualContent(user.id, ws, doc, content, ipHash(req));
    background("process-edit", () => processQueued(ws, 3));
  }
  if (!document) throw errors.badRequest("Nothing to update.");
  return json({ document });
});

export const DELETE = route<P<{ ws: string; doc: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, doc } = await params;
  check(doc);
  await deleteDocument(user.id, ws, doc, ipHash(req));
  return json({ ok: true });
});
