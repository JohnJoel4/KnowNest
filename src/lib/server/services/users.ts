import "server-only";
import { sql } from "../db";
import { burnPasswordCheck, hashPassword, verifyPassword } from "../crypto";
import { env } from "../env";
import { errors, ApiError } from "../http";
import { toAuthUser, type AuthUser } from "../auth";
import { recordSecurityEvent } from "../ratelimit";

const LOCK_AFTER = 5;
const LOCK_MINUTES = 15;
const userCols = () => sql`id, email, display_name, role, status, created_at, theme`;

export async function registerUser(input: { email: string; password: string; displayName: string }, ipHash: string): Promise<AuthUser> {
  const email = input.email.trim().toLowerCase();
  const passwordHash = await hashPassword(input.password);
  const role = env.adminEmails.includes(email) ? "admin" : "user";
  const [row] = await sql`
    insert into kn.users (email, password_hash, display_name, role)
    values (${email}, ${passwordHash}, ${input.displayName}, ${role})
    on conflict (email) do nothing
    returning ${userCols()}
  `;
  if (!row) {
    await recordSecurityEvent("register_duplicate", null, ipHash);
    throw errors.conflict("An account with this email already exists. Try signing in instead.");
  }
  await recordSecurityEvent("register", row.id, ipHash);
  return toAuthUser(row as never);
}

export async function authenticate(emailRaw: string, password: string, ipHash: string): Promise<AuthUser> {
  const email = emailRaw.trim().toLowerCase();
  const [row] = await sql`select ${userCols()}, password_hash, failed_logins, locked_until from kn.users where email = ${email}`;
  const generic = new ApiError(401, "invalid_credentials", "Incorrect email or password.");
  if (!row) {
    await burnPasswordCheck(password);
    await recordSecurityEvent("login_failed", null, ipHash, { reason: "unknown_email" });
    throw generic;
  }
  if (row.locked_until && new Date(row.locked_until) > new Date()) {
    await recordSecurityEvent("login_locked", row.id, ipHash);
    throw new ApiError(423, "account_locked", `Too many failed attempts. Try again in ${LOCK_MINUTES} minutes.`);
  }
  if (!(await verifyPassword(password, row.password_hash))) {
    const failures = row.failed_logins + 1;
    await sql`
      update kn.users set failed_logins = ${failures >= LOCK_AFTER ? 0 : failures},
        locked_until = ${failures >= LOCK_AFTER ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null}
      where id = ${row.id}
    `;
    await recordSecurityEvent("login_failed", row.id, ipHash, { reason: "bad_password" });
    throw generic;
  }
  if (row.status !== "active") throw errors.forbidden("This account has been suspended.");
  await sql`update kn.users set failed_logins = 0, locked_until = null, last_seen_at = now() where id = ${row.id}`;
  await recordSecurityEvent("login", row.id, ipHash);
  return toAuthUser(row as never);
}

export async function updateProfile(userId: string, patch: { displayName?: string; theme?: "system" | "light" | "dark" }): Promise<AuthUser> {
  const [row] = await sql`
    update kn.users set display_name = coalesce(${patch.displayName ?? null}, display_name),
      theme = coalesce(${patch.theme ?? null}, theme), updated_at = now()
    where id = ${userId} returning ${userCols()}
  `;
  return toAuthUser(row as never);
}

export async function changePassword(userId: string, current: string, next: string, keepSessionId: string): Promise<void> {
  const [row] = await sql`select password_hash from kn.users where id = ${userId}`;
  if (!row || !(await verifyPassword(current, row.password_hash))) throw errors.badRequest("Current password is incorrect.");
  await sql`update kn.users set password_hash = ${await hashPassword(next)}, updated_at = now() where id = ${userId}`;
  await sql`delete from kn.sessions where user_id = ${userId} and id <> ${keepSessionId}`;
  await recordSecurityEvent("password_changed", userId, null);
}

/** Personal data export: profile, memberships and the user's own conversations. Never includes secrets. */
export async function exportUserData(userId: string) {
  const [user] = await sql`select id, email, display_name, role, theme, created_at, updated_at from kn.users where id = ${userId}`;
  const memberships = await sql`
    select w.id as workspace_id, w.name, m.role, m.created_at from kn.workspace_members m
    join kn.workspaces w on w.id = m.workspace_id where m.user_id = ${userId}
  `;
  const conversations = await sql`select id, workspace_id, kb_id, title, archived, created_at from kn.conversations where user_id = ${userId} order by created_at`;
  const messages = await sql`
    select conversation_id, role, content, provider, model, status, sources, created_at
    from kn.messages where user_id = ${userId} order by conversation_id, seq
  `;
  return {
    exportedAt: new Date().toISOString(),
    note: "API keys and password hashes are never exported. Use a workspace export for its documents.",
    user,
    memberships,
    conversations: conversations.map((c) => ({ ...c, messages: messages.filter((m) => m.conversation_id === c.id) })),
  };
}

/**
 * Deletes the account. Workspaces where the user is the only member are
 * deleted with it; where others remain and the user is the last owner, the
 * longest-standing admin (or member) becomes owner so the business keeps access.
 */
export async function deleteAccount(userId: string): Promise<{ deletedWorkspaces: number }> {
  return sql.begin(async (tx) => {
    const owned = await tx`select workspace_id from kn.workspace_members where user_id = ${userId} and role = 'owner'`;
    let deleted = 0;
    for (const { workspace_id } of owned) {
      const others = await tx`
        select user_id, role from kn.workspace_members where workspace_id = ${workspace_id} and user_id <> ${userId}
        order by case role when 'owner' then 0 when 'admin' then 1 when 'editor' then 2 else 3 end, created_at
      `;
      if (!others.length) {
        await tx`delete from kn.workspaces where id = ${workspace_id}`;
        deleted++;
      } else if (!others.some((o) => o.role === "owner")) {
        await tx`update kn.workspace_members set role = 'owner' where workspace_id = ${workspace_id} and user_id = ${others[0].user_id}`;
      }
    }
    await tx`delete from kn.users where id = ${userId}`;
    return { deletedWorkspaces: deleted };
  });
}
