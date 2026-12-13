
import { errors, json, route, ipHash } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { uuidParam } from "@/lib/server/schemas";
import { enforceLimit, LIMITS } from "@/lib/server/ratelimit";
import { background } from "@/lib/server/background";
import { processQueued } from "@/lib/server/ingest/pipeline";
import { requeueDocument } from "@/lib/server/services/documents";

type P<T> = { params: Promise<T> };

export const maxDuration = 300;

/** Reprocess: re-extract, re-chunk and re-embed one document. */
export const POST = route<P<{ ws: string; doc: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, doc } = await params;
  if (!uuidParam.safeParse(doc).success) throw errors.notFound("Document not found.");
  await enforceLimit(LIMITS.process, user.id);
  const document = await requeueDocument(user.id, ws, doc, ipHash(req));
  background("reprocess", () => processQueued(ws, 3));
  return json({ document });
});
