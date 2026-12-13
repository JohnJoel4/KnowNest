import "server-only";
import { sql } from "./db";
import { randomToken, sha256 } from "./crypto";
import { env } from "./env";
import { errors } from "./http";

export const SESSION_TTL_DAYS = 30;
const TOUCH_INTERVAL_MS = 60 * 60 * 1000;

export function sessionCookieName(): string {
  return env.isProduction ? "__Host-kn_session" : "kn_session";
}

export interface AuthUser {
  id: string;
  email: string;
  displayName: string;
  role: "user" | "admin";
  status: "active" | "suspended";
  theme: "system" | "light" | "dark";
  createdAt: string;
}

interface UserRow {
  id: string;
  email: string;
  display_name: string;
  role: "user" | "admin";
  status: "active" | "suspended";
  theme: "system" | "light" | "dark";
  created_at: Date;
}

export function toAuthUser(row: UserRow): AuthUser {
  return {
    id: row.id,
    email: row.email,
    displayName: row.display_name,
    role: row.role,
    status: row.status,
    theme: row.theme ?? "system",
    createdAt: new Date(row.created_at).toISOString(),
  };
}

export function parseCookies(header: string | null): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx === -1) continue;
    const name = part.slice(0, idx).trim();
    const value = part.slice(idx + 1).trim();
    if (name && !(name in out)) {
      try {
        out[name] = decodeURIComponent(value);
      } catch {
        out[name] = value;
      }
    }
  }
  return out;
}

export function readSessionToken(req: Request): string | null {
  const token = parseCookies(req.headers.get("cookie"))[sessionCookieName()];
  return token && /^[A-Za-z0-9_-]{20,128}$/.test(token) ? token : null;
}

export async function getSessionUser(req: Request): Promise<{ user: AuthUser; sessionId: string } | null> {
  const token = readSessionToken(req);
  if (!token) return null;
  const rows = await sql<(UserRow & { session_id: string; last_used_at: Date })[]>`
    select u.id, u.email, u.display_name, u.role, u.status, u.theme, u.created_at,
           s.id as session_id, s.last_used_at
    from kn.sessions s
    join kn.users u on u.id = s.user_id
    where s.token_hash = ${sha256(token)} and s.expires_at > now()
  `;
  const row = rows[0];
  if (!row) return null;
  if (row.status !== "active") return null;
  if (Date.now() - new Date(row.last_used_at).getTime() > TOUCH_INTERVAL_MS) {
    await sql`update kn.sessions set last_used_at = now() where id = ${row.session_id}`;
    await sql`update kn.users set last_seen_at = now() where id = ${row.id}`;
  }
  return { user: toAuthUser(row), sessionId: row.session_id };
}

export async function requireUser(req: Request): Promise<AuthUser> {
  const session = await getSessionUser(req);
  if (!session) throw errors.unauthorized();
  return session.user;
}

export async function requireAdmin(req: Request): Promise<AuthUser> {
  const user = await requireUser(req);
  if (user.role !== "admin") throw errors.forbidden();
  return user;
}

export async function createSession(userId: string, req: Request): Promise<string> {
  const token = randomToken(32);
  const userAgent = (req.headers.get("user-agent") ?? "").slice(0, 300);
  await sql`
    insert into kn.sessions (user_id, token_hash, expires_at, user_agent)
    values (${userId}, ${sha256(token)}, now() + make_interval(days => ${SESSION_TTL_DAYS}), ${userAgent})
  `;
  return token;
}

export function sessionCookie(token: string): string {
  const parts = [
    `${sessionCookieName()}=${token}`,
    "Path=/",
    "HttpOnly",
    "SameSite=Lax",
    `Max-Age=${SESSION_TTL_DAYS * 24 * 60 * 60}`,
  ];
  if (env.isProduction) parts.push("Secure");
  return parts.join("; ");
}

export function clearSessionCookie(): string {
  const parts = [`${sessionCookieName()}=`, "Path=/", "HttpOnly", "SameSite=Lax", "Max-Age=0"];
  if (env.isProduction) parts.push("Secure");
  return parts.join("; ");
}

export async function destroySession(req: Request): Promise<void> {
  const token = readSessionToken(req);
  if (token) await sql`delete from kn.sessions where token_hash = ${sha256(token)}`;
}
