"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import clsx from "clsx";
import { AlertTriangle, ArrowLeft, Download, FileSearch, Info, MessagesSquare, Pencil, RefreshCw, ShieldAlert, Sparkles } from "lucide-react";
import { api, errorMessage } from "@/lib/client/api";
import type { DocumentDto, PreviewDto } from "@/lib/client/types";
import { formatBytes, formatNumber, pageLabel, timeAgo } from "@/lib/client/format";
import { Badge, Button, Card, Input, Modal, Skeleton, Textarea } from "../ui/primitives";
import { useToast } from "../ui/toast";
import { useWorkspace } from "../workspace/context";
import { DocIcon, StatusCell } from "./status";

type Meta = {
  author?: string;
  pages?: number;
  sheets?: string[];
  rows?: number;
  words?: number;
  headings?: string[];
  detected?: Record<string, number>;
};

function highlight(text: string, q: string): React.ReactNode {
  if (!q) return text;
  const parts = text.split(new RegExp(`(${q.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi"));
  return parts.map((p, i) => (i % 2 ? <mark key={i} className="hl">{p}</mark> : p));
}

export function DocumentView({ docId }: { docId: string }) {
  const { workspace, can } = useWorkspace();
  const toast = useToast();
  const base = `/api/workspaces/${workspace.id}/documents/${docId}`;
  const [data, setData] = useState<PreviewDto | null>(null);
  const [missing, setMissing] = useState(false);
  const [tab, setTab] = useState<"text" | "passages">("text");
  const [q, setQ] = useState("");
  const [editing, setEditing] = useState(false);

  const load = useCallback(async () => {
    try {
      setData(await api<PreviewDto>(base));
    } catch {
      setMissing(true);
    }
  }, [base]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async load; state is set after the request resolves
    load();
  }, [load]);

  const doc = data?.document;
  const busy = doc && (doc.status === "queued" || doc.status === "processing");
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(async () => {
      try {
        const r = await api<{ documents: DocumentDto[] }>(`/api/workspaces/${workspace.id}/documents/status`, { method: "POST", json: { ids: [docId] } });
        const d = r.documents[0];
        if (d && (d.status === "ready" || d.status === "failed")) load();
        else if (d) setData((cur) => (cur ? { ...cur, document: d } : cur));
      } catch {
        /* keep polling */
      }
    }, 2000);
    return () => clearInterval(t);
  }, [busy, workspace.id, docId, load]);

  const passages = useMemo(() => {
    if (!data) return [];
    const needle = q.trim().toLowerCase();
    return needle ? data.chunks.filter((c) => c.content.toLowerCase().includes(needle) || c.heading.toLowerCase().includes(needle)) : data.chunks;
  }, [data, q]);

  async function reprocess() {
    try {
      const r = await api<{ document: DocumentDto }>(`${base}/process`, { method: "POST" });
      setData((cur) => (cur ? { ...cur, document: r.document } : cur));
      toast("Reprocessing started.", "info");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  if (missing) {
    return (
      <div className="mx-auto max-w-3xl py-16 text-center">
        <p className="font-medium">This document doesn&apos;t exist or was deleted.</p>
        <Link href={`/w/${workspace.id}/kb`} className="mt-3 inline-block text-sm text-brand">
          Back to knowledge
        </Link>
      </div>
    );
  }
  if (!data || !doc) {
    return (
      <div className="mx-auto max-w-5xl space-y-4">
        <Skeleton className="h-8 w-80" />
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-96 w-full" />
      </div>
    );
  }

  const meta = doc.metadata as Meta;
  const detected = Object.entries(meta.detected ?? {}).filter(([, n]) => n > 0);
  const chatHref = `/w/${workspace.id}/chat?kb=${doc.kbId}&doc=${doc.id}`;

  return (
    <div className="mx-auto max-w-5xl">
      <Link href={`/w/${workspace.id}/kb/${doc.kbId}`} className="mb-3 inline-flex items-center gap-1 text-sm text-muted hover:text-text">
        <ArrowLeft className="size-4" /> Knowledge base
      </Link>
      <div className="mb-6 flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
        <div className="flex min-w-0 items-start gap-3">
          <DocIcon type={doc.fileType} className="size-11" />
          <div className="min-w-0">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{doc.title}</h1>
            <p className="mt-1 text-sm text-muted">
              {doc.sourceType === "manual" ? "Typed in" : doc.fileName} · {formatBytes(doc.sizeBytes)} · version {doc.version} · updated {timeAgo(doc.updatedAt)}
              {doc.createdBy ? ` by ${doc.createdBy}` : ""}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link href={chatHref}>
            <Button variant="secondary">
              <MessagesSquare className="size-4" /> Ask
            </Button>
          </Link>
          <Link href={`${chatHref}&summarize=1`}>
            <Button variant="secondary">
              <Sparkles className="size-4" /> Summarize
            </Button>
          </Link>
          {doc.sourceType === "upload" && (
            <a href={`${base}/file`} target="_blank" rel="noopener">
              <Button variant="secondary" aria-label="Download original">
                <Download className="size-4" />
              </Button>
            </a>
          )}
          {can("editor") && doc.sourceType === "manual" && (
            <Button variant="secondary" onClick={() => setEditing(true)}>
              <Pencil className="size-4" /> Edit
            </Button>
          )}
          {can("editor") && (
            <Button variant="secondary" onClick={reprocess} disabled={!!busy}>
              <RefreshCw className="size-4" /> Reprocess
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-[1fr_280px]">
        <div className="min-w-0 space-y-4">
          {doc.status === "failed" && (
            <Card className="flex animate-float-in items-start gap-3 border-danger/30 bg-danger/5 p-4">
              <AlertTriangle className="mt-0.5 size-5 shrink-0 text-danger" />
              <div className="text-sm">
                <p className="font-medium text-danger">Processing failed</p>
                <p className="mt-1">{doc.error}</p>
              </div>
            </Card>
          )}
          {doc.warnings.map((w) => (
            <Card key={w} className="flex items-start gap-3 border-warning/30 bg-warning/5 p-4 text-sm">
              {/injection/i.test(w) ? <ShieldAlert className="mt-0.5 size-5 shrink-0 text-warning" /> : <Info className="mt-0.5 size-5 shrink-0 text-warning" />}
              <p>{w}</p>
            </Card>
          ))}

          <Card className="overflow-hidden">
            <div className="flex flex-col gap-2 border-b border-border p-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex gap-1 rounded-xl bg-surface-2 p-1" role="tablist">
                {(["text", "passages"] as const).map((t) => (
                  <button
                    key={t}
                    role="tab"
                    aria-selected={tab === t}
                    onClick={() => setTab(t)}
                    className={clsx("rounded-lg px-3 py-1.5 text-sm transition", tab === t ? "bg-surface font-medium shadow-sm" : "text-muted hover:text-text")}
                  >
                    {t === "text" ? "Extracted text" : `Passages (${data.chunks.length})`}
                  </button>
                ))}
              </div>
              <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find in document" className="h-9 sm:w-60" aria-label="Find in document" />
            </div>
            {busy ? (
              <div className="p-6">
                <StatusCell doc={doc} />
                <p className="mt-3 text-sm text-muted">The preview appears when indexing finishes.</p>
              </div>
            ) : tab === "text" ? (
              data.text ? (
                <pre className="max-h-[70vh] overflow-auto p-5 font-sans text-sm leading-relaxed whitespace-pre-wrap">
                  {highlight(data.text, q.trim())}
                  {data.truncated && <span className="mt-4 block text-muted">… preview truncated. The full text is indexed.</span>}
                </pre>
              ) : (
                <p className="p-6 text-sm text-muted">No text was extracted.</p>
              )
            ) : (
              <ol className="max-h-[70vh] divide-y divide-border overflow-auto">
                {passages.map((c) => (
                  <li key={c.id} className="p-4">
                    <div className="mb-1.5 flex flex-wrap items-center gap-2 text-xs text-muted">
                      <span className="font-mono">#{c.ord + 1}</span>
                      {c.heading && <span className="truncate font-medium text-text">{c.heading}</span>}
                      {pageLabel(c) && <span>{pageLabel(c)}</span>}
                      <span>~{c.tokenCount} tokens</span>
                      {c.embedded ? <Badge tone="success">Semantic</Badge> : <Badge>Keyword</Badge>}
                      {c.flagged && <Badge tone="warning">Instruction-like text</Badge>}
                    </div>
                    <p className="text-sm leading-relaxed whitespace-pre-wrap">{highlight(c.content, q.trim())}</p>
                  </li>
                ))}
                {passages.length === 0 && <li className="p-6 text-sm text-muted">No passages match.</li>}
              </ol>
            )}
          </Card>
        </div>

        <aside className="space-y-4">
          <Card className="p-4">
            <p className="mb-3 text-xs font-medium tracking-wide text-muted uppercase">Status</p>
            <StatusCell doc={doc} />
            {doc.processedAt && <p className="mt-2 text-xs text-muted">Indexed {timeAgo(doc.processedAt)}</p>}
          </Card>
          <Card className="p-4">
            <p className="mb-3 text-xs font-medium tracking-wide text-muted uppercase">Details</p>
            <dl className="space-y-2 text-sm">
              {[
                ["Type", doc.fileType === "manual" ? "Typed in" : doc.fileType.toUpperCase()],
                ["Words", meta.words != null ? formatNumber(meta.words) : null],
                ["Characters", formatNumber(doc.charCount)],
                ["Passages", formatNumber(doc.chunkCount)],
                ["Pages", meta.pages ?? null],
                ["Sheets", meta.sheets?.length ? meta.sheets.join(", ") : null],
                ["Rows", meta.rows != null ? formatNumber(meta.rows) : null],
                ["Author", meta.author ?? null],
              ]
                .filter(([, v]) => v != null && v !== "")
                .map(([k, v]) => (
                  <div key={k as string} className="flex justify-between gap-3">
                    <dt className="text-muted">{k}</dt>
                    <dd className="truncate text-right font-medium">{v}</dd>
                  </div>
                ))}
            </dl>
          </Card>
          {detected.length > 0 && (
            <Card className="p-4">
              <p className="mb-3 flex items-center gap-1.5 text-xs font-medium tracking-wide text-muted uppercase">
                <FileSearch className="size-3.5" /> Detected
              </p>
              <div className="flex flex-wrap gap-1.5">
                {detected.map(([k, n]) => (
                  <Badge key={k}>
                    {n} {k}
                  </Badge>
                ))}
              </div>
            </Card>
          )}
          {!!meta.headings?.length && (
            <Card className="p-4">
              <p className="mb-3 text-xs font-medium tracking-wide text-muted uppercase">Outline</p>
              <ul className="max-h-72 space-y-1.5 overflow-auto text-sm">
                {meta.headings.map((h, i) => (
                  <li key={i}>
                    <button className="text-left text-muted hover:text-brand" onClick={() => setQ(h.slice(0, 60))}>
                      {h}
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </aside>
      </div>

      {editing && <EditManual doc={doc} initial={data.text} onClose={() => setEditing(false)} onSaved={load} />}
    </div>
  );
}

function EditManual({ doc, initial, onClose, onSaved }: { doc: DocumentDto; initial: string; onClose: () => void; onSaved: () => void }) {
  const { workspace } = useWorkspace();
  const toast = useToast();
  const [content, setContent] = useState(initial);
  const [busy, setBusy] = useState(false);
  return (
    <Modal open onClose={onClose} title={`Edit "${doc.title}"`} wide>
      <form
        className="space-y-4"
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          try {
            await api(`/api/workspaces/${workspace.id}/documents/${doc.id}`, { method: "PATCH", json: { content } });
            toast("Saved. Re-indexing now.", "success");
            onSaved();
            onClose();
          } catch (err) {
            toast(errorMessage(err), "error");
          } finally {
            setBusy(false);
          }
        }}
      >
        <Textarea value={content} onChange={(e) => setContent(e.target.value)} rows={16} required className="font-mono text-[13px]" aria-label="Content" />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Save and re-index
          </Button>
        </div>
      </form>
    </Modal>
  );
}
