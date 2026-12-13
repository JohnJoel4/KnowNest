import "server-only";
import { sql } from "../db";
import { estimateCostUsd } from "@/lib/providers/catalog";

export interface UsageInput {
  workspaceId: string;
  userId: string | null;
  conversationId?: string | null;
  documentId?: string | null;
  provider: string;
  model: string;
  kind: "chat" | "title" | "embed" | "query" | "validate";
  success: boolean;
  errorCode?: string | null;
  inputTokens?: number | null;
  outputTokens?: number | null;
  latencyMs?: number | null;
}

export async function recordUsage(u: UsageInput): Promise<void> {
  const cost = u.success ? estimateCostUsd(u.model, u.inputTokens, u.outputTokens) : null;
  await sql`
    insert into kn.usage_records
      (workspace_id, user_id, conversation_id, document_id, provider, model, kind, success, error_code,
       input_tokens, output_tokens, estimated_cost_usd, latency_ms)
    values
      (${u.workspaceId}, ${u.userId}, ${u.conversationId ?? null}, ${u.documentId ?? null}, ${u.provider}, ${u.model},
       ${u.kind}, ${u.success}, ${u.errorCode ?? null}, ${u.inputTokens ?? null}, ${u.outputTokens ?? null}, ${cost},
       ${u.latencyMs ?? null})
  `;
}
