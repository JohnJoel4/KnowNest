import "server-only";
import { sql } from "./db";
import { errors } from "./http";

export interface LimitRule {
  /** Logical name, e.g. "chat" or "login". */
  name: string;
  limit: number;
  windowSec: number;
}

export const LIMITS = {
  login: { name: "login", limit: 10, windowSec: 15 * 60 },
  register: { name: "register", limit: 5, windowSec: 60 * 60 },
  chat: { name: "chat", limit: 30, windowSec: 60 },
  chatDaily: { name: "chat-day", limit: 1500, windowSec: 24 * 60 * 60 },
  upload: { name: "upload", limit: 60, windowSec: 10 * 60 },
  process: { name: "process", limit: 120, windowSec: 10 * 60 },
  manualDoc: { name: "manual-doc", limit: 60, windowSec: 10 * 60 },
  workspaceCreate: { name: "ws-create", limit: 10, windowSec: 60 * 60 },
  invite: { name: "invite", limit: 30, windowSec: 60 * 60 },
  keyValidate: { name: "key-validate", limit: 20, windowSec: 10 * 60 },
  api: { name: "api", limit: 240, windowSec: 60 },
} satisfies Record<string, LimitRule>;

/**
 * Fixed-window counter stored in Postgres so limits hold across serverless
 * instances. Returns remaining requests or throws a 429 ApiError.
 */
export async function enforceLimit(rule: LimitRule, subject: string): Promise<number> {
  const now = Date.now();
  const windowStart = new Date(Math.floor(now / (rule.windowSec * 1000)) * rule.windowSec * 1000);
  const bucket = `${rule.name}:${subject}`;
  const [row] = await sql<{ count: number }[]>`
    insert into kn.rate_limits (bucket, window_start, count)
    values (${bucket}, ${windowStart}, 1)
    on conflict (bucket, window_start) do update set count = kn.rate_limits.count + 1
    returning count
  `;
  if (row.count > rule.limit) {
    if (row.count === rule.limit + 1) {
      await recordSecurityEvent("rate_limited", null, null, { rule: rule.name });
    }
    const retryAfter = Math.max(1, Math.ceil((windowStart.getTime() + rule.windowSec * 1000 - now) / 1000));
    throw errors.tooMany(retryAfter);
  }
  // Opportunistic cleanup of old windows (cheap, bounded).
  if (Math.random() < 0.01) {
    await sql`delete from kn.rate_limits where window_start < now() - interval '1 day'`;
  }
  return rule.limit - row.count;
}

export async function recordSecurityEvent(
  event: string,
  userId: string | null,
  ipHash: string | null,
  detail: Record<string, unknown> = {},
): Promise<void> {
  await sql`
    insert into kn.security_events (user_id, event, ip_hash, detail)
    values (${userId}, ${event}, ${ipHash}, ${JSON.stringify(detail)}::text::jsonb)
  `;
}
