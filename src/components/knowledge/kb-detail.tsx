"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import {
  ArrowLeft,
  CheckCircle2,
  CloudUpload,
  Download,
  Eye,
  FolderInput,
  FolderPlus,
  Folders,
  Inbox,
  MessagesSquare,
  MoreHorizontal,
  NotebookPen,
  Pencil,
  RefreshCw,
  Replace,
  Search,
  Settings2,
  Trash2,
  X,
  XCircle,
} from "lucide-react";
import { api, errorMessage } from "@/lib/client/api";
import type { DocumentDto, KnowledgeBaseDto } from "@/lib/client/types";
import { formatBytes, formatNumber, timeAgo } from "@/lib/client/format";
import { Button, Card, EmptyState, Field, Input, Modal, Progress, Select, Skeleton, Textarea } from "../ui/primitives";
import { Menu } from "../ui/menu";
import { useToast } from "../ui/toast";
import { useWorkspace } from "../workspace/context";
import { ACCEPT, precheck, uploadFile } from "./upload";
import { DocIcon, StatusCell } from "./status";
import { KbSettings } from "./kb-settings";

interface UploadItem {
  key: string;
  name: string;
  size: number;
  progress: number;
  state: "waiting" | "uploading" | "done" | "error";
  error?: string;
}

type Filter = { collection: string; status: string; q: string };

export function KnowledgeBaseDetail({ kbId }: { kbId: string }) {
  const { workspace, can, refreshKnowledgeBases } = useWorkspace();
  const router = useRouter();
  const toast = useToast();
  const base = `/api/workspaces/${workspace.id}`;
  const [kb, setKb] = useState<KnowledgeBaseDto | null>(null);
  const [docs, setDocs] = useState<DocumentDto[] | null>(null);
  const [filter, setFilter] = useState<Filter>({ collection: "", status: "", q: "" });
  const [query, setQuery] = useState("");
  const [uploads, setUploads] = useState<UploadItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [manual, setManual] = useState(false);
  const [settings, setSettings] = useState(false);
  const [renaming, setRenaming] = useState<DocumentDto | null>(null);
  const [moving, setMoving] = useState<DocumentDto | null>(null);
  const [newCollection, setNewCollection] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const replaceTarget = useRef<DocumentDto | null>(null);
  const editor = can("editor");

  const loadKb = useCallback(async () => {
    const r = await api<{ knowledgeBase: KnowledgeBaseDto }>(`${base}/kbs/${kbId}`);
    setKb(r.knowledgeBase);
  }, [base, kbId]);

  const loadDocs = useCallback(async () => {
    const sp = new URLSearchParams({ kbId });
    if (filter.collection) sp.set("collectionId", filter.collection);
    if (filter.status) sp.set("status", filter.status);
    if (filter.q) sp.set("q", filter.q);
    const r = await api<{ documents: DocumentDto[] }>(`${base}/documents?${sp}`);
    setDocs(r.documents);
  }, [base, kbId, filter]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async load; state is set after the request resolves
    loadKb().catch(() => router.replace(`/w/${workspace.id}/kb`));
  }, [loadKb, router, workspace.id]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async load; state is set after the request resolves
    loadDocs().catch((e) => toast(errorMessage(e), "error"));
  }, [loadDocs, toast]);

  // Debounced search.
  useEffect(() => {
    const t = setTimeout(() => setFilter((f) => (f.q === query.trim() ? f : { ...f, q: query.trim() })), 300);
    return () => clearTimeout(t);
  }, [query]);

  // Poll documents that are still being indexed.
  const pending = useMemo(() => (docs ?? []).filter((d) => d.status === "queued" || d.status === "processing").map((d) => d.id), [docs]);
  const pendingKey = pending.join(",");
  useEffect(() => {
    if (!pendingKey) return;
    const ids = pendingKey.split(",");
    let alive = true;
    const tick = async () => {
      try {
        const r = await api<{ documents: DocumentDto[] }>(`${base}/documents/status`, { method: "POST", json: { ids } });
        if (!alive) return;
        const byId = new Map(r.documents.map((d) => [d.id, d]));
        let finished = false;
        setDocs((cur) =>
          cur?.map((d) => {
            const u = byId.get(d.id);
            if (u && (u.status === "ready" || u.status === "failed") && d.status !== u.status) finished = true;
            return u ?? d;
          }) ?? cur,
        );
        if (finished) loadKb().catch(() => {});
      } catch {
        /* keep polling */
      }
    };
    const t = setInterval(tick, 2000);
    tick();
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [pendingKey, base, loadKb]);

  const collectionName = useCallback((id: string | null) => kb?.collections.find((c) => c.id === id)?.name ?? null, [kb]);

  async function startUploads(files: File[]) {
    if (!editor || !files.length) return;
    const collectionId = filter.collection && filter.collection !== "none" ? filter.collection : "";
    const items: UploadItem[] = files.map((f, i) => ({ key: `${Date.now()}-${i}-${f.name}`, name: f.name, size: f.size, progress: 0, state: "waiting" }));
    setUploads((u) => [...u.filter((x) => x.state !== "done"), ...items]);
    const patch = (key: string, p: Partial<UploadItem>) => setUploads((u) => u.map((x) => (x.key === key ? { ...x, ...p } : x)));
    // Upload two at a time; each request carries one file so it stays under the platform's body limit.
    let next = 0;
    let ok = 0;
    const worker = async () => {
      while (next < files.length) {
        const i = next++;
        const file = files[i];
        const item = items[i];
        const problem = precheck(file);
        if (problem) {
          patch(item.key, { state: "error", error: problem });
          continue;
        }
        patch(item.key, { state: "uploading" });
        try {
          const doc = await uploadFile(`${base}/documents`, { kbId, ...(collectionId ? { collectionId } : {}) }, file, (p) => patch(item.key, { progress: p })).promise;
          patch(item.key, { state: "done", progress: 100 });
          setDocs((cur) => [doc, ...(cur ?? []).filter((d) => d.id !== doc.id)]);
          ok++;
        } catch (err) {
          patch(item.key, { state: "error", error: errorMessage(err) });
        }
      }
    };
    await Promise.all([worker(), worker()]);
    if (ok) {
      toast(`${ok} file${ok === 1 ? "" : "s"} uploaded. Indexing has started.`, "success");
      loadKb().catch(() => {});
      refreshKnowledgeBases().catch(() => {});
      setTimeout(() => setUploads((u) => u.filter((x) => x.state !== "done")), 2500);
    }
  }

  async function act(doc: DocumentDto, action: "reprocess" | "delete") {
    try {
      if (action === "delete") {
        if (!confirm(`Delete "${doc.title}"? Its passages are removed from search immediately.`)) return;
        await api(`${base}/documents/${doc.id}`, { method: "DELETE" });
        setDocs((cur) => cur?.filter((d) => d.id !== doc.id) ?? cur);
        toast("Document deleted.", "success");
      } else {
        const r = await api<{ document: DocumentDto }>(`${base}/documents/${doc.id}/process`, { method: "POST" });
        setDocs((cur) => cur?.map((d) => (d.id === doc.id ? r.document : d)) ?? cur);
        toast("Reprocessing started.", "info");
      }
      loadKb().catch(() => {});
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  async function onReplace(file: File | undefined) {
    const doc = replaceTarget.current;
    if (!file || !doc) return;
    const problem = precheck(file);
    if (problem) return toast(problem, "error");
    try {
      const r = await uploadFile(`${base}/documents/${doc.id}/replace`, {}, file, () => {}).promise;
      setDocs((cur) => cur?.map((d) => (d.id === doc.id ? r : d)) ?? cur);
      toast("File replaced. Re-indexing now.", "success");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  async function deleteCollection(id: string, name: string) {
    if (!confirm(`Delete the collection "${name}"? Its documents are kept and become unfiled.`)) return;
    try {
      await api(`${base}/collections/${id}`, { method: "DELETE" });
      if (filter.collection === id) setFilter((f) => ({ ...f, collection: "" }));
      await loadKb();
      loadDocs().catch(() => {});
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  async function renameCollection(id: string, current: string) {
    const name = prompt("Rename collection", current)?.trim();
    if (!name || name === current) return;
    try {
      await api(`${base}/collections/${id}`, { method: "PATCH", json: { name } });
      await loadKb();
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  if (!kb) {
    return (
      <div className="mx-auto max-w-6xl space-y-4">
        <Skeleton className="h-8 w-64" />
        <Skeleton className="h-40 w-full" />
        <Skeleton className="h-72 w-full" />
      </div>
    );
  }

  const activeUploads = uploads.length > 0;

  return (
    <div
      className="mx-auto max-w-6xl"
      onDragOver={(e) => {
        if (!editor || !e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setDragging(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget === e.target || !e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        if (!editor) return;
        e.preventDefault();
        setDragging(false);
        startUploads(Array.from(e.dataTransfer.files));
      }}
    >
      <Link href={`/w/${workspace.id}/kb`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-text">
        <ArrowLeft className="size-4" /> Knowledge
      </Link>
      <div className="mb-6 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div className="min-w-0">
          <h1 className="truncate text-2xl font-semibold tracking-tight">{kb.name}</h1>
          <p className="mt-1 text-sm text-muted">
            {formatNumber(kb.stats.documents)} documents · {formatNumber(kb.stats.chunks)} passages · {formatBytes(kb.stats.bytes)}
            {kb.embeddingProvider ? ` · ${Math.round((kb.stats.embeddedChunks / Math.max(1, kb.stats.chunks)) * 100)}% semantically indexed` : " · keyword search"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={`/w/${workspace.id}/chat?kb=${kb.id}`}>
            <Button variant="secondary">
              <MessagesSquare className="size-4" /> Ask
            </Button>
          </Link>
          {editor && (
            <>
              <Button variant="secondary" onClick={() => setSettings(true)} aria-label="Knowledge base settings">
                <Settings2 className="size-4" />
              </Button>
              <Button variant="secondary" onClick={() => setManual(true)}>
                <NotebookPen className="size-4" /> Add text
              </Button>
              <Button onClick={() => fileInput.current?.click()}>
                <CloudUpload className="size-4" /> Upload
              </Button>
            </>
          )}
          <input
            ref={fileInput}
            type="file"
            multiple
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              startUploads(Array.from(e.target.files ?? []));
              e.target.value = "";
            }}
          />
          <input
            ref={replaceInput}
            type="file"
            accept={ACCEPT}
            className="hidden"
            onChange={(e) => {
              onReplace(e.target.files?.[0]);
              e.target.value = "";
            }}
          />
        </div>
      </div>

      {editor && (
        <button
          type="button"
          onClick={() => fileInput.current?.click()}
          className={clsx(
            "mb-6 flex w-full flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-8 text-center transition-all duration-200",
            dragging ? "drop-active scale-[1.01] border-brand bg-brand-soft/50" : "border-border bg-surface/60 hover:border-brand/50 hover:bg-surface",
          )}
        >
          <CloudUpload className={clsx("size-8 text-brand transition-transform duration-300", dragging && "-translate-y-1 scale-110")} />
          <p className="mt-2 font-medium">{dragging ? "Drop to upload" : "Drag files here or click to browse"}</p>
          <p className="mt-1 text-xs text-muted">PDF, Word, Excel, CSV, Markdown, text, HTML or JSON · up to 4 MB each</p>
        </button>
      )}

      {activeUploads && (
        <Card className="mb-6 animate-float-in divide-y divide-border">
          <div className="flex items-center justify-between px-4 py-2.5 text-sm">
            <span className="font-medium">Uploads</span>
            <button className="text-muted hover:text-text" aria-label="Clear uploads" onClick={() => setUploads((u) => u.filter((x) => x.state === "uploading" || x.state === "waiting"))}>
              <X className="size-4" />
            </button>
          </div>
          {uploads.map((u) => (
            <div key={u.key} className="flex items-center gap-3 px-4 py-3">
              <DocIcon type={u.name.split(".").pop()?.toLowerCase() ?? ""} />
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-3 text-sm">
                  <span className="truncate">{u.name}</span>
                  <span className="shrink-0 text-xs text-muted">{formatBytes(u.size)}</span>
                </div>
                {u.state === "error" ? (
                  <p className="mt-1 text-xs text-danger">{u.error}</p>
                ) : (
                  <Progress className="mt-2" value={u.progress} tone={u.state === "done" ? "success" : "brand"} label={`Uploading ${u.name}`} />
                )}
              </div>
              {u.state === "done" && <CheckCircle2 className="size-5 shrink-0 animate-fade-in text-success" />}
              {u.state === "error" && <XCircle className="size-5 shrink-0 text-danger" />}
            </div>
          ))}
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-[220px_1fr]">
        <aside className="space-y-1">
          <p className="px-2 pb-1 text-xs font-medium tracking-wide text-muted uppercase">Collections</p>
          {[
            { id: "", name: "All documents", icon: Folders, count: kb.stats.documents },
            { id: "none", name: "Unfiled", icon: Inbox, count: kb.stats.documents - kb.collections.reduce((n, c) => n + c.documents, 0) },
          ].map((c) => (
            <button
              key={c.id || "all"}
              onClick={() => setFilter((f) => ({ ...f, collection: c.id }))}
              className={clsx(
                "flex w-full items-center gap-2 rounded-xl px-3 py-2 text-left text-sm transition",
                filter.collection === c.id ? "bg-brand-soft font-medium text-brand" : "text-muted hover:bg-surface-2 hover:text-text",
              )}
            >
              <c.icon className="size-4" />
              <span className="flex-1 truncate">{c.name}</span>
              <span className="text-xs">{c.count}</span>
            </button>
          ))}
          {kb.collections.map((c) => (
            <div
              key={c.id}
              className={clsx(
                "group flex items-center rounded-xl text-sm transition",
                filter.collection === c.id ? "bg-brand-soft font-medium text-brand" : "text-muted hover:bg-surface-2 hover:text-text",
              )}
            >
              <button onClick={() => setFilter((f) => ({ ...f, collection: c.id }))} className="flex min-w-0 flex-1 items-center gap-2 px-3 py-2 text-left">
                <FolderInput className="size-4 shrink-0" />
                <span className="flex-1 truncate">{c.name}</span>
                <span className="text-xs">{c.documents}</span>
              </button>
              {editor && (
                <Menu
                  label={`Actions for ${c.name}`}
                  trigger={<MoreHorizontal className="mr-1 size-4 opacity-60 group-hover:opacity-100" />}
                  items={[
                    { label: "Rename", icon: Pencil, onSelect: () => renameCollection(c.id, c.name) },
                    { label: "Delete", icon: Trash2, danger: true, onSelect: () => deleteCollection(c.id, c.name) },
                  ]}
                />
              )}
            </div>
          ))}
          {editor && (
            <button onClick={() => setNewCollection(true)} className="flex w-full items-center gap-2 rounded-xl px-3 py-2 text-sm text-muted hover:bg-surface-2 hover:text-text">
              <FolderPlus className="size-4" /> New collection
            </button>
          )}
        </aside>

        <section className="min-w-0">
          <div className="mb-3 flex flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
              <Input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search titles, file names and content" className="pl-9" aria-label="Search documents" />
            </div>
            <Select value={filter.status} onChange={(e) => setFilter((f) => ({ ...f, status: e.target.value }))} className="sm:w-44" aria-label="Filter by status">
              <option value="">Any status</option>
              <option value="ready">Ready</option>
              <option value="processing">Processing</option>
              <option value="queued">Queued</option>
              <option value="failed">Failed</option>
            </Select>
          </div>

          {docs === null ? (
            <div className="space-y-2">
              {[0, 1, 2].map((i) => (
                <Skeleton key={i} className="h-16 w-full" />
              ))}
            </div>
          ) : docs.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title={filter.q || filter.status ? "No matching documents" : "No documents here yet"}
              body={filter.q || filter.status ? "Try a different search or filter." : "Upload files or add information by typing it in. Indexing starts right away."}
            />
          ) : (
            <Card className="overflow-hidden">
              <ul className="divide-y divide-border">
                {docs.map((d) => (
                  <li key={d.id} className="flex animate-fade-in items-center gap-3 px-4 py-3 transition hover:bg-surface-2/50">
                    <DocIcon type={d.fileType} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/w/${workspace.id}/documents/${d.id}`} className="block truncate font-medium hover:text-brand">
                        {d.title}
                      </Link>
                      <p className="truncate text-xs text-muted">
                        {d.sourceType === "manual" ? "Typed in" : d.fileName} · {formatBytes(d.sizeBytes)}
                        {d.chunkCount ? ` · ${d.chunkCount} passages` : ""}
                        {collectionName(d.collectionId) ? ` · ${collectionName(d.collectionId)}` : ""} · {timeAgo(d.updatedAt)}
                      </p>
                      {d.status === "failed" && d.error && <p className="mt-0.5 line-clamp-2 text-xs text-danger">{d.error}</p>}
                    </div>
                    <div className="hidden shrink-0 sm:block">
                      <StatusCell doc={d} />
                    </div>
                    <Menu
                      label={`Actions for ${d.title}`}
                      trigger={<MoreHorizontal className="size-5 text-muted" />}
                      items={[
                        { label: "Preview", icon: Eye, onSelect: () => router.push(`/w/${workspace.id}/documents/${d.id}`) },
                        { label: "Ask about this", icon: MessagesSquare, onSelect: () => router.push(`/w/${workspace.id}/chat?kb=${kb.id}&doc=${d.id}`) },
                        ...(d.sourceType === "upload"
                          ? [{ label: "Download original", icon: Download, onSelect: () => window.open(`${base}/documents/${d.id}/file`, "_blank", "noopener") }]
                          : []),
                        ...(editor
                          ? [
                              { label: "Rename", icon: Pencil, onSelect: () => setRenaming(d) },
                              { label: "Move to collection", icon: FolderInput, onSelect: () => setMoving(d) },
                              { label: "Reprocess", icon: RefreshCw, onSelect: () => act(d, "reprocess") },
                              ...(d.sourceType === "upload"
                                ? [
                                    {
                                      label: "Replace file",
                                      icon: Replace,
                                      onSelect: () => {
                                        replaceTarget.current = d;
                                        replaceInput.current?.click();
                                      },
                                    },
                                  ]
                                : []),
                              { label: "Delete", icon: Trash2, danger: true, onSelect: () => act(d, "delete") },
                            ]
                          : []),
                      ]}
                    />
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </section>
      </div>

      {manual && (
        <ManualEntry
          kb={kb}
          defaultCollection={filter.collection && filter.collection !== "none" ? filter.collection : ""}
          onClose={() => setManual(false)}
          onCreated={(doc) => {
            setDocs((cur) => [doc, ...(cur ?? [])]);
            loadKb().catch(() => {});
          }}
        />
      )}
      {settings && (
        <KbSettings
          kb={kb}
          onClose={() => setSettings(false)}
          onChanged={(next) => {
            setKb(next);
            loadDocs().catch(() => {});
            refreshKnowledgeBases().catch(() => {});
          }}
        />
      )}
      {renaming && (
        <RenameDocument
          doc={renaming}
          onClose={() => setRenaming(null)}
          onSaved={(doc) => setDocs((cur) => cur?.map((d) => (d.id === doc.id ? doc : d)) ?? cur)}
        />
      )}
      {moving && (
        <MoveDocument
          doc={moving}
          kb={kb}
          onClose={() => setMoving(null)}
          onSaved={() => {
            loadDocs().catch(() => {});
            loadKb().catch(() => {});
          }}
        />
      )}
      {newCollection && (
        <NewCollection
          kbId={kb.id}
          onClose={() => setNewCollection(false)}
          onCreated={(id) => {
            loadKb().catch(() => {});
            setFilter((f) => ({ ...f, collection: id }));
          }}
        />
      )}
    </div>
  );
}

function ManualEntry({ kb, defaultCollection, onClose, onCreated }: { kb: KnowledgeBaseDto; defaultCollection: string; onClose: () => void; onCreated: (d: DocumentDto) => void }) {
  const { workspace } = useWorkspace();
  const toast = useToast();
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [collectionId, setCollectionId] = useState(defaultCollection);
  const [busy, setBusy] = useState(false);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ document: DocumentDto }>(`/api/workspaces/${workspace.id}/documents/manual`, {
        method: "POST",
        json: { kbId: kb.id, collectionId: collectionId || null, title, content },
      });
      onCreated(r.document);
      toast("Added. Indexing has started.", "success");
      onClose();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }
  return (
    <Modal open onClose={onClose} title="Add information" wide>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Title" htmlFor="m-title">
          <Input id="m-title" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Opening hours and holiday schedule" required maxLength={200} autoFocus />
        </Field>
        <Field label="Content" htmlFor="m-content" hint="Plain text or Markdown. Use # headings to help answers cite the right section.">
          <Textarea id="m-content" value={content} onChange={(e) => setContent(e.target.value)} rows={12} required maxLength={500000} className="font-mono text-[13px]" />
        </Field>
        {kb.collections.length > 0 && (
          <Field label="Collection" htmlFor="m-col">
            <Select id="m-col" value={collectionId} onChange={(e) => setCollectionId(e.target.value)}>
              <option value="">Unfiled</option>
              {kb.collections.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Add to knowledge base
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function RenameDocument({ doc, onClose, onSaved }: { doc: DocumentDto; onClose: () => void; onSaved: (d: DocumentDto) => void }) {
  const { workspace } = useWorkspace();
  const toast = useToast();
  const [title, setTitle] = useState(doc.title);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title="Rename document">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const r = await api<{ document: DocumentDto }>(`/api/workspaces/${workspace.id}/documents/${doc.id}`, { method: "PATCH", json: { title } });
            onSaved(r.document);
            onClose();
          } catch (err) {
            toast(errorMessage(err), "error");
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Title" htmlFor="r-title">
          <Input id="r-title" value={title} onChange={(e) => setTitle(e.target.value)} required maxLength={200} autoFocus />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Save
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function MoveDocument({ doc, kb, onClose, onSaved }: { doc: DocumentDto; kb: KnowledgeBaseDto; onClose: () => void; onSaved: () => void }) {
  const { workspace } = useWorkspace();
  const toast = useToast();
  const [collectionId, setCollectionId] = useState(doc.collectionId ?? "");
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title="Move to collection">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await api(`/api/workspaces/${workspace.id}/documents/${doc.id}`, { method: "PATCH", json: { collectionId: collectionId || null } });
            onSaved();
            onClose();
          } catch (err) {
            toast(errorMessage(err), "error");
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Collection" htmlFor="mv-col" hint={kb.collections.length ? undefined : "Create a collection first from the sidebar."}>
          <Select id="mv-col" value={collectionId} onChange={(e) => setCollectionId(e.target.value)}>
            <option value="">Unfiled</option>
            {kb.collections.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Move
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function NewCollection({ kbId, onClose, onCreated }: { kbId: string; onClose: () => void; onCreated: (id: string) => void }) {
  const { workspace } = useWorkspace();
  const toast = useToast();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title="New collection">
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            const r = await api<{ collection: { id: string } }>(`/api/workspaces/${workspace.id}/kbs/${kbId}/collections`, { method: "POST", json: { name } });
            onCreated(r.collection.id);
            onClose();
          } catch (err) {
            toast(errorMessage(err), "error");
          } finally {
            setBusy(false);
          }
        }}
      >
        <Field label="Name" htmlFor="c-name" hint="Collections group documents so you can ask about just that group.">
          <Input id="c-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} placeholder="e.g. Policies" autoFocus />
        </Field>
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Create
          </Button>
        </div>
      </form>
    </Modal>
  );
}
