"use client";

import { useState } from "react";
import clsx from "clsx";
import { AlertCircle, BookOpenCheck, Check, Copy, Download, FileText, Pencil, RefreshCw, RotateCcw, SearchX, Sparkles } from "lucide-react";
import type { MessageDto, SourceDto } from "@/lib/client/types";
import { download, providerLabel } from "@/lib/client/format";
import { Markdown } from "./markdown";
import { Button } from "../ui/primitives";

function IconButton({ label, onClick, children }: { label: string; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={label} title={label} onClick={onClick} className="rounded-lg p-1.5 text-muted transition hover:bg-surface-2 hover:text-text">
      {children}
    </button>
  );
}

function CopyButton({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <IconButton
      label="Copy"
      onClick={async () => {
        await navigator.clipboard.writeText(text);
        setCopied(true);
        setTimeout(() => setCopied(false), 1500);
      }}
    >
      {copied ? <Check className="size-4 text-success" /> : <Copy className="size-4" />}
    </IconButton>
  );
}

export function UserMessage({ message, canEdit, onEdit }: { message: MessageDto; canEdit: boolean; onEdit: (content: string) => void }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(message.content);
  if (editing) {
    return (
      <div className="ml-auto w-full max-w-[85%] animate-fade-in">
        <textarea
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          aria-label="Edit question"
          className="min-h-24 w-full rounded-2xl border border-brand/50 bg-surface p-3 text-sm outline-none focus:ring-4 focus:ring-brand/10"
          autoFocus
        />
        <div className="mt-2 flex justify-end gap-2">
          <Button variant="ghost" size="sm" onClick={() => setEditing(false)}>
            Cancel
          </Button>
          <Button
            size="sm"
            disabled={!draft.trim()}
            onClick={() => {
              setEditing(false);
              onEdit(draft);
            }}
          >
            Save & ask again
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="group ml-auto flex max-w-[85%] animate-slide-up flex-col items-end" data-testid="user-message">
      {message.intent === "summarize" && <span className="mb-1 text-[11px] font-medium text-brand">Summary request</span>}
      <div className="rounded-2xl rounded-br-md bg-brand px-4 py-2.5 text-[0.95rem] whitespace-pre-wrap text-white shadow-sm shadow-brand/20">{message.content}</div>
      <div className="mt-1 flex gap-0.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100">
        <CopyButton text={message.content} />
        {canEdit && (
          <IconButton
            label="Edit and ask again"
            onClick={() => {
              setDraft(message.content);
              setEditing(true);
            }}
          >
            <Pencil className="size-4" />
          </IconButton>
        )}
      </div>
    </div>
  );
}

function withSources(message: MessageDto): string {
  const cited = message.sources.filter((s) => s.cited);
  if (!cited.length) return message.content;
  const lines = cited.map((s) => `[${s.n}] ${s.title}${s.heading ? ` › ${s.heading}` : ""}${s.pageFrom ? ` (p. ${s.pageFrom})` : ""}`);
  return `${message.content}\n\nSources:\n${lines.join("\n")}`;
}

export function AssistantMessage({
  message,
  streaming,
  isLast,
  modelLabel,
  onRegenerate,
  onCite,
  onShowSources,
}: {
  message: MessageDto;
  streaming: boolean;
  isLast: boolean;
  modelLabel: string;
  onRegenerate: () => void;
  onCite: (message: MessageDto, n: number) => void;
  onShowSources: (message: MessageDto) => void;
}) {
  const pending = streaming && !message.content;
  const cited = message.sources.filter((s) => s.cited);
  const retrieval = message.retrieval as { mode?: string; used?: number; coverage?: string; semanticError?: string };
  const notFound = !streaming && message.status === "complete" && message.answered === false;
  return (
    <div className="group flex animate-slide-up gap-3" data-testid="assistant-message">
      <div className="mt-0.5 grid size-8 shrink-0 place-items-center rounded-xl bg-gradient-to-br from-brand to-[#5aa2ff] text-white shadow-sm shadow-brand/30">
        <Sparkles className="size-4" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="mb-1 flex flex-wrap items-center gap-2 text-xs text-muted">
          <span className="rounded-full bg-brand-soft px-2 py-0.5 font-medium text-brand" data-testid="model-badge">
            {providerLabel(message.provider)} · {modelLabel}
          </span>
          {message.status === "stopped" && <span className="text-warning">Stopped</span>}
          {message.latencyMs != null && !streaming && message.status !== "error" && <span>{(message.latencyMs / 1000).toFixed(1)}s</span>}
          {retrieval.mode && !streaming && (
            <span title="How the answer's context was selected">
              {retrieval.mode === "summary" ? "Summary sampling" : retrieval.mode === "hybrid" ? "Hybrid search" : "Keyword search"} · {retrieval.used ?? 0} passages
            </span>
          )}
        </div>
        {pending ? (
          <div className="flex items-center gap-2 py-2 text-sm text-muted" aria-label="Searching the knowledge base">
            <span className="flex gap-1.5">
              {[0, 1, 2].map((i) => (
                <span key={i} className="size-2 animate-pulse-soft rounded-full bg-brand" style={{ animationDelay: `${i * 0.15}s` }} />
              ))}
            </span>
            {message.sources.length ? `Reading ${message.sources.length} passages…` : "Searching the knowledge base…"}
          </div>
        ) : (
          <div className={clsx(streaming && "typing-caret")}>
            {message.content && <Markdown content={message.content} sourceCount={message.sources.length} onCite={(n) => onCite(message, n)} />}
          </div>
        )}
        {notFound && (
          <p className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-surface-2 px-2.5 py-1 text-xs text-muted" data-testid="not-found">
            <SearchX className="size-3.5" /> Not found in the knowledge base. No sources were cited.
          </p>
        )}
        {retrieval.coverage && !streaming && <p className="mt-2 text-xs text-muted">{retrieval.coverage}</p>}
        {retrieval.semanticError && !streaming && <p className="mt-2 text-xs text-warning">Semantic search was unavailable ({retrieval.semanticError}); keyword search was used.</p>}
        {message.status === "error" && (
          <div role="alert" className="mt-2 flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/8 px-3 py-2.5 text-sm text-danger" data-testid="message-error">
            <AlertCircle className="mt-0.5 size-4 shrink-0" />
            <div className="flex-1">{message.error ?? "The request failed."}</div>
            {isLast && (
              <button type="button" onClick={onRegenerate} className="inline-flex shrink-0 items-center gap-1 font-medium hover:underline">
                <RotateCcw className="size-3.5" /> Retry
              </button>
            )}
          </div>
        )}
        {!streaming && cited.length > 0 && (
          <div className="mt-3 flex flex-wrap gap-1.5" data-testid="sources">
            {cited.slice(0, 6).map((s: SourceDto) => (
              <button
                key={s.n}
                type="button"
                onClick={() => onCite(message, s.n)}
                className="inline-flex max-w-64 items-center gap-1.5 rounded-lg border border-border bg-surface px-2 py-1 text-xs transition hover:border-brand/50 hover:text-brand"
              >
                <span className="font-mono text-brand">{s.n}</span>
                <FileText className="size-3 shrink-0 text-muted" />
                <span className="truncate">{s.title}</span>
              </button>
            ))}
            {message.sources.length > 0 && (
              <button type="button" onClick={() => onShowSources(message)} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs text-muted hover:text-brand">
                <BookOpenCheck className="size-3.5" /> All {message.sources.length} passages
              </button>
            )}
          </div>
        )}
        {!streaming && (
          <div className="mt-1 flex gap-0.5 opacity-0 transition group-hover:opacity-100 focus-within:opacity-100 max-sm:opacity-100">
            {message.content && <CopyButton text={withSources(message)} />}
            {message.content && (
              <IconButton label="Download answer as Markdown" onClick={() => download(`answer-${message.id.slice(0, 8)}.md`, withSources(message), "text/markdown")}>
                <Download className="size-4" />
              </IconButton>
            )}
            {isLast && message.status !== "error" && (
              <IconButton label="Regenerate" onClick={onRegenerate}>
                <RefreshCw className="size-4" />
              </IconButton>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
