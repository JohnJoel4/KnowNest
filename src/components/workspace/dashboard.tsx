"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import clsx from "clsx";
import { AlertTriangle, ArrowRight, CheckCircle2, Circle, Coins, FileText, HardDrive, KeyRound, Library, MessageCircleQuestion, Upload } from "lucide-react";
import { api } from "@/lib/client/api";
import type { DashboardDto } from "@/lib/client/types";
import { formatBytes, formatNumber, formatUsd, providerLabel, timeAgo } from "@/lib/client/format";
import { Card, PageHeader, Select, Skeleton } from "../ui/primitives";
import { useWorkspace } from "./context";

function Stat({ icon: Icon, label, value, sub, tone }: { icon: React.ComponentType<{ className?: string }>; label: string; value: string; sub?: React.ReactNode; tone?: "danger" }) {
  return (
    <Card className="animate-float-in p-5">
      <div className="flex items-center justify-between">
        <span className="text-sm text-muted">{label}</span>
        <span className={clsx("grid size-9 place-items-center rounded-xl", tone === "danger" ? "bg-danger/10 text-danger" : "bg-brand-soft text-brand")}>
          <Icon className="size-[18px]" />
        </span>
      </div>
      <p className="mt-3 text-2xl font-semibold tracking-tight">{value}</p>
      {sub && <p className="mt-1 text-xs text-muted">{sub}</p>}
    </Card>
  );
}

export const ACTION_LABEL: Record<string, string> = {
  "workspace.create": "created the workspace",
  "workspace.update": "updated workspace details",
  "workspace.export": "exported the workspace",
  "kb.create": "created a knowledge base",
  "kb.update": "updated a knowledge base",
  "kb.rebuild": "rebuilt an index",
  "kb.delete": "deleted a knowledge base",
  "collection.create": "created a collection",
  "collection.delete": "deleted a collection",
  "document.upload": "uploaded a document",
  "document.upload_rejected": "had an upload rejected",
  "document.create_manual": "added information manually",
  "document.edit": "edited a document",
  "document.replace": "replaced a document",
  "document.reprocess": "reprocessed a document",
  "document.update": "renamed or moved a document",
  "document.delete": "deleted a document",
  "member.add": "added a member",
  "member.role": "changed a member's role",
  "member.remove": "removed a member",
  "member.leave": "left the workspace",
  "credential.save": "connected an AI provider",
  "credential.delete": "removed an AI provider key",
};

export function DashboardView() {
  const { workspace, knowledgeBases, providers } = useWorkspace();
  const [days, setDays] = useState(30);
  const [data, setData] = useState<DashboardDto | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () =>
      api<DashboardDto>(`/api/workspaces/${workspace.id}/dashboard?days=${days}`).then((d) => {
        if (alive) setData(d);
      });
    load();
    const t = setInterval(load, 15_000);
    return () => {
      alive = false;
      clearInterval(t);
    };
  }, [workspace.id, days]);

  const base = `/w/${workspace.id}`;
  const connected = providers.some((p) => p.connected && p.provider !== "mock") || providers.some((p) => p.connected);
  const setup = [
    { done: connected, label: "Connect an AI provider", href: `${base}/settings/providers`, icon: KeyRound },
    { done: knowledgeBases.length > 0, label: "Create a knowledge base", href: `${base}/kb`, icon: Library },
    { done: (data?.totals.documents ?? 0) > 0, label: "Upload documents or add information", href: knowledgeBases[0] ? `${base}/kb/${knowledgeBases[0].id}` : `${base}/kb`, icon: Upload },
    { done: (data?.totals.conversations ?? 0) > 0, label: "Ask your first question", href: `${base}/chat`, icon: MessageCircleQuestion },
  ];
  const setupDone = setup.every((s) => s.done);
  const max = Math.max(1, ...(data?.usage.daily.map((d) => d.questions) ?? [1]));
  const t = data?.totals;

  return (
    <div className="mx-auto max-w-6xl px-4 py-6 sm:px-8 sm:py-8">
      <PageHeader
        title={`Welcome to ${workspace.name}`}
        description="Knowledge, processing and AI activity for this workspace."
        actions={
          <Select aria-label="Time range" value={String(days)} onChange={(e) => setDays(Number(e.target.value))} className="w-40">
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </Select>
        }
      />

      {data && !setupDone && (
        <Card className="mb-6 animate-float-in overflow-hidden">
          <div className="border-b border-border bg-brand-soft/50 px-5 py-4">
            <h2 className="font-semibold">Get set up</h2>
            <p className="text-sm text-muted">Four steps from documents to cited answers.</p>
          </div>
          <ol className="grid gap-px bg-border sm:grid-cols-2 lg:grid-cols-4">
            {setup.map((s) => (
              <li key={s.label} className="bg-surface">
                <Link href={s.href} className="flex h-full items-center gap-3 p-4 text-sm transition hover:bg-surface-2">
                  {s.done ? <CheckCircle2 className="size-5 shrink-0 text-success" /> : <Circle className="size-5 shrink-0 text-muted" />}
                  <span className={clsx(s.done && "text-muted line-through")}>{s.label}</span>
                  {!s.done && <ArrowRight className="ml-auto size-4 text-brand" />}
                </Link>
              </li>
            ))}
          </ol>
        </Card>
      )}

      {!t ? (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {[0, 1, 2, 3].map((i) => (
            <Skeleton key={i} className="h-32" />
          ))}
        </div>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat icon={FileText} label="Documents" value={formatNumber(t.documents)} sub={`${t.ready} ready · ${t.processing} processing · ${t.failed} failed`} />
            <Stat icon={Library} label="Knowledge bases" value={formatNumber(t.knowledgeBases)} sub={`${formatNumber(t.chunks)} indexed passages`} />
            <Stat icon={HardDrive} label="Storage" value={formatBytes(t.storageBytes)} sub={`${formatNumber(Math.round(t.textChars / 1000))}k characters of text · 500 MB limit`} />
            <Stat
              icon={Coins}
              label={`Estimated AI cost (${days}d)`}
              value={formatUsd(data.usage.estimatedCostUsd)}
              sub="Estimate from list prices, not your provider bill"
            />
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-3">
            <Card className="p-5 lg:col-span-2">
              <div className="flex items-baseline justify-between">
                <h2 className="font-semibold">Questions asked</h2>
                <span className="text-sm text-muted">
                  {formatNumber(t.questions30d)} questions · {t.unanswered30d} not answerable from documents
                </span>
              </div>
              <div className="mt-5 flex h-40 items-end gap-[3px]" role="img" aria-label="Questions per day">
                {data.usage.daily.map((d) => (
                  <div key={d.day} className="group relative flex-1">
                    <div
                      className="w-full rounded-t-md bg-brand/80 transition-[height] duration-500 group-hover:bg-brand"
                      style={{ height: `${Math.max(d.questions ? 6 : 2, (d.questions / max) * 160)}px`, opacity: d.questions ? 1 : 0.25 }}
                    />
                    <span className="pointer-events-none absolute -top-7 left-1/2 hidden -translate-x-1/2 rounded-md bg-text px-1.5 py-0.5 text-[10px] whitespace-nowrap text-bg group-hover:block">
                      {d.day.slice(5)}: {d.questions}
                    </span>
                  </div>
                ))}
              </div>
              {t.unanswered30d > 0 && (
                <p className="mt-4 rounded-xl bg-warning/10 px-3 py-2 text-xs text-warning">
                  {t.unanswered30d} question(s) couldn&apos;t be answered from your documents. Adding that information improves future answers.
                </p>
              )}
            </Card>

            <Card className="p-5">
              <h2 className="font-semibold">Processing status</h2>
              <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-surface-2">
                {t.documents > 0 &&
                  (
                    [
                      [t.ready - t.partiallyIndexed, "bg-success"],
                      [t.partiallyIndexed, "bg-warning"],
                      [t.processing, "bg-brand"],
                      [t.failed, "bg-danger"],
                    ] as const
                  ).map(([n, c], i) => <div key={i} className={clsx(c, "transition-all duration-700")} style={{ width: `${(n / t.documents) * 100}%` }} />)}
              </div>
              <ul className="mt-4 space-y-2 text-sm">
                <li className="flex justify-between"><span className="flex items-center gap-2"><i className="size-2 rounded-full bg-success" /> Fully indexed</span>{t.ready - t.partiallyIndexed}</li>
                <li className="flex justify-between"><span className="flex items-center gap-2"><i className="size-2 rounded-full bg-warning" /> Keyword only</span>{t.partiallyIndexed}</li>
                <li className="flex justify-between"><span className="flex items-center gap-2"><i className="size-2 rounded-full bg-brand" /> Processing</span>{t.processing}</li>
                <li className="flex justify-between"><span className="flex items-center gap-2"><i className="size-2 rounded-full bg-danger" /> Failed</span>{t.failed}</li>
              </ul>
              <p className="mt-4 text-xs text-muted">
                {t.members} member{t.members === 1 ? "" : "s"} · {t.conversations} conversation{t.conversations === 1 ? "" : "s"}
              </p>
            </Card>
          </div>

          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card className="p-5">
              <h2 className="font-semibold">Usage by provider</h2>
              {data.usage.byProvider.length === 0 ? (
                <p className="mt-3 text-sm text-muted">No AI requests yet.</p>
              ) : (
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="text-left text-xs text-muted">
                      <tr>
                        <th className="py-2 font-medium">Provider</th>
                        <th className="py-2 text-right font-medium">Requests</th>
                        <th className="py-2 text-right font-medium">Failed</th>
                        <th className="py-2 text-right font-medium">Tokens in / out</th>
                        <th className="py-2 text-right font-medium">Est. cost</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.usage.byProvider.map((p) => (
                        <tr key={p.provider} className="border-t border-border">
                          <td className="py-2">{providerLabel(p.provider)}</td>
                          <td className="py-2 text-right">{formatNumber(p.requests)}</td>
                          <td className={clsx("py-2 text-right", p.failures > 0 && "text-danger")}>{p.failures}</td>
                          <td className="py-2 text-right text-muted">
                            {formatNumber(p.inputTokens)} / {formatNumber(p.outputTokens)}
                          </td>
                          <td className="py-2 text-right">{formatUsd(p.estimatedCostUsd)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className="mt-3 text-xs text-muted">
                    By kind: {data.usage.byKind.map((k) => `${k.kind} ${k.requests}`).join(" · ")}
                  </p>
                </div>
              )}
            </Card>
            <Card className="p-5">
              <h2 className="flex items-center gap-2 font-semibold">
                <AlertTriangle className="size-4 text-danger" /> Errors and failures
              </h2>
              {data.failures.length === 0 && data.recentErrors.length === 0 ? (
                <p className="mt-3 text-sm text-muted">No processing failures or provider errors. </p>
              ) : (
                <ul className="mt-3 space-y-2 text-sm">
                  {data.failures.map((f) => (
                    <li key={f.id} className="rounded-xl border border-danger/20 bg-danger/5 p-3">
                      <Link href={`${base}/documents/${f.id}`} className="font-medium hover:underline">
                        {f.title}
                      </Link>
                      <p className="text-xs text-muted">{f.error}</p>
                    </li>
                  ))}
                  {data.recentErrors.map((e, i) => (
                    <li key={i} className="flex items-center justify-between gap-2 text-xs">
                      <span>
                        {providerLabel(e.provider)} · {e.kind} · <code>{e.errorCode}</code>
                      </span>
                      <span className="text-muted">{timeAgo(e.createdAt)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          </div>

          <Card className="mt-4 p-5">
            <h2 className="font-semibold">Recent activity</h2>
            {data.activity.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Nothing yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-border text-sm">
                {data.activity.map((a, i) => (
                  <li key={i} className="flex items-center justify-between gap-3 py-2">
                    <span>
                      <b className="font-medium">{a.actor ?? "Someone"}</b> {ACTION_LABEL[a.action] ?? a.action}
                    </span>
                    <span className="shrink-0 text-xs text-muted">{timeAgo(a.createdAt)}</span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </>
      )}
    </div>
  );
}
