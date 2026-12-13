
import { errors, json, route, ipHash } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { uuidParam } from "@/lib/server/schemas";
import { enforceLimit, LIMITS } from "@/lib/server/ratelimit";
import { background } from "@/lib/server/background";
import { processQueued } from "@/lib/server/ingest/pipeline";
import { MAX_FILE_BYTES } from "@/lib/server/ingest/validate";
import { replaceDocument } from "@/lib/server/services/documents";

type P<T> = { params: Promise<T> };

export const maxDuration = 300;

export const POST = route<P<{ ws: string; doc: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, doc } = await params;
  if (!uuidParam.safeParse(doc).success) throw errors.notFound("Document not found.");
  await enforceLimit(LIMITS.upload, user.id);
  if (!(req.headers.get("content-type") ?? "").includes("multipart/form-data")) throw errors.badRequest("Expected a file upload.");
  const form = await req.formData();
  const file = form.get("file");
  if (!(file instanceof File)) throw errors.badRequest("Choose a file to upload.");
  if (file.size > MAX_FILE_BYTES) throw errors.badRequest("Files must be 4 MB or smaller.");
  const document = await replaceDocument(user.id, ws, doc, file.name, new Uint8Array(await file.arrayBuffer()), ipHash(req));
  background("process-replace", () => processQueued(ws, 3));
  return json({ document });
});
