"use client";

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";
import clsx from "clsx";
import { Check, ChevronDown, Search, Star, AlertTriangle } from "lucide-react";
import type { ProviderWithMeta } from "../workspace/context";
import type { ProviderId } from "@/lib/client/types";
import { providerLabel } from "@/lib/client/format";

export interface ModelChoice {
  provider: ProviderId;
  model: string;
}

export function ModelPicker({
  providers,
  value,
  onChange,
  onSetDefault,
  defaultChoice,
  manageHref,
}: {
  providers: ProviderWithMeta[];
  value: ModelChoice | null;
  onChange: (c: ModelChoice) => void;
  onSetDefault?: (c: ModelChoice) => void;
  defaultChoice: ModelChoice | null;
  manageHref: string;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !root.current?.contains(e.target as Node) && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", esc);
    setTimeout(() => root.current?.querySelector<HTMLInputElement>("input")?.focus(), 10);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", esc);
    };
  }, [open]);

  const sorted = useMemo(() => [...providers].sort((a, b) => Number(b.connected) - Number(a.connected)), [providers]);
  const current = providers.find((p) => p.provider === value?.provider);
  const currentLabel = current?.models.find((m) => m.id === value?.model)?.label ?? value?.model;

  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex max-w-[60vw] items-center gap-2 rounded-xl border border-border bg-surface px-3 py-1.5 text-sm font-medium transition hover:border-brand/50 sm:max-w-xs"
        data-testid="model-picker"
      >
        <span className="size-2 shrink-0 rounded-full bg-brand" />
        <span className="truncate">{value ? `${providerLabel(value.provider)} · ${currentLabel}` : "Choose a model"}</span>
        <ChevronDown className={clsx("size-4 shrink-0 text-muted transition", open && "rotate-180")} />
      </button>
      {open && (
        <div className="absolute left-0 z-40 mt-2 w-[min(92vw,360px)] animate-slide-up overflow-hidden rounded-2xl border border-border bg-surface shadow-2xl shadow-black/10">
          <div className="flex items-center gap-2 border-b border-border px-3 py-2">
            <Search className="size-4 text-muted" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search models"
              aria-label="Search models"
              className="h-8 w-full bg-transparent text-sm outline-none placeholder:text-muted"
            />
          </div>
          <div className="max-h-[60vh] overflow-y-auto p-1.5" role="listbox" aria-label="Models">
            {sorted.map((p) => {
              const models = p.models.filter((m) => !q || m.id.toLowerCase().includes(q.toLowerCase()) || m.label.toLowerCase().includes(q.toLowerCase()));
              if (q && !models.length) return null;
              return (
                <div key={p.provider} className="mb-1">
                  <div className="flex items-center justify-between px-2.5 pt-2 pb-1">
                    <span className="text-[11px] font-semibold tracking-wide text-muted uppercase">{p.name}</span>
                    {!p.connected ? (
                      <Link href={manageHref} className="text-[11px] font-medium text-brand hover:underline">
                        Connect
                      </Link>
                    ) : p.status === "invalid" ? (
                      <span className="flex items-center gap-1 text-[11px] text-danger">
                        <AlertTriangle className="size-3" /> Key invalid
                      </span>
                    ) : null}
                  </div>
                  {models.map((m) => {
                    const selected = value?.provider === p.provider && value.model === m.id;
                    const isDefault = defaultChoice?.provider === p.provider && defaultChoice.model === m.id;
                    return (
                      <div key={m.id} className="group flex items-center">
                        <button
                          type="button"
                          role="option"
                          aria-selected={selected}
                          disabled={!p.connected}
                          onClick={() => {
                            onChange({ provider: p.provider, model: m.id });
                            setOpen(false);
                          }}
                          className={clsx(
                            "flex flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-left text-sm transition",
                            p.connected ? "hover:bg-surface-2" : "cursor-not-allowed opacity-45",
                            selected && "bg-brand-soft text-brand",
                          )}
                        >
                          <span className="flex-1 truncate">{m.label}</span>
                          {isDefault && <span className="text-[10px] text-muted">default</span>}
                          {selected && <Check className="size-4" />}
                        </button>
                        {p.connected && !isDefault && onSetDefault && (
                          <button
                            type="button"
                            title="Set as workspace default"
                            aria-label={`Set ${m.label} as default`}
                            onClick={() => onSetDefault({ provider: p.provider, model: m.id })}
                            className="rounded-md p-1.5 text-muted opacity-0 group-hover:opacity-100 hover:text-brand focus:opacity-100"
                          >
                            <Star className="size-3.5" />
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              );
            })}
          </div>
          <div className="border-t border-border px-3 py-2 text-[11px] text-muted">
            Switching keeps the conversation as context. <Link href={manageHref} className="text-brand hover:underline">Manage providers</Link>
          </div>
        </div>
      )}
    </div>
  );
}
