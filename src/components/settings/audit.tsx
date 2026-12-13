"use client";

import { useEffect, useState } from "react";
import { ScrollText } from "lucide-react";
import { api, errorMessage } from "@/lib/client/api";
import { Card, EmptyState, Skeleton } from "../ui/primitives";
import { useWorkspace } from "../workspace/context";
import { ACTION_LABEL } from "../workspace/dashboard";

interface Entry {
  id: string;
  action: string;
  targetType: string | null;
  detail: Record<string, unknown> | null;
  actor: string | null;
  actorEmail: string | null;
  createdAt: string;
}

function describe(detail: Record<string, unknown> | null): string {
  if (!detail) return "";
  return Object.entries(detail)
    .filter(([, v]) => v != null && v !== "" && typeof v !== "object")
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(" · ");
}

export function AuditSettings() {
  const { workspace, can } = useWorkspace();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    api<{ entries: Entry[] }>(`/api/workspaces/${workspace.id}/audit`)
      .then((r) => setEntries(r.entries))
      .catch((e) => setError(errorMessage(e)));
  }, [workspace.id]);

  if (!can("admin")) return <p className="text-sm text-muted">Only owners and admins can view the audit log.</p>;
  if (error) return <p className="text-sm text-danger">{error}</p>;
  if (!entries)
    return (
      <div className="space-y-2">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-12 w-full" />
        ))}
      </div>
    );
  if (!entries.length) return <EmptyState icon={ScrollText} title="Nothing recorded yet" body="Changes to documents, members, keys and settings appear here." />;
  return (
    <Card className="overflow-hidden">
      <p className="border-b border-border px-5 py-3 text-xs text-muted">The latest 200 changes in this workspace. Entries can&apos;t be edited or deleted by members.</p>
      <ul className="divide-y divide-border">
        {entries.map((e) => (
          <li key={e.id} className="flex flex-col gap-0.5 px-5 py-3 sm:flex-row sm:items-center sm:gap-4">
            <time className="w-40 shrink-0 text-xs text-muted" dateTime={e.createdAt}>
              {new Date(e.createdAt).toLocaleString()}
            </time>
            <div className="min-w-0 flex-1 text-sm">
              <b className="font-medium">{e.actor ?? "Deleted user"}</b> {ACTION_LABEL[e.action] ?? e.action}
              {describe(e.detail) && <span className="block truncate text-xs text-muted">{describe(e.detail)}</span>}
            </div>
            <code className="shrink-0 text-[11px] text-muted">{e.action}</code>
          </li>
        ))}
      </ul>
    </Card>
  );
}
