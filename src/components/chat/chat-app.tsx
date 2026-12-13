"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { ArrowDown, BookOpen, Check, FileText, Filter, GitCompareArrows, KeyRound, ListChecks, MessagesSquare, PanelLeft, ScrollText, Sparkles, X } from "lucide-react";
import { api, ApiClientError, errorMessage } from "@/lib/client/api";
import { readNdjson } from "@/lib/client/stream";
import type { ChatEvent, ConversationDetail, ConversationSummary, DocumentDto, MessageDto, SourceDto, WorkspaceDto } from "@/lib/client/types";
import { pageLabel } from "@/lib/client/format";
import { useToast } from "../ui/toast";
import { Button, Field, Input, Modal, Select, Spinner } from "../ui/primitives";
import { useWorkspace } from "../workspace/context";
import { Composer } from "./composer";
import { ConversationList } from "./conversation-list";
import { ModelPicker, type ModelChoice } from "./model-picker";
import { AssistantMessage, UserMessage } from "./message";

type Scope = { documentIds?: string[]; collectionId?: string };

let tempCounter = 0;
const tempId = () => `temp-${++tempCounter}`;

function blankMessage(role: "user" | "assistant", content: string, intent: string, choice?: ModelChoice | null): MessageDto {
  return {
    id: tempId(),
    role,
    content,
    intent,
    provider: role === "assistant" ? (choice?.provider ?? null) : null,
    model: role === "assistant" ? (choice?.model ?? null) : null,
    status: role === "assistant" ? "streaming" : "complete",
    error: null,
    sources: [],
    retrieval: {},
    answered: null,
    inputTokens: null,
    outputTokens: null,
    latencyMs: null,
    createdAt: new Date().toISOString(),
  };
}

const EXTRACT_PROMPT = "Extract the key facts (names, prices, dates, contact details and any numbers) into a table, with a citation for each row.";
const COMPARE_PROMPT = "Compare how the documents cover ";
const QUICK_ACTIONS = [
  { id: "summarize", icon: ScrollText, label: "Summarize", body: "" },
  { id: "compare", icon: GitCompareArrows, label: "Compare", body: "How documents differ on a topic" },
  { id: "extract", icon: ListChecks, label: "Extract", body: "Prices, dates and contacts as a table" },
] as const;

export function ChatApp({ initialId }: { initialId: string | null }) {
  const { workspace, knowledgeBases, providers, can, refreshWorkspace } = useWorkspace();
  const toast = useToast();
  const params = useSearchParams();
  const ws = workspace.id;
  const base = `/api/workspaces/${ws}`;
  const chatPath = (id: string | null) => `/w/${ws}/chat${id ? `/${id}` : ""}`;

  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [listLoading, setListLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [showArchived, setShowArchived] = useState(false);
  const [activeId, setActiveId] = useState<string | null>(initialId);
  const [detail, setDetail] = useState<Omit<ConversationDetail, "messages"> | null>(null);
  const [messages, setMessages] = useState<MessageDto[]>([]);
  const [detailLoading, setDetailLoading] = useState(Boolean(initialId));
  const [streamingId, setStreamingId] = useState<string | null>(null);
  const [draft, setDraft] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [renameTarget, setRenameTarget] = useState<ConversationSummary | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ConversationSummary | null>(null);
  const [scopeOpen, setScopeOpen] = useState(false);
  const [panel, setPanel] = useState<{ message: MessageDto; focus: number | null } | null>(null);
  const [atBottom, setAtBottom] = useState(true);

  // Knowledge base and scope for a new chat (an existing chat keeps its own).
  const [newKb, setNewKb] = useState<string | null>(() => params.get("kb"));
  const [newScope, setNewScope] = useState<Scope>(() => (params.get("doc") ? { documentIds: [params.get("doc")!] } : {}));
  const [pendingScope, setPendingScope] = useState<Scope | null>(null);
  const [scopeDocs, setScopeDocs] = useState<DocumentDto[]>([]);

  const abortRef = useRef<AbortController | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const activeIdRef = useRef(activeId);
  const autoSummarize = useRef(params.get("summarize") === "1");
  useEffect(() => {
    activeIdRef.current = activeId;
  }, [activeId]);

  const kbId = detail?.kbId ?? newKb ?? (knowledgeBases.length === 1 ? knowledgeBases[0].id : (knowledgeBases[0]?.id ?? null));
  const kb = knowledgeBases.find((k) => k.id === kbId) ?? null;
  const scope: Scope = pendingScope ?? (detail ? detail.scope : newScope);

  /* ---------------- model choice ---------------- */
  const connected = useMemo(() => providers.filter((p) => p.connected && p.status !== "invalid"), [providers]);
  const defaultChoice: ModelChoice | null =
    workspace.defaultProvider && workspace.defaultModel ? { provider: workspace.defaultProvider as ModelChoice["provider"], model: workspace.defaultModel } : null;
  const storageKey = `kn-model-${ws}`;
  const [picked, setPicked] = useState<ModelChoice | null>(() => {
    if (typeof window === "undefined") return null;
    try {
      return JSON.parse(localStorage.getItem(storageKey) ?? "null") as ModelChoice | null;
    } catch {
      return null;
    }
  });
  const choice = useMemo<ModelChoice | null>(() => {
    const valid = (c: ModelChoice | null): c is ModelChoice => !!c && connected.some((p) => p.provider === c.provider && p.models.some((m) => m.id === c.model));
    if (valid(picked)) return picked;
    if (valid(defaultChoice)) return defaultChoice;
    const first = connected[0];
    return first ? { provider: first.provider, model: first.models[0]?.id ?? "" } : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked, connected, workspace.defaultProvider, workspace.defaultModel]);
  const pickModel = (c: ModelChoice) => {
    setPicked(c);
    localStorage.setItem(storageKey, JSON.stringify(c));
  };
  const setDefaultModel = async (c: ModelChoice) => {
    try {
      await api<{ workspace: WorkspaceDto }>(base, { method: "PATCH", json: { defaultProvider: c.provider, defaultModel: c.model } });
      await refreshWorkspace();
      toast("Workspace default model updated.", "success");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };
  const modelLabel = useCallback(
    (provider: string | null, model: string | null) => providers.find((p) => p.provider === provider)?.models.find((m) => m.id === model)?.label ?? model ?? "",
    [providers],
  );

  /* ---------------- conversations ---------------- */
  const loadList = useCallback(async () => {
    try {
      const sp = new URLSearchParams({ q: query, archived: showArchived ? "1" : "0" });
      const r = await api<{ conversations: ConversationSummary[] }>(`${base}/conversations?${sp}`);
      setConversations(r.conversations);
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setListLoading(false);
    }
  }, [base, query, showArchived, toast]);

  useEffect(() => {
    const t = setTimeout(loadList, query ? 250 : 0);
    return () => clearTimeout(t);
  }, [loadList, query]);

  const openConversation = useCallback(
    async (id: string | null, push = true) => {
      abortRef.current?.abort();
      setActiveId(id);
      setListOpen(false);
      setPanel(null);
      setPendingScope(null);
      setDraft("");
      if (push) window.history.pushState(null, "", chatPath(id));
      if (!id) {
        setDetail(null);
        setMessages([]);
        setDetailLoading(false);
        return;
      }
      setDetailLoading(true);
      try {
        const r = await api<{ conversation: ConversationDetail }>(`${base}/conversations/${id}`);
        if (activeIdRef.current !== id) return;
        const { messages: msgs, ...meta } = r.conversation;
        setDetail(meta);
        setMessages(msgs);
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 404) {
          toast("That conversation doesn't exist or you don't have access to it.", "error");
          window.history.replaceState(null, "", chatPath(null));
          setActiveId(null);
          setMessages([]);
          setDetail(null);
        } else toast(errorMessage(err), "error");
      } finally {
        setDetailLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [base, toast],
  );

  useEffect(() => {
    if (!initialId) return;
    const t = setTimeout(() => openConversation(initialId, false), 0);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onPop = () => {
      const match = /\/chat\/([0-9a-f-]{36})$/.exec(window.location.pathname);
      openConversation(match ? match[1] : null, false);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, [openConversation]);

  // Documents available for scoping.
  useEffect(() => {
    if (!kbId) return;
    api<{ documents: DocumentDto[] }>(`${base}/documents?kbId=${kbId}`)
      .then((r) => setScopeDocs(r.documents))
      .catch(() => setScopeDocs([]));
  }, [base, kbId]);

  /* ---------------- scrolling ---------------- */
  useEffect(() => {
    if (atBottom) scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight });
  }, [messages, atBottom]);
  const onScroll = () => {
    const el = scrollRef.current;
    if (el) setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80);
  };

  /* ---------------- chat turn ---------------- */
  const runTurn = async (mode: "send" | "regenerate" | "edit", content?: string, messageId?: string, intent: "ask" | "summarize" = "ask") => {
    if (!choice?.model) return toast("Connect an AI provider and choose a model first.", "error");
    if (!kbId) return toast("Create a knowledge base first.", "error");
    if (streamingId) return;
    const snapshot = messages;
    const placeholder = blankMessage("assistant", "", intent, choice);
    let next: MessageDto[];
    if (mode === "send") next = [...messages, blankMessage("user", content!, intent), placeholder];
    else if (mode === "edit") {
      const idx = messages.findIndex((m) => m.id === messageId);
      next = [...messages.slice(0, idx), { ...messages[idx], content: content! }, placeholder];
    } else {
      const lastUser = messages.map((m) => m.role).lastIndexOf("user");
      next = [...messages.slice(0, lastUser + 1), placeholder];
    }
    setMessages(next);
    setStreamingId(placeholder.id);
    setAtBottom(true);
    if (mode === "send") setDraft("");

    const controller = new AbortController();
    abortRef.current = controller;
    let assistantId = placeholder.id;
    let convId = activeId;
    const scopeToSend = convId ? (pendingScope ?? undefined) : newScope;
    try {
      const res = await fetch(`${base}/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          conversationId: convId ?? undefined,
          kbId: convId ? undefined : kbId,
          scope: scopeToSend,
          provider: choice.provider,
          model: choice.model,
          mode,
          intent,
          content,
          messageId,
        }),
        signal: controller.signal,
      });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new ApiClientError(res.status, body.error?.code ?? "http_error", body.error?.message ?? "Request failed.");
      }
      for await (const evt of readNdjson<ChatEvent>(res)) {
        if (evt.type === "start") {
          assistantId = evt.assistantMessage.id;
          if (!convId) {
            convId = evt.conversationId;
            setActiveId(convId);
            window.history.replaceState(null, "", chatPath(convId));
            const now = evt.assistantMessage.createdAt;
            setDetail({ id: convId, kbId, kbName: kb?.name ?? null, title: evt.title, archived: false, scope: newScope, createdAt: now, updatedAt: now, lastMessageAt: now });
          } else if (pendingScope) {
            setDetail((d) => (d ? { ...d, scope: pendingScope } : d));
            setPendingScope(null);
          }
          setMessages((ms) =>
            ms
              .filter((m) => !evt.truncatedIds.includes(m.id))
              .map((m) => {
                if (m.id === placeholder.id) return evt.assistantMessage;
                if (evt.userMessage && m.role === "user" && (m.id.startsWith("temp-") || m.id === evt.userMessage.id)) return evt.userMessage;
                return m;
              }),
          );
          setStreamingId(evt.assistantMessage.id);
        } else if (evt.type === "sources") {
          setMessages((ms) => ms.map((m) => (m.id === assistantId ? { ...m, sources: evt.sources, retrieval: evt.retrieval as unknown as Record<string, unknown> } : m)));
        } else if (evt.type === "delta") {
          setMessages((ms) => ms.map((m) => (m.id === assistantId ? { ...m, content: m.content + evt.text } : m)));
        } else if (evt.type === "done" || evt.type === "error") {
          setMessages((ms) => ms.map((m) => (m.id === assistantId ? evt.message : m)));
          if (evt.type === "error" && evt.code === "invalid_key") toast("The provider rejected the API key. An admin can update it in Settings → AI providers.", "error");
        } else if (evt.type === "title") {
          setDetail((d) => (d && d.id === evt.conversationId ? { ...d, title: evt.title } : d));
        }
      }
    } catch (err) {
      if (controller.signal.aborted) {
        setMessages((ms) => ms.map((m) => (m.id === assistantId && m.status === "streaming" ? { ...m, status: "stopped" } : m)));
      } else if (err instanceof ApiClientError) {
        toast(err.message, "error");
        if (convId) await openConversation(convId, false);
        else {
          setMessages(snapshot);
          if (mode === "send") setDraft(content ?? "");
        }
      } else {
        toast("The connection was interrupted. Your conversation was saved; please retry.", "error");
        if (convId) await openConversation(convId, false);
      }
    } finally {
      setStreamingId(null);
      abortRef.current = null;
      loadList();
    }
  };

  const scopeLabel = useMemo(() => {
    if (scope.documentIds?.length) {
      if (scope.documentIds.length === 1) return scopeDocs.find((d) => d.id === scope.documentIds![0])?.title ?? "1 document";
      return `${scope.documentIds.length} documents`;
    }
    if (scope.collectionId) return kb?.collections.find((c) => c.id === scope.collectionId)?.name ?? "A collection";
    return "All documents";
  }, [scope, scopeDocs, kb]);

  const summarize = () => {
    const what = scope.documentIds?.length === 1 ? `"${scopeLabel}"` : scope.documentIds?.length || scope.collectionId ? `the selected documents (${scopeLabel})` : "this knowledge base";
    runTurn("send", `Summarize ${what}.`, undefined, "summarize");
  };

  // "Summarize" links from a document page start the summary as soon as a model is available.
  useEffect(() => {
    if (!autoSummarize.current || !choice?.model || !kbId || activeId || !scopeDocs.length) return;
    autoSummarize.current = false;
    window.history.replaceState(null, "", chatPath(null));
    summarize();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [choice?.model, kbId, scopeDocs.length]);

  const quickAction = (id: (typeof QUICK_ACTIONS)[number]["id"]) => {
    if (id === "summarize") summarize();
    else if (id === "compare") setDraft(COMPARE_PROMPT);
    else runTurn("send", EXTRACT_PROMPT);
  };

  /* ---------------- conversation actions ---------------- */
  const archive = async (c: ConversationSummary) => {
    try {
      await api(`${base}/conversations/${c.id}`, { method: "PATCH", json: { archived: !c.archived } });
      toast(c.archived ? "Conversation restored." : "Conversation archived.", "success");
      if (c.id === activeId && !c.archived) openConversation(null);
      loadList();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  };
  const exportConv = (c: ConversationSummary, format: "md" | "json") => {
    const a = document.createElement("a");
    a.href = `${base}/conversations/${c.id}/export?format=${format}`;
    a.click();
  };

  const lastAssistantIdx = messages.map((m) => m.role).lastIndexOf("assistant");
  const lastUserIdx = messages.map((m) => m.role).lastIndexOf("user");
  const noProviders = providers.length > 0 && connected.length === 0;
  const kbMissing = detail && !detail.kbId;

  const list = (
    <ConversationList
      conversations={conversations}
      activeId={activeId}
      loading={listLoading}
      query={query}
      onQuery={setQuery}
      showArchived={showArchived}
      onToggleArchived={() => setShowArchived((s) => !s)}
      onSelect={(id) => openConversation(id)}
      onNew={() => openConversation(null)}
      onRename={setRenameTarget}
      onArchive={archive}
      onDelete={setDeleteTarget}
      onExport={exportConv}
      onClose={() => setListOpen(false)}
    />
  );

  return (
    <div className="flex h-full min-h-0">
      <div className="hidden w-72 shrink-0 border-r border-border md:block">{list}</div>
      {listOpen && (
        <div className="fixed inset-0 z-40 md:hidden">
          <div className="absolute inset-0 animate-fade-in bg-black/40" onClick={() => setListOpen(false)} />
          <div className="absolute inset-y-0 left-0 w-[85%] max-w-80 animate-slide-up border-r border-border shadow-2xl">{list}</div>
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="relative z-20 flex items-center gap-2 border-b border-border bg-surface/80 px-3 py-2.5 backdrop-blur sm:px-5">
          <button aria-label="Show conversations" onClick={() => setListOpen(true)} className="rounded-lg p-2 text-muted hover:bg-surface-2 md:hidden">
            <PanelLeft className="size-5" />
          </button>
          {detail ? (
            <span className="inline-flex max-w-48 min-w-0 shrink items-center gap-1.5 truncate rounded-xl bg-surface-2 px-3 py-1.5 text-sm" title="Knowledge base for this conversation">
              <BookOpen className="size-4 shrink-0 text-brand" />
              <span className="truncate">{detail.kbName ?? "Deleted knowledge base"}</span>
            </span>
          ) : (
            <Select
              aria-label="Knowledge base"
              value={kbId ?? ""}
              onChange={(e) => {
                setNewKb(e.target.value);
                setNewScope({});
              }}
              className="w-48 min-w-0 shrink [&_select]:h-9"
              data-testid="kb-select"
            >
              {knowledgeBases.map((k) => (
                <option key={k.id} value={k.id}>
                  {k.name}
                </option>
              ))}
            </Select>
          )}
          <button
            onClick={() => setScopeOpen(true)}
            disabled={!kbId || !!kbMissing}
            className="inline-flex max-w-56 min-w-0 shrink items-center gap-1.5 rounded-xl border border-border px-3 py-1.5 text-sm transition hover:border-brand/50 disabled:opacity-50"
            data-testid="scope-button"
          >
            <Filter className="size-4 shrink-0 text-muted" />
            <span className="truncate">{scopeLabel}</span>
            {pendingScope && <span className="size-1.5 rounded-full bg-brand" title="Applies to your next question" />}
          </button>
          <div className="ml-auto min-w-0 shrink-0">
            <ModelPicker
              providers={providers}
              value={choice}
              onChange={pickModel}
              onSetDefault={can("editor") ? setDefaultModel : undefined}
              defaultChoice={defaultChoice}
              manageHref={`/w/${ws}/settings/providers`}
            />
          </div>
        </header>

        <div ref={scrollRef} onScroll={onScroll} className="relative flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-3xl px-4 py-6 sm:px-6">
            {detailLoading ? (
              <div className="flex justify-center py-20">
                <Spinner />
              </div>
            ) : messages.length === 0 ? (
              <div className="flex flex-col items-center pt-[8vh] text-center">
                <div className="grid size-14 animate-slide-up place-items-center rounded-2xl bg-gradient-to-br from-brand to-[#5aa2ff] text-white shadow-lg shadow-brand/30">
                  <MessagesSquare className="size-7" />
                </div>
                <h2 className="mt-5 text-2xl font-semibold tracking-tight">Ask {kb ? kb.name : workspace.name}</h2>
                <p className="mt-2 max-w-md text-sm text-muted">
                  Answers come only from your documents, with numbered citations. If something isn&apos;t covered, KnowNest says so instead of guessing.
                </p>
                {knowledgeBases.length === 0 ? (
                  <Link href={`/w/${ws}/kb`} className="mt-6">
                    <Button>
                      <BookOpen className="size-4" /> Create a knowledge base
                    </Button>
                  </Link>
                ) : noProviders ? (
                  <div className="mt-6 max-w-md rounded-2xl border border-border bg-surface p-6 text-left shadow-sm">
                    <div className="flex items-center gap-2 font-medium">
                      <KeyRound className="size-4 text-brand" /> Connect an AI provider
                    </div>
                    <p className="mt-1.5 text-sm text-muted">
                      This workspace uses its own API key from OpenAI, Anthropic or Google. {can("admin") ? "The guided setup shows where to get one." : "Ask a workspace admin to connect one."}
                    </p>
                    {can("admin") && (
                      <Link href={`/w/${ws}/settings/providers`} className="mt-4 inline-flex h-10 items-center rounded-xl bg-brand px-4 text-sm font-medium text-white hover:bg-brand-strong">
                        Start guided setup
                      </Link>
                    )}
                  </div>
                ) : kb && kb.stats.ready === 0 ? (
                  <div className="mt-6 max-w-md rounded-2xl border border-border bg-surface p-5 text-sm text-muted">
                    {kb.stats.processing ? "Your documents are still being indexed. You can ask as soon as one is ready." : "This knowledge base has no documents yet."}{" "}
                    <Link href={`/w/${ws}/kb/${kb.id}`} className="font-medium text-brand">
                      Open knowledge base
                    </Link>
                  </div>
                ) : (
                  <div className="mt-8 grid w-full gap-2.5 sm:grid-cols-3">
                    {QUICK_ACTIONS.map((s) => (
                      <button
                        key={s.label}
                        type="button"
                        onClick={() => quickAction(s.id)}
                        className="rounded-2xl border border-border bg-surface p-4 text-left transition hover:-translate-y-0.5 hover:border-brand/40 hover:shadow-md"
                      >
                        <s.icon className="size-5 text-brand" />
                        <p className="mt-2 text-sm font-medium">{s.label}</p>
                        <p className="mt-0.5 text-xs text-muted">{s.id === "summarize" ? `Key points of ${scopeLabel === "All documents" ? "everything" : scopeLabel}` : s.body}</p>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-6" data-testid="messages">
                {messages.map((m, i) =>
                  m.role === "user" ? (
                    <UserMessage
                      key={m.id}
                      message={m}
                      canEdit={!streamingId && !m.id.startsWith("temp-") && !kbMissing}
                      onEdit={(content) => runTurn("edit", content, m.id, m.intent === "summarize" ? "summarize" : "ask")}
                    />
                  ) : (
                    <AssistantMessage
                      key={m.id}
                      message={m}
                      streaming={m.id === streamingId}
                      isLast={i === lastAssistantIdx && i > lastUserIdx && !kbMissing}
                      modelLabel={modelLabel(m.provider, m.model)}
                      onRegenerate={() => runTurn("regenerate")}
                      onCite={(message, n) => setPanel({ message, focus: n })}
                      onShowSources={(message) => setPanel({ message, focus: null })}
                    />
                  ),
                )}
              </div>
            )}
          </div>
          {!atBottom && messages.length > 0 && (
            <button
              aria-label="Scroll to bottom"
              onClick={() => scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" })}
              className="sticky bottom-3 left-1/2 grid size-9 -translate-x-1/2 animate-fade-in place-items-center rounded-full border border-border bg-surface shadow-md"
            >
              <ArrowDown className="size-4" />
            </button>
          )}
        </div>

        <div className="border-t border-border bg-bg/80 px-4 pt-3 pb-4 backdrop-blur sm:px-6">
          <div className="mx-auto max-w-3xl">
            {kbMissing ? (
              <p className="rounded-xl bg-surface-2 p-3 text-center text-sm text-muted">This conversation&apos;s knowledge base was deleted. Start a new chat to keep asking.</p>
            ) : (
              <>
                {messages.length > 0 && (
                  <div className="mb-2 flex flex-wrap gap-1.5">
                    <button onClick={summarize} disabled={!!streamingId} className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs text-muted hover:border-brand/50 hover:text-brand disabled:opacity-50">
                      <Sparkles className="size-3.5" /> Summarize
                    </button>
                    <button onClick={() => setDraft(COMPARE_PROMPT)} className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs text-muted hover:border-brand/50 hover:text-brand">
                      <GitCompareArrows className="size-3.5" /> Compare
                    </button>
                    <button onClick={() => setDraft(EXTRACT_PROMPT)} className="inline-flex items-center gap-1 rounded-full border border-border px-2.5 py-1 text-xs text-muted hover:border-brand/50 hover:text-brand">
                      <ListChecks className="size-3.5" /> Extract
                    </button>
                  </div>
                )}
                <Composer
                  value={draft}
                  onChange={setDraft}
                  onSend={() => runTurn("send", draft.trim())}
                  onStop={() => abortRef.current?.abort()}
                  streaming={!!streamingId}
                  disabled={!choice?.model || !kbId}
                  sendOnEnter
                  placeholder={kb ? `Ask about ${kb.name}…` : "Create a knowledge base to start"}
                />
                <p className="mt-2 text-center text-[11px] text-muted">
                  Answers are generated from your documents and can still be wrong. Check the cited sources{workspace.category === "healthcare" ? ". Not medical advice" : ""}.
                </p>
              </>
            )}
          </div>
        </div>
      </div>

      {panel && <SourcePanel message={panel.message} focus={panel.focus} ws={ws} onClose={() => setPanel(null)} />}

      {scopeOpen && kb && (
        <ScopeModal
          kbName={kb.name}
          collections={kb.collections}
          docs={scopeDocs.filter((d) => d.status === "ready")}
          value={scope}
          onClose={() => setScopeOpen(false)}
          onApply={(s) => {
            if (detail) setPendingScope(s);
            else setNewScope(s);
            setScopeOpen(false);
          }}
        />
      )}
      {renameTarget && (
        <RenameModal
          conversation={renameTarget}
          onClose={() => setRenameTarget(null)}
          onSave={async (title) => {
            try {
              await api(`${base}/conversations/${renameTarget.id}`, { method: "PATCH", json: { title } });
              if (detail?.id === renameTarget.id) setDetail((d) => (d ? { ...d, title } : d));
              setRenameTarget(null);
              loadList();
            } catch (err) {
              toast(errorMessage(err), "error");
            }
          }}
        />
      )}
      {deleteTarget && (
        <Modal open onClose={() => setDeleteTarget(null)} title="Delete conversation?">
          <p className="text-sm text-muted">&ldquo;{deleteTarget.title}&rdquo; and its messages will be permanently deleted.</p>
          <div className="mt-5 flex justify-end gap-2">
            <Button variant="ghost" onClick={() => setDeleteTarget(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              onClick={async () => {
                try {
                  await api(`${base}/conversations/${deleteTarget.id}`, { method: "DELETE" });
                  if (deleteTarget.id === activeId) openConversation(null);
                  setDeleteTarget(null);
                  loadList();
                } catch (err) {
                  toast(errorMessage(err), "error");
                }
              }}
            >
              Delete
            </Button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function SourcePanel({ message, focus, ws, onClose }: { message: MessageDto; focus: number | null; ws: string; onClose: () => void }) {
  const refs = useRef<Record<number, HTMLLIElement | null>>({});
  useEffect(() => {
    if (focus) refs.current[focus]?.scrollIntoView({ block: "center", behavior: "smooth" });
  }, [focus]);
  const sources: SourceDto[] = [...message.sources].sort((a, b) => Number(b.cited) - Number(a.cited) || a.n - b.n);
  return (
    <aside className="fixed inset-y-0 right-0 z-40 flex w-full max-w-md animate-slide-up flex-col border-l border-border bg-surface shadow-2xl lg:static lg:z-auto lg:w-96 lg:shadow-none" aria-label="Sources">
      <div className="flex items-center justify-between border-b border-border px-4 py-3">
        <div>
          <p className="font-medium">Sources</p>
          <p className="text-xs text-muted">
            {message.sources.filter((s) => s.cited).length} cited of {message.sources.length} passages retrieved
          </p>
        </div>
        <button aria-label="Close sources" onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-surface-2">
          <X className="size-5" />
        </button>
      </div>
      <ol className="flex-1 space-y-3 overflow-y-auto p-4">
        {sources.map((s) => (
          <li
            key={s.n}
            ref={(el) => {
              refs.current[s.n] = el;
            }}
            className={clsx("rounded-xl border p-3 transition", focus === s.n ? "border-brand bg-brand-soft/40 ring-4 ring-brand/10" : "border-border")}
          >
            <div className="flex items-start gap-2">
              <span className={clsx("cite-chip shrink-0", !s.cited && "opacity-50")}>{s.n}</span>
              <div className="min-w-0 flex-1">
                <Link href={`/w/${ws}/documents/${s.documentId}`} className="flex items-center gap-1 truncate text-sm font-medium hover:text-brand">
                  <FileText className="size-3.5 shrink-0" />
                  <span className="truncate">{s.title}</span>
                </Link>
                <p className="truncate text-xs text-muted">
                  {[s.heading, pageLabel(s)].filter(Boolean).join(" · ") || " "}
                  {s.cited && (
                    <span className="ml-1 inline-flex items-center gap-0.5 text-success">
                      <Check className="size-3" /> cited
                    </span>
                  )}
                </p>
              </div>
            </div>
            <p className="mt-2 text-[13px] leading-relaxed whitespace-pre-wrap text-muted">{s.snippet}</p>
          </li>
        ))}
        {sources.length === 0 && <li className="text-sm text-muted">No passages were retrieved for this answer.</li>}
      </ol>
    </aside>
  );
}

function ScopeModal({
  kbName,
  collections,
  docs,
  value,
  onClose,
  onApply,
}: {
  kbName: string;
  collections: { id: string; name: string }[];
  docs: DocumentDto[];
  value: Scope;
  onClose: () => void;
  onApply: (s: Scope) => void;
}) {
  const [mode, setMode] = useState<"all" | "collection" | "docs">(value.documentIds?.length ? "docs" : value.collectionId ? "collection" : "all");
  const [collectionId, setCollectionId] = useState(value.collectionId ?? collections[0]?.id ?? "");
  const [selected, setSelected] = useState<Set<string>>(new Set(value.documentIds ?? []));
  const [filter, setFilter] = useState("");
  const shown = docs.filter((d) => !filter || d.title.toLowerCase().includes(filter.toLowerCase()));
  return (
    <Modal open onClose={onClose} title="What should answers come from?" wide>
      <div className="space-y-2">
        {[
          { id: "all" as const, label: `All of ${kbName}` },
          ...(collections.length ? [{ id: "collection" as const, label: "One collection" }] : []),
          { id: "docs" as const, label: "Specific documents (up to 20)" },
        ].map((o) => (
          <label key={o.id} className={clsx("flex cursor-pointer items-center gap-3 rounded-xl border p-3 text-sm transition", mode === o.id ? "border-brand bg-brand-soft/40" : "border-border hover:bg-surface-2")}>
            <input type="radio" name="scope" checked={mode === o.id} onChange={() => setMode(o.id)} className="accent-[var(--brand)]" />
            {o.label}
          </label>
        ))}
      </div>
      {mode === "collection" && (
        <div className="mt-4">
          <Field label="Collection" htmlFor="scope-col">
            <Select id="scope-col" value={collectionId} onChange={(e) => setCollectionId(e.target.value)}>
              {collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        </div>
      )}
      {mode === "docs" && (
        <div className="mt-4">
          <Input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter documents" className="h-9" aria-label="Filter documents" />
          <ul className="mt-2 max-h-64 divide-y divide-border overflow-y-auto rounded-xl border border-border">
            {shown.map((d) => (
              <li key={d.id}>
                <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-surface-2">
                  <input
                    type="checkbox"
                    checked={selected.has(d.id)}
                    disabled={!selected.has(d.id) && selected.size >= 20}
                    onChange={(e) => {
                      const next = new Set(selected);
                      if (e.target.checked) next.add(d.id);
                      else next.delete(d.id);
                      setSelected(next);
                    }}
                    className="accent-[var(--brand)]"
                  />
                  <span className="truncate">{d.title}</span>
                </label>
              </li>
            ))}
            {shown.length === 0 && <li className="p-3 text-sm text-muted">No ready documents.</li>}
          </ul>
        </div>
      )}
      <div className="mt-5 flex justify-end gap-2">
        <Button variant="ghost" onClick={onClose}>
          Cancel
        </Button>
        <Button
          disabled={(mode === "docs" && selected.size === 0) || (mode === "collection" && !collectionId)}
          onClick={() => onApply(mode === "all" ? {} : mode === "collection" ? { collectionId } : { documentIds: [...selected] })}
        >
          Apply
        </Button>
      </div>
    </Modal>
  );
}

function RenameModal({ conversation, onClose, onSave }: { conversation: ConversationSummary; onClose: () => void; onSave: (title: string) => void }) {
  const [title, setTitle] = useState(conversation.title);
  return (
    <Modal open onClose={onClose} title="Rename conversation">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (title.trim()) onSave(title.trim());
        }}
        className="space-y-4"
      >
        <Input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={120} autoFocus aria-label="Title" />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">Save</Button>
        </div>
      </form>
    </Modal>
  );
}
