import "server-only";
import { sql } from "../db";
import { errors } from "../http";
import { requireMember } from "./access";

export interface SourceDto {
  n: number;
  chunkId: string;
  documentId: string;
  title: string;
  heading: string;
  pageFrom: number | null;
  pageTo: number | null;
  snippet: string;
  cited: boolean;
}

export interface ConversationSummary {
  id: string;
  kbId: string | null;
  kbName: string | null;
  title: string;
  archived: boolean;
  scope: { documentIds?: string[]; collectionId?: string };
  createdAt: string;
  updatedAt: string;
  lastMessageAt: string;
  snippet?: string | null;
}

export interface MessageDto {
  id: string;
  role: "user" | "assistant";
  content: string;
  intent: string;
  provider: string | null;
  model: string | null;
  status: "complete" | "streaming" | "stopped" | "error";
  error: string | null;
  sources: SourceDto[];
  retrieval: Record<string, unknown>;
  answered: boolean | null;
  inputTokens: number | null;
  outputTokens: number | null;
  latencyMs: number | null;
  createdAt: string;
}

export interface ConversationDetail extends ConversationSummary {
  messages: MessageDto[];
}

/* eslint-disable @typescript-eslint/no-explicit-any */
function toSummary(r: any): ConversationSummary {
  return {
    id: r.id,
    kbId: r.kb_id,
    kbName: r.kb_name ?? null,
    title: r.title,
    archived: r.archived,
    scope: r.scope ?? {},
    createdAt: new Date(r.created_at).toISOString(),
    updatedAt: new Date(r.updated_at).toISOString(),
    lastMessageAt: new Date(r.last_message_at).toISOString(),
    snippet: r.snippet ?? null,
  };
}

export function toMessage(r: any): MessageDto {
  return {
    id: r.id,
    role: r.role,
    content: r.content,
    intent: r.intent,
    provider: r.provider,
    model: r.model,
    status: r.status,
    error: r.error,
    sources: r.sources ?? [],
    retrieval: r.retrieval ?? {},
    answered: r.answered,
    inputTokens: r.input_tokens,
    outputTokens: r.output_tokens,
    latencyMs: r.latency_ms,
    createdAt: new Date(r.created_at).toISOString(),
  };
}
/* eslint-enable @typescript-eslint/no-explicit-any */

const escapeLike = (q: string) => q.replace(/[\\%_]/g, (c) => `\\${c}`);

/** A member sees only their own conversations, and only inside the workspace. */
export async function listConversations(userId: string, workspaceId: string, opts: { q?: string; archived?: boolean } = {}): Promise<ConversationSummary[]> {
  await requireMember(userId, workspaceId);
  const q = opts.q?.trim();
  const pattern = q ? `%${escapeLike(q)}%` : null;
  const rows = await sql`
    select c.*, k.name as kb_name
      ${
        pattern
          ? sql`, (select substring(m.content from greatest(1, position(lower(${q!}) in lower(m.content)) - 40) for 140)
                 from kn.messages m where m.conversation_id = c.id and m.content ilike ${pattern} order by m.seq desc limit 1) as snippet`
          : sql``
      }
    from kn.conversations c left join kn.knowledge_bases k on k.id = c.kb_id
    where c.workspace_id = ${workspaceId} and c.user_id = ${userId} and c.archived = ${opts.archived ?? false}
      ${pattern ? sql`and (c.title ilike ${pattern} or exists (select 1 from kn.messages m where m.conversation_id = c.id and m.content ilike ${pattern}))` : sql``}
    order by c.last_message_at desc limit 200
  `;
  return rows.map(toSummary);
}

export async function getOwnedConversation(userId: string, workspaceId: string, id: string) {
  if (!/^[0-9a-f-]{36}$/i.test(id)) throw errors.notFound("Conversation not found.");
  const [row] = await sql`
    select c.*, k.name as kb_name from kn.conversations c left join kn.knowledge_bases k on k.id = c.kb_id
    where c.id = ${id} and c.user_id = ${userId} and c.workspace_id = ${workspaceId}
  `;
  if (!row) throw errors.notFound("Conversation not found.");
  return row;
}

export async function getConversationDetail(userId: string, workspaceId: string, id: string): Promise<ConversationDetail> {
  await requireMember(userId, workspaceId);
  const conv = await getOwnedConversation(userId, workspaceId, id);
  const messages = await sql`select * from kn.messages where conversation_id = ${id} order by seq`;
  return { ...toSummary(conv), messages: messages.map(toMessage) };
}

export async function updateConversation(
  userId: string,
  workspaceId: string,
  id: string,
  patch: { title?: string; archived?: boolean },
): Promise<ConversationSummary> {
  await requireMember(userId, workspaceId);
  await getOwnedConversation(userId, workspaceId, id);
  await sql`
    update kn.conversations set
      title = coalesce(${patch.title ?? null}, title),
      title_generated = case when ${patch.title ?? null}::text is null then title_generated else true end,
      archived = coalesce(${patch.archived ?? null}, archived),
      updated_at = now()
    where id = ${id} and user_id = ${userId} and workspace_id = ${workspaceId}
  `;
  return toSummary(await getOwnedConversation(userId, workspaceId, id));
}

export async function deleteConversation(userId: string, workspaceId: string, id: string): Promise<void> {
  await requireMember(userId, workspaceId);
  const rows = await sql`delete from kn.conversations where id = ${id} and user_id = ${userId} and workspace_id = ${workspaceId} returning id`;
  if (!rows.length) throw errors.notFound("Conversation not found.");
}

export function pageLabel(s: { pageFrom: number | null; pageTo: number | null }): string {
  if (s.pageFrom == null) return "";
  return s.pageTo != null && s.pageTo !== s.pageFrom ? `pp. ${s.pageFrom}–${s.pageTo}` : `p. ${s.pageFrom}`;
}

export function conversationToMarkdown(detail: ConversationDetail): string {
  const lines = [`# ${detail.title}`, "", `_Exported from KnowNest on ${new Date().toISOString()}${detail.kbName ? ` · Knowledge base: ${detail.kbName}` : ""}_`, ""];
  for (const m of detail.messages) {
    const who = m.role === "user" ? "Question" : `Answer (${m.provider ?? "?"} · ${m.model ?? "?"})`;
    lines.push(`## ${who}`, "", m.content || (m.error ? `_Error: ${m.error}_` : ""), "");
    const cited = m.sources.filter((s) => s.cited);
    if (m.role === "assistant" && cited.length) {
      lines.push("**Sources**", "");
      for (const s of cited) lines.push(`${s.n}. ${s.title}${s.heading ? ` — ${s.heading}` : ""}${pageLabel(s) ? ` (${pageLabel(s)})` : ""}`);
      lines.push("");
    }
  }
  return lines.join("\n");
}
