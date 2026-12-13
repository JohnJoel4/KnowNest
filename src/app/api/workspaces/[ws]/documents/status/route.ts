
import { json, readJson, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { statusQuerySchema } from "@/lib/server/schemas";
import { enforceLimit, LIMITS } from "@/lib/server/ratelimit";
import { background } from "@/lib/server/background";
import { processQueued } from "@/lib/server/ingest/pipeline";
import { documentStatuses } from "@/lib/server/services/documents";

type P<T> = { params: Promise<T> };

export const maxDuration = 300;

/**
 * Polled by the UI while documents are being indexed. Also nudges the queue,
 * so processing resumes even if the instance that accepted an upload was recycled.
 */
export const POST = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  await enforceLimit(LIMITS.api, user.id);
  const { ids } = await readJson(req, statusQuerySchema);
  const documents = await documentStatuses(user.id, ws, ids);
  if (documents.some((d) => d.status === "queued" && Date.now() - new Date(d.updatedAt).getTime() > 4000)) {
    background("process-poll", () => processQueued(ws, 3));
  }
  return json({ documents });
});
