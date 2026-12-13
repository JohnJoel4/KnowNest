"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { ArrowRight, Building2, FileText, Library, LogOut, Plus, UserRound, Users } from "lucide-react";
import { api } from "@/lib/client/api";
import type { Category, WorkspaceDto } from "@/lib/client/types";
import { useApp } from "../providers";
import { Badge, Button, EmptyState, Logo, Skeleton } from "../ui/primitives";
import { CreateWorkspaceModal } from "./create-workspace";
import { categoryLabel, roleLabel } from "@/lib/client/format";

export function WorkspacePicker() {
  const { user } = useApp();
  const [workspaces, setWorkspaces] = useState<WorkspaceDto[] | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    api<{ workspaces: WorkspaceDto[]; categories: Category[] }>("/api/workspaces").then((r) => {
      setWorkspaces(r.workspaces);
      setCategories(r.categories);
    });
  }, []);

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    // Full reload so no signed-in state survives in memory.
    window.location.replace("/");
  }

  return (
    <div className="min-h-dvh bg-[radial-gradient(50%_40%_at_50%_0%,color-mix(in_srgb,var(--brand)_10%,transparent),transparent)]">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-5 py-5">
        <Logo />
        <div className="flex items-center gap-1">
          <Link href="/account" className="inline-flex items-center gap-2 rounded-lg px-3 py-2 text-sm text-muted hover:bg-surface-2 hover:text-text">
            <UserRound className="size-4" /> {user?.displayName}
          </Link>
          <button onClick={logout} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-text" aria-label="Sign out">
            <LogOut className="size-4" />
          </button>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 pt-8 pb-16">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h1 className="text-3xl font-semibold tracking-tight">Your workspaces</h1>
            <p className="mt-1 text-muted">Each workspace is a separate business with its own documents, team and AI keys.</p>
          </div>
          <Button onClick={() => setCreating(true)}>
            <Plus className="size-4" /> New workspace
          </Button>
        </div>
        <div className="mt-8">
          {!workspaces ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <Skeleton className="h-36" />
              <Skeleton className="h-36" />
            </div>
          ) : workspaces.length === 0 ? (
            <EmptyState
              icon={Building2}
              title="Create your first workspace"
              body="Start with your business name and category. Next you'll create a knowledge base and upload documents such as menus, price lists, manuals or FAQs."
              action={
                <Button size="lg" onClick={() => setCreating(true)}>
                  Create a workspace <ArrowRight className="size-4" />
                </Button>
              }
            />
          ) : (
            <div className="grid gap-4 sm:grid-cols-2">
              {workspaces.map((w, i) => (
                <Link
                  key={w.id}
                  href={`/w/${w.id}`}
                  style={{ animationDelay: `${i * 50}ms` }}
                  className="group animate-float-in rounded-2xl border border-border bg-surface p-5 transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-lg hover:shadow-brand/5"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span className="grid size-11 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand to-[#5aa2ff] text-lg font-semibold text-white">
                        {w.name.slice(0, 1).toUpperCase()}
                      </span>
                      <div className="min-w-0">
                        <h2 className="truncate font-semibold">{w.name}</h2>
                        <p className="text-xs text-muted">{categoryLabel(w.category, categories)}</p>
                      </div>
                    </div>
                    <Badge tone="brand">{roleLabel(w.role)}</Badge>
                  </div>
                  {w.description && <p className="mt-3 line-clamp-2 text-sm text-muted">{w.description}</p>}
                  <div className="mt-4 flex items-center gap-4 text-xs text-muted">
                    <span className="inline-flex items-center gap-1">
                      <Library className="size-3.5" /> {w.counts?.knowledgeBases ?? 0} knowledge bases
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <FileText className="size-3.5" /> {w.counts?.documents ?? 0} documents
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Users className="size-3.5" /> {w.counts?.members ?? 0}
                    </span>
                    <ArrowRight className="ml-auto size-4 text-brand opacity-0 transition group-hover:translate-x-0.5 group-hover:opacity-100" />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </div>
      </main>
      <CreateWorkspaceModal open={creating} onClose={() => setCreating(false)} categories={categories} />
    </div>
  );
}
