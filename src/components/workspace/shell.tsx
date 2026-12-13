"use client";

import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { ChevronsUpDown, LayoutDashboard, Library, LogOut, Menu as MenuIcon, MessagesSquare, Monitor, Moon, Settings, Sun, UserRound, X } from "lucide-react";
import { api, ApiClientError } from "@/lib/client/api";
import type { Category, EmbeddingOption, KnowledgeBaseDto, WorkspaceDto } from "@/lib/client/types";
import type { Role } from "@/lib/client/types";
import { useApp } from "../providers";
import { Button, Logo, Spinner } from "../ui/primitives";
import { WorkspaceCtx, roleAtLeast, type ProviderWithMeta, type WorkspaceState } from "./context";

const NAV = [
  { href: "", label: "Dashboard", icon: LayoutDashboard },
  { href: "/kb", label: "Knowledge", icon: Library },
  { href: "/chat", label: "Chat", icon: MessagesSquare },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function WorkspaceShell({ children }: { children: React.ReactNode }) {
  const { ws } = useParams<{ ws: string }>();
  const pathname = usePathname();
  const router = useRouter();
  const { user, theme, setTheme } = useApp();
  const [workspace, setWorkspace] = useState<WorkspaceDto | null>(null);
  const [categories, setCategories] = useState<Category[]>([]);
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBaseDto[]>([]);
  const [providers, setProviders] = useState<ProviderWithMeta[]>([]);
  const [embeddingOptions, setEmbeddingOptions] = useState<EmbeddingOption[]>([]);
  const [others, setOthers] = useState<WorkspaceDto[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [drawer, setDrawer] = useState(false);
  const [switcher, setSwitcher] = useState(false);

  const refreshWorkspace = useCallback(async () => {
    const r = await api<{ workspace: WorkspaceDto; categories: Category[] }>(`/api/workspaces/${ws}`);
    setWorkspace(r.workspace);
    setCategories(r.categories);
  }, [ws]);
  const refreshKnowledgeBases = useCallback(async () => {
    const r = await api<{ knowledgeBases: KnowledgeBaseDto[] }>(`/api/workspaces/${ws}/kbs`);
    setKnowledgeBases(r.knowledgeBases);
  }, [ws]);
  const refreshProviders = useCallback(async () => {
    const r = await api<{ providers: ProviderWithMeta[]; embeddingOptions: EmbeddingOption[] }>(`/api/workspaces/${ws}/providers`);
    setProviders(r.providers);
    setEmbeddingOptions(r.embeddingOptions);
  }, [ws]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async load; state is set after the request resolves
    Promise.all([refreshWorkspace(), refreshKnowledgeBases(), refreshProviders()]).catch((err) => {
      setError(err instanceof ApiClientError && err.status === 404 ? "This workspace doesn't exist or you no longer have access to it." : "We couldn't load this workspace.");
    });
    api<{ workspaces: WorkspaceDto[] }>("/api/workspaces").then((r) => setOthers(r.workspaces)).catch(() => {});
  }, [refreshWorkspace, refreshKnowledgeBases, refreshProviders]);

  // Close the mobile drawer whenever the route changes.
  // eslint-disable-next-line react-hooks/set-state-in-effect
  useEffect(() => setDrawer(false), [pathname]);

  const value = useMemo<WorkspaceState | null>(
    () =>
      workspace
        ? {
            workspace,
            categories,
            knowledgeBases,
            providers,
            embeddingOptions,
            refreshWorkspace,
            refreshKnowledgeBases,
            refreshProviders,
            can: (min: Role) => roleAtLeast(workspace.role, min),
          }
        : null,
    [workspace, categories, knowledgeBases, providers, embeddingOptions, refreshWorkspace, refreshKnowledgeBases, refreshProviders],
  );

  if (error) {
    return (
      <div className="grid min-h-dvh place-items-center px-5 text-center">
        <div>
          <p className="text-lg font-semibold">{error}</p>
          <Button className="mt-4" onClick={() => router.push("/app")}>
            Back to workspaces
          </Button>
        </div>
      </div>
    );
  }
  if (!value) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <Spinner className="size-6" />
      </div>
    );
  }

  const base = `/w/${ws}`;
  const isActive = (href: string) => (href === "" ? pathname === base : pathname.startsWith(base + href));
  const isChat = pathname.startsWith(`${base}/chat`);

  async function logout() {
    await api("/api/auth/logout", { method: "POST" });
    // Full reload so no signed-in state survives in memory.
    window.location.replace("/");
  }

  const sidebar = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between px-4 pt-4 pb-2">
        <Link href="/app" aria-label="All workspaces">
          <Logo />
        </Link>
        <button className="rounded-lg p-1.5 text-muted hover:bg-surface-2 lg:hidden" onClick={() => setDrawer(false)} aria-label="Close menu">
          <X className="size-5" />
        </button>
      </div>
      <div className="relative px-3 pt-2">
        <button
          onClick={() => setSwitcher((s) => !s)}
          aria-expanded={switcher}
          className="flex w-full items-center gap-2.5 rounded-xl border border-border bg-surface-2/60 px-3 py-2.5 text-left transition hover:border-brand/40"
        >
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-brand to-[#5aa2ff] text-sm font-semibold text-white">
            {value.workspace.name.slice(0, 1).toUpperCase()}
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-medium">{value.workspace.name}</span>
            <span className="block text-[11px] text-muted capitalize">{value.workspace.role}</span>
          </span>
          <ChevronsUpDown className="size-4 text-muted" />
        </button>
        {switcher && (
          <div className="absolute inset-x-3 z-30 mt-1 animate-slide-up rounded-xl border border-border bg-surface p-1 shadow-xl">
            {others.map((o) => (
              <Link
                key={o.id}
                href={`/w/${o.id}`}
                onClick={() => setSwitcher(false)}
                className={clsx("block truncate rounded-lg px-3 py-2 text-sm hover:bg-surface-2", o.id === ws && "font-medium text-brand")}
              >
                {o.name}
              </Link>
            ))}
            <Link href="/app" className="block rounded-lg px-3 py-2 text-sm text-muted hover:bg-surface-2">
              All workspaces…
            </Link>
          </div>
        )}
      </div>
      <nav className="mt-4 space-y-0.5 px-3" aria-label="Workspace">
        {NAV.map((n) => (
          <Link
            key={n.label}
            href={base + n.href}
            aria-current={isActive(n.href) ? "page" : undefined}
            className={clsx(
              "flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition",
              isActive(n.href) ? "bg-brand-soft text-brand" : "text-muted hover:bg-surface-2 hover:text-text",
            )}
          >
            <n.icon className="size-[18px]" />
            {n.label}
          </Link>
        ))}
      </nav>
      <div className="mt-auto space-y-2 border-t border-border p-3">
        <div className="flex items-center gap-1 rounded-xl bg-surface-2 p-1" role="radiogroup" aria-label="Theme">
          {(
            [
              ["light", Sun],
              ["system", Monitor],
              ["dark", Moon],
            ] as const
          ).map(([t, Icon]) => (
            <button
              key={t}
              role="radio"
              aria-checked={theme === t}
              aria-label={`${t} theme`}
              onClick={() => setTheme(t)}
              className={clsx("flex flex-1 items-center justify-center rounded-lg py-1.5 transition", theme === t ? "bg-surface text-brand shadow-sm" : "text-muted hover:text-text")}
            >
              <Icon className="size-4" />
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <Link href="/account" className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2 py-2 text-sm hover:bg-surface-2">
            <UserRound className="size-4 shrink-0 text-muted" />
            <span className="truncate">{user?.displayName}</span>
          </Link>
          <button onClick={logout} className="rounded-lg p-2 text-muted hover:bg-surface-2 hover:text-text" aria-label="Sign out">
            <LogOut className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <WorkspaceCtx.Provider value={value}>
      <div className="flex h-dvh overflow-hidden">
        <aside className="hidden w-64 shrink-0 border-r border-border bg-surface lg:block">{sidebar}</aside>
        {drawer && (
          <div className="fixed inset-0 z-50 lg:hidden">
            <div className="absolute inset-0 animate-fade-in bg-black/40" onClick={() => setDrawer(false)} />
            <aside className="absolute inset-y-0 left-0 w-72 max-w-[85vw] animate-slide-up border-r border-border bg-surface">{sidebar}</aside>
          </div>
        )}
        <div className="flex min-w-0 flex-1 flex-col">
          <header className="flex items-center gap-3 border-b border-border bg-surface px-4 py-3 lg:hidden">
            <button onClick={() => setDrawer(true)} className="rounded-lg p-1.5 text-muted hover:bg-surface-2" aria-label="Open menu">
              <MenuIcon className="size-5" />
            </button>
            <span className="truncate font-medium">{value.workspace.name}</span>
          </header>
          <main key={pathname.split("/").slice(0, 4).join("/")} className={clsx("min-h-0 flex-1 animate-fade-in", isChat ? "overflow-hidden" : "overflow-y-auto")}>
            {children}
          </main>
        </div>
      </div>
    </WorkspaceCtx.Provider>
  );
}
