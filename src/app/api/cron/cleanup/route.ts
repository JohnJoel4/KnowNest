import { timingSafeEqual } from "node:crypto";
import { sql } from "@/lib/server/db";
import { json } from "@/lib/server/http";

/** Daily maintenance (Vercel Cron): expired sessions, old rate-limit windows, stuck documents. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  if (!secret || auth.length !== expected.length || !timingSafeEqual(Buffer.from(auth), Buffer.from(expected))) {
    return json({ error: { code: "unauthorized", message: "Unauthorized" } }, { status: 401 });
  }
  const sessions = await sql`delete from kn.sessions where expires_at < now() returning id`;
  const limits = await sql`delete from kn.rate_limits where window_start < now() - interval '2 days' returning bucket`;
  const stuck = await sql`
    update kn.documents set status = 'queued', stage = 'queued', progress = 0
    where status = 'processing' and processing_started_at < now() - interval '30 minutes' and attempts < 5 returning id
  `;
  const security = await sql`delete from kn.security_events where created_at < now() - interval '180 days' returning id`;
  return json({ sessions: sessions.length, rateLimits: limits.length, requeued: stuck.length, securityEvents: security.length });
}
