
import { errors, json, route, ipHash } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { uuidParam } from "@/lib/server/schemas";
import { enforceLimit, LIMITS } from "@/lib/server/ratelimit";
import { background } from "@/lib/server/background";
import { processQueued } from "@/lib/server/ingest/pipeline";
import { rebuildIndex } from "@/lib/server/services/knowledge";

type P<T> = { params: Promise<T> };

export const maxDuration = 300;

export const POST = route<P<{ ws: string; kb: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, kb } = await params;
  if (!uuidParam.safeParse(kb).success) throw errors.notFound("Knowledge base not found.");
  await enforceLimit(LIMITS.process, user.id);
  const queued = await rebuildIndex(user.id, ws, kb, ipHash(req));
  background("rebuild", () => processQueued(ws, 20));
  return json({ queued });
});
