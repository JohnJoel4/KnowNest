export type { AuthUser } from "@/lib/server/auth";
export type { ProviderStatus } from "@/lib/server/services/credentials";
export type { ConversationSummary, ConversationDetail, MessageDto, SourceDto } from "@/lib/server/services/conversations";
export type { ChatEvent } from "@/lib/server/services/chat";
export type { WorkspaceDto, MemberDto } from "@/lib/server/services/workspaces";
export type { KnowledgeBaseDto } from "@/lib/server/services/knowledge";
export type { DocumentDto, PreviewDto } from "@/lib/server/services/documents";
export type { DashboardDto } from "@/lib/server/services/dashboard";
export type { RetrievalInfo } from "@/lib/server/services/retrieval";
export type { Role } from "@/lib/server/services/access";
export type { ProviderId, ModelInfo } from "@/lib/providers/types";

export interface ProviderMeta {
  name: string;
  keyUrl: string;
  docsUrl: string;
  billingUrl: string;
  keyPrefix: string;
}

export interface EmbeddingOption {
  provider: string;
  model: string;
  label: string;
}

export interface Category {
  id: string;
  label: string;
}
