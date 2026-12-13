import "server-only";
import { sql } from "../db";
import { requireMember } from "./access";

export interface DashboardDto {
  totals: {
    knowledgeBases: number;
    documents: number;
    ready: number;
    processing: number;
    failed: number;
    partiallyIndexed: number;
    chunks: number;
    storageBytes: number;
    textChars: number;
    conversations: number;
    questions30d: number;
    unanswered30d: number;
    members: number;
  };
  usage: {
    rangeDays: number;
    estimatedCostUsd: number;
    requests: number;
    failures: number;
    byProvider: { provider: string; requests: number; failures: number; inputTokens: number; outputTokens: number; estimatedCostUsd: number }[];
    byKind: { kind: string; requests: number; estimatedCostUsd: number }[];
    daily: { day: string; questions: number }[];
  };
  failures: { id: string; title: string; kbId: string; error: string | null; updatedAt: string }[];
  recentErrors: { provider: string; model: string; kind: string; errorCode: string; createdAt: string }[];
  activity: { action: string; actor: string | null; targetType: string | null; detail: Record<string, unknown>; createdAt: string }[];
}

export async function workspaceDashboard(userId: string, workspaceId: string, rangeDays = 30): Promise<DashboardDto> {
  await requireMember(userId, workspaceId);
  const since = new Date(Date.now() - rangeDays * 86_400_000);
  const [t] = await sql`
    select
      (select count(*)::int from kn.knowledge_bases where workspace_id = ${workspaceId}) as kbs,
      (select count(*)::int from kn.documents where workspace_id = ${workspaceId}) as documents,
      (select count(*)::int from kn.documents where workspace_id = ${workspaceId} and status = 'ready') as ready,
      (select count(*)::int from kn.documents where workspace_id = ${workspaceId} and status in ('queued', 'processing')) as processing,
      (select count(*)::int from kn.documents where workspace_id = ${workspaceId} and status = 'failed') as failed,
      (select count(*)::int from kn.documents d join kn.knowledge_bases k on k.id = d.kb_id
         where d.workspace_id = ${workspaceId} and d.status = 'ready' and k.embedding_provider is not null and not d.embedded) as partial,
      (select count(*)::int from kn.chunks where workspace_id = ${workspaceId}) as chunks,
      (select coalesce(sum(size_bytes), 0)::bigint from kn.documents where workspace_id = ${workspaceId}) as bytes,
      (select coalesce(sum(char_count), 0)::bigint from kn.documents where workspace_id = ${workspaceId}) as chars,
      (select count(*)::int from kn.conversations where workspace_id = ${workspaceId}) as conversations,
      (select count(*)::int from kn.messages where workspace_id = ${workspaceId} and role = 'user' and created_at >= ${since}) as questions,
      (select count(*)::int from kn.messages where workspace_id = ${workspaceId} and role = 'assistant' and answered = false and created_at >= ${since}) as unanswered,
      (select count(*)::int from kn.workspace_members where workspace_id = ${workspaceId}) as members
  `;
  const [u] = await sql`
    select count(*)::int as requests, count(*) filter (where not success)::int as failures,
           coalesce(sum(estimated_cost_usd), 0)::float8 as cost
    from kn.usage_records where workspace_id = ${workspaceId} and created_at >= ${since} and kind <> 'validate'
  `;
  const byProvider = await sql`
    select provider, count(*)::int as requests, count(*) filter (where not success)::int as failures,
           coalesce(sum(input_tokens), 0)::int as input_tokens, coalesce(sum(output_tokens), 0)::int as output_tokens,
           coalesce(sum(estimated_cost_usd), 0)::float8 as cost
    from kn.usage_records where workspace_id = ${workspaceId} and created_at >= ${since} and kind <> 'validate'
    group by provider order by requests desc
  `;
  const byKind = await sql`
    select kind, count(*)::int as requests, coalesce(sum(estimated_cost_usd), 0)::float8 as cost
    from kn.usage_records where workspace_id = ${workspaceId} and created_at >= ${since} and kind <> 'validate'
    group by kind order by requests desc
  `;
  const daily = await sql`
    select to_char(d.day, 'YYYY-MM-DD') as day, coalesce(count(m.id), 0)::int as questions
    from generate_series(date_trunc('day', ${since}::timestamptz), date_trunc('day', now()), interval '1 day') as d(day)
    left join kn.messages m on m.workspace_id = ${workspaceId} and m.role = 'user' and date_trunc('day', m.created_at) = d.day
    group by d.day order by d.day
  `;
  const failures = await sql`
    select id, title, kb_id, error, updated_at from kn.documents
    where workspace_id = ${workspaceId} and status = 'failed' order by updated_at desc limit 10
  `;
  const recentErrors = await sql`
    select provider, model, kind, error_code, created_at from kn.usage_records
    where workspace_id = ${workspaceId} and not success order by created_at desc limit 10
  `;
  const activity = await sql`
    select a.action, u.display_name as actor, a.target_type, a.detail, a.created_at
    from kn.audit_logs a left join kn.users u on u.id = a.actor_id
    where a.workspace_id = ${workspaceId} order by a.created_at desc limit 12
  `;
  return {
    totals: {
      knowledgeBases: t.kbs,
      documents: t.documents,
      ready: t.ready,
      processing: t.processing,
      failed: t.failed,
      partiallyIndexed: t.partial,
      chunks: t.chunks,
      storageBytes: Number(t.bytes),
      textChars: Number(t.chars),
      conversations: t.conversations,
      questions30d: t.questions,
      unanswered30d: t.unanswered,
      members: t.members,
    },
    usage: {
      rangeDays,
      estimatedCostUsd: u.cost,
      requests: u.requests,
      failures: u.failures,
      byProvider: byProvider.map((r) => ({ provider: r.provider, requests: r.requests, failures: r.failures, inputTokens: r.input_tokens, outputTokens: r.output_tokens, estimatedCostUsd: r.cost })),
      byKind: byKind.map((r) => ({ kind: r.kind, requests: r.requests, estimatedCostUsd: r.cost })),
      daily: daily.map((r) => ({ day: r.day, questions: r.questions })),
    },
    failures: failures.map((f) => ({ id: f.id, title: f.title, kbId: f.kb_id, error: f.error, updatedAt: new Date(f.updated_at).toISOString() })),
    recentErrors: recentErrors.map((e) => ({ provider: e.provider, model: e.model, kind: e.kind, errorCode: e.error_code ?? "unknown", createdAt: new Date(e.created_at).toISOString() })),
    activity: activity.map((a) => ({ action: a.action, actor: a.actor, targetType: a.target_type, detail: a.detail, createdAt: new Date(a.created_at).toISOString() })),
  };
}

export async function auditLog(userId: string, workspaceId: string, limit = 200) {
  await requireMember(userId, workspaceId, "admin");
  const rows = await sql`
    select a.id, a.action, a.target_type, a.target_id, a.detail, a.created_at, u.display_name as actor, u.email as actor_email
    from kn.audit_logs a left join kn.users u on u.id = a.actor_id
    where a.workspace_id = ${workspaceId} order by a.created_at desc limit ${limit}
  `;
  return rows.map((r) => ({
    id: r.id,
    action: r.action,
    targetType: r.target_type,
    targetId: r.target_id,
    detail: r.detail,
    actor: r.actor,
    actorEmail: r.actor_email,
    createdAt: new Date(r.created_at).toISOString(),
  }));
}
