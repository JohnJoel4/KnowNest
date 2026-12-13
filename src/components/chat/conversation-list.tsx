"use client";

import clsx from "clsx";
import { Archive, ArchiveRestore, Download, FileJson, MoreHorizontal, Pencil, Plus, Search, Trash2, X } from "lucide-react";
import type { ConversationSummary } from "@/lib/client/types";
import { groupByDate } from "@/lib/client/format";
import { Menu } from "../ui/menu";
import { Button, Skeleton } from "../ui/primitives";

export function ConversationList({
  conversations,
  activeId,
  loading,
  query,
  onQuery,
  showArchived,
  onToggleArchived,
  onSelect,
  onNew,
  onRename,
  onArchive,
  onDelete,
  onExport,
  onClose,
}: {
  conversations: ConversationSummary[];
  activeId: string | null;
  loading: boolean;
  query: string;
  onQuery: (q: string) => void;
  showArchived: boolean;
  onToggleArchived: () => void;
  onSelect: (id: string) => void;
  onNew: () => void;
  onRename: (c: ConversationSummary) => void;
  onArchive: (c: ConversationSummary) => void;
  onDelete: (c: ConversationSummary) => void;
  onExport: (c: ConversationSummary, format: "md" | "json") => void;
  onClose?: () => void;
}) {
  const groups = groupByDate(conversations);
  return (
    <div className="flex h-full flex-col bg-surface">
      <div className="flex items-center gap-2 p-3">
        <Button className="flex-1" onClick={onNew} data-testid="new-chat">
          <Plus className="size-4" /> New chat
        </Button>
        {onClose && (
          <button aria-label="Close conversations" onClick={onClose} className="rounded-lg p-2 text-muted hover:bg-surface-2 md:hidden">
            <X className="size-5" />
          </button>
        )}
      </div>
      <div className="px-3 pb-2">
        <div className="relative">
          <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted" />
          <input
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="Search conversations"
            aria-label="Search conversations"
            className="h-9 w-full rounded-xl border border-border bg-surface-2/60 pr-3 pl-9 text-sm outline-none focus:border-brand focus:bg-surface"
          />
        </div>
      </div>
      <nav className="flex-1 overflow-y-auto px-2 pb-3" aria-label="Conversations">
        {loading ? (
          <div className="space-y-2 p-2">
            {[0, 1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-9 w-full" />
            ))}
          </div>
        ) : conversations.length === 0 ? (
          <p className="px-3 py-6 text-center text-sm text-muted">{query ? "No conversations match." : showArchived ? "No archived conversations." : "No conversations yet."}</p>
        ) : (
          groups.map((g) => (
            <div key={g.label} className="mt-2">
              <p className="px-3 py-1 text-[11px] font-semibold tracking-wide text-muted uppercase">{g.label}</p>
              {g.items.map((c) => (
                <div
                  key={c.id}
                  className={clsx(
                    "group flex items-center rounded-xl transition",
                    c.id === activeId ? "bg-brand-soft text-brand" : "text-text hover:bg-surface-2",
                  )}
                >
                  <button onClick={() => onSelect(c.id)} className="min-w-0 flex-1 px-3 py-2 text-left" data-testid="conversation-item">
                    <span className="block truncate text-sm">{c.title}</span>
                    {(c.snippet || c.kbName) && <span className="block truncate text-[11px] text-muted">{c.snippet ?? c.kbName}</span>}
                  </button>
                  <Menu
                    label={`Actions for ${c.title}`}
                    trigger={<MoreHorizontal className="size-4 opacity-0 group-hover:opacity-100 max-md:opacity-100" />}
                    items={[
                      { label: "Rename", icon: Pencil, onSelect: () => onRename(c) },
                      { label: c.archived ? "Restore" : "Archive", icon: c.archived ? ArchiveRestore : Archive, onSelect: () => onArchive(c) },
                      { label: "Export Markdown", icon: Download, onSelect: () => onExport(c, "md") },
                      { label: "Export JSON", icon: FileJson, onSelect: () => onExport(c, "json") },
                      { label: "Delete", icon: Trash2, danger: true, onSelect: () => onDelete(c) },
                    ]}
                  />
                </div>
              ))}
            </div>
          ))
        )}
      </nav>
      <button onClick={onToggleArchived} className="flex items-center gap-2 border-t border-border px-4 py-3 text-sm text-muted hover:text-text">
        <Archive className="size-4" /> {showArchived ? "Show active conversations" : "Show archived"}
      </button>
    </div>
  );
}
