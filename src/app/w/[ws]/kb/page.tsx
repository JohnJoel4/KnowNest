"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AlertTriangle, BookOpen, FolderTree, Layers, Plus, Sparkles } from "lucide-react";
import { formatBytes, formatNumber, providerLabel } from "@/lib/client/format";
import { Badge, Button, Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { useWorkspace } from "@/components/workspace/context";
import { CreateKnowledgeBase } from "@/components/knowledge/create-kb";

export default function KnowledgeBasesPage() {
  const { workspace, knowledgeBases, refreshKnowledgeBases, can } = useWorkspace();
  const welcome = useSearchParams().get("welcome") === "1";
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    refreshKnowledgeBases().catch(() => {});
  }, [refreshKnowledgeBases]);

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Knowledge"
        description="Each knowledge base is a separate, searchable library. Chats answer from one knowledge base at a time."
        actions={
          can("editor") && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="size-4" /> New knowledge base
            </Button>
          )
        }
      />

      {welcome && knowledgeBases.length === 0 && (
        <Card className="mb-6 animate-float-in border-brand/30 bg-brand-soft/40 p-5">
          <div className="flex items-start gap-3">
            <Sparkles className="mt-0.5 size-5 shrink-0 text-brand" />
            <div>
              <p className="font-medium">Welcome to {workspace.name}.</p>
              <p className="mt-1 text-sm text-muted">
                Start by creating a knowledge base, then upload your documents or type information in directly. You&apos;ll be able to ask questions as soon as indexing
                finishes.
              </p>
            </div>
          </div>
        </Card>
      )}

      {knowledgeBases.length === 0 ? (
        <EmptyState
          icon={BookOpen}
          title="No knowledge bases yet"
          body="Group related documents, such as product sheets, policies or price lists, into a knowledge base."
          action={
            can("editor") && (
              <Button onClick={() => setCreating(true)}>
                <Plus className="size-4" /> Create your first
              </Button>
            )
          }
        />
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {knowledgeBases.map((kb, i) => (
            <Link
              key={kb.id}
              href={`/w/${workspace.id}/kb/${kb.id}`}
              className="group animate-float-in rounded-2xl border border-border bg-surface p-5 shadow-sm transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-md"
              style={{ animationDelay: `${i * 40}ms` }}
            >
              <div className="flex items-start justify-between gap-3">
                <span className="grid size-10 place-items-center rounded-xl bg-brand-soft text-brand">
                  <BookOpen className="size-5" />
                </span>
                {kb.stats.failed > 0 ? (
                  <Badge tone="danger">
                    <AlertTriangle className="size-3" /> {kb.stats.failed} failed
                  </Badge>
                ) : kb.stats.processing > 0 ? (
                  <Badge tone="brand">Indexing {kb.stats.processing}</Badge>
                ) : (
                  <Badge tone="success">Up to date</Badge>
                )}
              </div>
              <h3 className="mt-4 truncate font-semibold group-hover:text-brand">{kb.name}</h3>
              <p className="mt-1 line-clamp-2 min-h-10 text-sm text-muted">{kb.description || "No description."}</p>
              <dl className="mt-4 grid grid-cols-3 gap-2 border-t border-border pt-4 text-xs text-muted">
                <div>
                  <dt className="flex items-center gap-1">
                    <Layers className="size-3" /> Docs
                  </dt>
                  <dd className="mt-0.5 text-sm font-medium text-text">{formatNumber(kb.stats.documents)}</dd>
                </div>
                <div>
                  <dt className="flex items-center gap-1">
                    <FolderTree className="size-3" /> Collections
                  </dt>
                  <dd className="mt-0.5 text-sm font-medium text-text">{kb.collections.length}</dd>
                </div>
                <div>
                  <dt>Size</dt>
                  <dd className="mt-0.5 text-sm font-medium text-text">{formatBytes(kb.stats.bytes)}</dd>
                </div>
              </dl>
              <p className="mt-3 text-xs text-muted">
                {kb.embeddingProvider ? `Hybrid search · ${providerLabel(kb.embeddingProvider)} embeddings` : "Keyword search"}
              </p>
            </Link>
          ))}
        </div>
      )}
      {creating && <CreateKnowledgeBase open={creating} onClose={() => setCreating(false)} />}
    </div>
  );
}
