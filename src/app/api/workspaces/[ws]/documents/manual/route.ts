
import { json, readJson, route, ipHash } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { manualDocSchema } from "@/lib/server/schemas";
import { enforceLimit, LIMITS } from "@/lib/server/ratelimit";
import { background } from "@/lib/server/background";
import { processQueued } from "@/lib/server/ingest/pipeline";
import { createManualDocument } from "@/lib/server/services/documents";

type P<T> = { params: Promise<T> };

export const maxDuration = 300;

export const POST = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  await enforceLimit(LIMITS.manualDoc, user.id);
  const body = await readJson(req, manualDocSchema);
  const document = await createManualDocument(user.id, ws, body, ipHash(req));
  background("process-manual", () => processQueued(ws, 3));
  return json({ document }, { status: 201 });
});
