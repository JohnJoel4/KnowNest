import "server-only";
import { sql } from "../db";
import { errors } from "../http";

export type Role = "owner" | "admin" | "editor" | "viewer";

const RANK: Record<Role, number> = { viewer: 1, editor: 2, admin: 3, owner: 4 };

export function roleAtLeast(role: Role, min: Role): boolean {
  return RANK[role] >= RANK[min];
}

export interface Membership {
  workspaceId: string;
  role: Role;
}

/**
 * The single gate for tenant data. Every workspace-scoped service call goes
 * through here first, and every query after it also filters by workspace_id,
 * so a guessed id from another workspace returns "not found" rather than data.
 */
export async function requireMember(userId: string, workspaceId: string, min: Role = "viewer"): Promise<Membership> {
  if (!/^[0-9a-f-]{36}$/i.test(workspaceId)) throw errors.notFound("Workspace not found.");
  const [row] = await sql<{ role: Role }[]>`
    select role from kn.workspace_members where workspace_id = ${workspaceId} and user_id = ${userId}
  `;
  if (!row) throw errors.notFound("Workspace not found.");
  if (!roleAtLeast(row.role, min)) {
    throw errors.forbidden(
      min === "editor" ? "You have view-only access to this workspace." : "Only workspace owners and admins can do this.",
    );
  }
  return { workspaceId, role: row.role };
}

export interface AuditInput {
  workspaceId: string | null;
  actorId: string | null;
  action: string;
  targetType?: string;
  targetId?: string | null;
  detail?: Record<string, unknown>;
  ipHash?: string | null;
}

/** Append-only audit trail of security-relevant and data-changing actions. Never stores content or secrets. */
export async function audit(a: AuditInput): Promise<void> {
  await sql`
    insert into kn.audit_logs (workspace_id, actor_id, action, target_type, target_id, detail, ip_hash)
    values (${a.workspaceId}, ${a.actorId}, ${a.action}, ${a.targetType ?? null}, ${a.targetId ?? null},
            ${JSON.stringify(a.detail ?? {})}::text::jsonb, ${a.ipHash ?? null})
  `;
}
