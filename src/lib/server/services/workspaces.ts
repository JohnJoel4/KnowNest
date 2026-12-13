import "server-only";
import { sql } from "../db";
import { errors } from "../http";
import { audit, requireMember, roleAtLeast, type Role } from "./access";

export const CATEGORIES = [
  { id: "restaurant", label: "Restaurant & food service" },
  { id: "retail", label: "Supermarket & retail" },
  { id: "healthcare", label: "Clinic & healthcare" },
  { id: "professional", label: "Professional services" },
  { id: "education", label: "Education & training" },
  { id: "hospitality", label: "Hotel & hospitality" },
  { id: "technology", label: "Software & technology" },
  { id: "manufacturing", label: "Manufacturing & field service" },
  { id: "nonprofit", label: "Nonprofit & community" },
  { id: "other", label: "Other" },
] as const;

export type CategoryId = (typeof CATEGORIES)[number]["id"];

export interface WorkspaceDto {
  id: string;
  name: string;
  description: string;
  category: string;
  instructions: string;
  defaultProvider: string | null;
  defaultModel: string | null;
  role: Role;
  createdAt: string;
  counts?: { knowledgeBases: number; documents: number; members: number };
}

interface WsRow {
  id: string;
  name: string;
  description: string;
  category: string;
  instructions: string;
  default_provider: string | null;
  default_model: string | null;
  role: Role;
  created_at: Date;
  kb_count?: number;
  doc_count?: number;
  member_count?: number;
}

function toDto(r: WsRow): WorkspaceDto {
  return {
    id: r.id,
    name: r.name,
    description: r.description,
    category: r.category,
    instructions: r.instructions,
    defaultProvider: r.default_provider,
    defaultModel: r.default_model,
    role: r.role,
    createdAt: new Date(r.created_at).toISOString(),
    counts:
      r.kb_count != null ? { knowledgeBases: r.kb_count, documents: r.doc_count ?? 0, members: r.member_count ?? 0 } : undefined,
  };
}

export async function listWorkspaces(userId: string): Promise<WorkspaceDto[]> {
  const rows = await sql<WsRow[]>`
    select w.*, m.role,
      (select count(*)::int from kn.knowledge_bases k where k.workspace_id = w.id) as kb_count,
      (select count(*)::int from kn.documents d where d.workspace_id = w.id) as doc_count,
      (select count(*)::int from kn.workspace_members x where x.workspace_id = w.id) as member_count
    from kn.workspaces w join kn.workspace_members m on m.workspace_id = w.id and m.user_id = ${userId}
    order by w.created_at
  `;
  return rows.map(toDto);
}

export async function getWorkspace(userId: string, workspaceId: string): Promise<WorkspaceDto> {
  await requireMember(userId, workspaceId);
  const [row] = await sql<WsRow[]>`
    select w.*, m.role from kn.workspaces w
    join kn.workspace_members m on m.workspace_id = w.id and m.user_id = ${userId}
    where w.id = ${workspaceId}
  `;
  if (!row) throw errors.notFound("Workspace not found.");
  return toDto(row);
}

export async function createWorkspace(
  userId: string,
  input: { name: string; description: string; category: string },
  ipHash: string,
): Promise<WorkspaceDto> {
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from kn.workspace_members where user_id = ${userId} and role = 'owner'`;
  if (n >= 20) throw errors.badRequest("You can own up to 20 workspaces.");
  const ws = await sql.begin(async (tx) => {
    const [w] = await tx<WsRow[]>`
      insert into kn.workspaces (name, description, category, created_by)
      values (${input.name}, ${input.description}, ${input.category}, ${userId}) returning *
    `;
    await tx`insert into kn.workspace_members (workspace_id, user_id, role) values (${w.id}, ${userId}, 'owner')`;
    return w;
  });
  await audit({ workspaceId: ws.id, actorId: userId, action: "workspace.create", targetType: "workspace", targetId: ws.id, ipHash });
  return toDto({ ...ws, role: "owner" });
}

export async function updateWorkspace(
  userId: string,
  workspaceId: string,
  patch: { name?: string; description?: string; category?: string; instructions?: string; defaultProvider?: string | null; defaultModel?: string | null },
  ipHash: string,
): Promise<WorkspaceDto> {
  const m = await requireMember(userId, workspaceId, "editor");
  const settingsOnly = patch.defaultProvider !== undefined || patch.defaultModel !== undefined;
  const profileChange = patch.name !== undefined || patch.description !== undefined || patch.category !== undefined || patch.instructions !== undefined;
  if (profileChange && !roleAtLeast(m.role, "admin")) throw errors.forbidden("Only workspace owners and admins can change workspace details.");
  await sql`
    update kn.workspaces set
      name = coalesce(${patch.name ?? null}, name),
      description = coalesce(${patch.description ?? null}, description),
      category = coalesce(${patch.category ?? null}, category),
      instructions = coalesce(${patch.instructions ?? null}, instructions),
      default_provider = case when ${settingsOnly} then ${patch.defaultProvider ?? null} else default_provider end,
      default_model = case when ${settingsOnly} then ${patch.defaultModel ?? null} else default_model end,
      updated_at = now()
    where id = ${workspaceId}
  `;
  if (profileChange) await audit({ workspaceId, actorId: userId, action: "workspace.update", targetType: "workspace", targetId: workspaceId, detail: { fields: Object.keys(patch) }, ipHash });
  return getWorkspace(userId, workspaceId);
}

export async function deleteWorkspace(userId: string, workspaceId: string, ipHash: string): Promise<void> {
  await requireMember(userId, workspaceId, "owner");
  // Cascades to members, credentials, knowledge bases, documents, files, chunks, conversations, usage and audit rows.
  await sql`delete from kn.workspaces where id = ${workspaceId}`;
  await sql`
    insert into kn.security_events (user_id, event, ip_hash, detail)
    values (${userId}, 'workspace_deleted', ${ipHash}, ${JSON.stringify({ workspaceId })}::text::jsonb)
  `;
}

/* ------------------------------------------------------------------ */
/* Members                                                             */
/* ------------------------------------------------------------------ */

export interface MemberDto {
  userId: string;
  email: string;
  displayName: string;
  role: Role;
  joinedAt: string;
}

export async function listMembers(userId: string, workspaceId: string): Promise<MemberDto[]> {
  await requireMember(userId, workspaceId);
  const rows = await sql`
    select m.user_id, u.email, u.display_name, m.role, m.created_at
    from kn.workspace_members m join kn.users u on u.id = m.user_id
    where m.workspace_id = ${workspaceId}
    order by case m.role when 'owner' then 0 when 'admin' then 1 when 'editor' then 2 else 3 end, m.created_at
  `;
  return rows.map((r) => ({ userId: r.user_id, email: r.email, displayName: r.display_name, role: r.role, joinedAt: new Date(r.created_at).toISOString() }));
}

/**
 * Adds an existing KnowNest account to the workspace. To avoid leaking which
 * emails are registered, an unknown email gets the same generic answer.
 */
export async function addMember(userId: string, workspaceId: string, email: string, role: Role, ipHash: string): Promise<MemberDto[]> {
  const me = await requireMember(userId, workspaceId, "admin");
  if (role === "owner" && me.role !== "owner") throw errors.forbidden("Only owners can add other owners.");
  const [target] = await sql`select id from kn.users where email = ${email.trim().toLowerCase()} and status = 'active'`;
  if (!target) {
    throw errors.badRequest("We couldn't add that person. Ask them to create a KnowNest account with this email first, then try again.");
  }
  const inserted = await sql`
    insert into kn.workspace_members (workspace_id, user_id, role) values (${workspaceId}, ${target.id}, ${role})
    on conflict do nothing returning user_id
  `;
  if (!inserted.length) throw errors.conflict("That person is already a member of this workspace.");
  await audit({ workspaceId, actorId: userId, action: "member.add", targetType: "user", targetId: target.id, detail: { role }, ipHash });
  return listMembers(userId, workspaceId);
}

async function ownerCount(workspaceId: string): Promise<number> {
  const [{ n }] = await sql<{ n: number }[]>`select count(*)::int as n from kn.workspace_members where workspace_id = ${workspaceId} and role = 'owner'`;
  return n;
}

export async function updateMemberRole(userId: string, workspaceId: string, memberId: string, role: Role, ipHash: string): Promise<MemberDto[]> {
  const me = await requireMember(userId, workspaceId, "admin");
  const [target] = await sql<{ role: Role }[]>`select role from kn.workspace_members where workspace_id = ${workspaceId} and user_id = ${memberId}`;
  if (!target) throw errors.notFound("Member not found.");
  if ((target.role === "owner" || role === "owner") && me.role !== "owner") throw errors.forbidden("Only owners can change owner access.");
  if (target.role === "owner" && role !== "owner" && (await ownerCount(workspaceId)) <= 1) {
    throw errors.badRequest("A workspace needs at least one owner. Make someone else an owner first.");
  }
  await sql`update kn.workspace_members set role = ${role} where workspace_id = ${workspaceId} and user_id = ${memberId}`;
  await audit({ workspaceId, actorId: userId, action: "member.role", targetType: "user", targetId: memberId, detail: { from: target.role, to: role }, ipHash });
  return listMembers(userId, workspaceId);
}

export async function removeMember(userId: string, workspaceId: string, memberId: string, ipHash: string): Promise<void> {
  const self = memberId === userId;
  const me = await requireMember(userId, workspaceId, self ? "viewer" : "admin");
  const [target] = await sql<{ role: Role }[]>`select role from kn.workspace_members where workspace_id = ${workspaceId} and user_id = ${memberId}`;
  if (!target) throw errors.notFound("Member not found.");
  if (target.role === "owner" && !self && me.role !== "owner") throw errors.forbidden("Only owners can remove an owner.");
  if (target.role === "owner" && (await ownerCount(workspaceId)) <= 1) {
    throw errors.badRequest("The last owner can't leave. Transfer ownership or delete the workspace instead.");
  }
  await sql`delete from kn.workspace_members where workspace_id = ${workspaceId} and user_id = ${memberId}`;
  await audit({ workspaceId, actorId: userId, action: self ? "member.leave" : "member.remove", targetType: "user", targetId: memberId, ipHash });
}

/* ------------------------------------------------------------------ */
/* Export                                                              */
/* ------------------------------------------------------------------ */

/** Full workspace export (documents with extracted text, conversations, audit log). Never includes API keys or file bytes. */
export async function exportWorkspace(userId: string, workspaceId: string, ipHash: string) {
  await requireMember(userId, workspaceId, "admin");
  const [workspace] = await sql`select id, name, description, category, instructions, created_at from kn.workspaces where id = ${workspaceId}`;
  const members = await listMembers(userId, workspaceId);
  const knowledgeBases = await sql`select id, name, description, embedding_provider, embedding_model, created_at from kn.knowledge_bases where workspace_id = ${workspaceId}`;
  const collections = await sql`select id, kb_id, name from kn.collections where workspace_id = ${workspaceId}`;
  const documents = await sql`
    select d.id, d.kb_id, d.collection_id, d.title, d.source_type, d.file_name, d.file_type, d.size_bytes, d.status,
      d.error, d.metadata, d.chunk_count, d.created_at, t.content as extracted_text
    from kn.documents d left join kn.document_texts t on t.document_id = d.id
    where d.workspace_id = ${workspaceId} order by d.created_at
  `;
  const conversations = await sql`select id, kb_id, user_id, title, archived, created_at from kn.conversations where workspace_id = ${workspaceId} order by created_at`;
  const messages = await sql`
    select conversation_id, role, content, provider, model, status, sources, created_at
    from kn.messages where workspace_id = ${workspaceId} order by conversation_id, seq
  `;
  const auditLog = await sql`select action, actor_id, target_type, target_id, detail, created_at from kn.audit_logs where workspace_id = ${workspaceId} order by created_at`;
  await audit({ workspaceId, actorId: userId, action: "workspace.export", targetType: "workspace", targetId: workspaceId, ipHash });
  return {
    exportedAt: new Date().toISOString(),
    note: "API keys and original file bytes are not included. Costs are estimates, not provider billing.",
    workspace,
    members,
    knowledgeBases: knowledgeBases.map((k) => ({
      ...k,
      collections: collections.filter((c) => c.kb_id === k.id),
      documents: documents.filter((d) => d.kb_id === k.id),
    })),
    conversations: conversations.map((c) => ({ ...c, messages: messages.filter((m) => m.conversation_id === c.id) })),
    auditLog,
  };
}
