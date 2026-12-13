"use client";

import { createContext, useContext } from "react";
import type { Category, EmbeddingOption, KnowledgeBaseDto, ProviderMeta, ProviderStatus, WorkspaceDto } from "@/lib/client/types";
import type { Role } from "@/lib/client/types";

export type ProviderWithMeta = ProviderStatus & { meta: ProviderMeta };

export interface WorkspaceState {
  workspace: WorkspaceDto;
  categories: Category[];
  knowledgeBases: KnowledgeBaseDto[];
  providers: ProviderWithMeta[];
  embeddingOptions: EmbeddingOption[];
  refreshWorkspace: () => Promise<void>;
  refreshKnowledgeBases: () => Promise<void>;
  refreshProviders: () => Promise<void>;
  can: (min: Role) => boolean;
}

export const WorkspaceCtx = createContext<WorkspaceState | null>(null);

export function useWorkspace(): WorkspaceState {
  const ctx = useContext(WorkspaceCtx);
  if (!ctx) throw new Error("useWorkspace must be used inside a workspace");
  return ctx;
}

const RANK: Record<Role, number> = { viewer: 1, editor: 2, admin: 3, owner: 4 };
export const roleAtLeast = (role: Role, min: Role) => RANK[role] >= RANK[min];
