
import { errors, readJson, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { chatSchema } from "@/lib/server/schemas";
import { enforceLimit, LIMITS } from "@/lib/server/ratelimit";
import { runChat, type ChatEvent } from "@/lib/server/services/chat";
import { isProviderId } from "@/lib/providers/registry";
import { logger } from "@/lib/server/logger";

type P<T> = { params: Promise<T> };

export const maxDuration = 300;

/**
 * Streams a RAG answer as newline-delimited JSON events (see ChatEvent).
 * Aborting the request stops generation and keeps the partial answer.
 */
export const POST = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  await enforceLimit(LIMITS.chat, user.id);
  await enforceLimit(LIMITS.chatDaily, user.id);
  const body = await readJson(req, chatSchema);
  if (!isProviderId(body.provider)) throw errors.badRequest("Unknown provider.");

  const controller = new AbortController();
  req.signal.addEventListener("abort", () => controller.abort());
  const events = runChat({ userId: user.id, workspaceId: ws, ...body, provider: body.provider }, controller.signal);
  // Run setup (membership, key lookup, persistence) before streaming so errors get proper status codes.
  const first = await events.next();
  const encoder = new TextEncoder();
  const encode = (e: ChatEvent) => encoder.encode(`${JSON.stringify(e)}\n`);

  const stream = new ReadableStream<Uint8Array>({
    start(c) {
      if (!first.done) c.enqueue(encode(first.value));
    },
    async pull(c) {
      try {
        const { value, done } = await events.next();
        if (done) c.close();
        else c.enqueue(encode(value));
      } catch (err) {
        logger.error("chat_stream_error", { error: err instanceof Error ? err.message : String(err) });
        c.error(err);
      }
    },
    async cancel() {
      controller.abort();
      try {
        while (!(await events.next()).done) {
          /* drain so the partial answer is saved as "stopped" */
        }
      } catch {
        /* ignore */
      }
    },
  });
  return new Response(stream, {
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store, no-transform", "X-Accel-Buffering": "no" },
  });
});
