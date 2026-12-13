"use client";

import clsx from "clsx";
import { AlertTriangle, CheckCircle2, Clock, FileCode2, FileSpreadsheet, FileText, FileType2, NotebookPen } from "lucide-react";
import type { DocumentDto } from "@/lib/client/types";
import { STAGE_LABEL } from "@/lib/client/format";
import { Progress } from "../ui/primitives";

export function DocIcon({ type, className }: { type: string; className?: string }) {
  const Icon = type === "manual" ? NotebookPen : type === "xlsx" || type === "csv" ? FileSpreadsheet : type === "html" || type === "json" ? FileCode2 : type === "pdf" ? FileType2 : FileText;
  return (
    <span
      className={clsx(
        "grid size-9 shrink-0 place-items-center rounded-xl",
        type === "pdf" ? "bg-red-500/10 text-red-500" : type === "xlsx" || type === "csv" ? "bg-emerald-500/10 text-emerald-600" : type === "docx" ? "bg-blue-500/10 text-blue-500" : type === "manual" ? "bg-amber-500/10 text-amber-600" : "bg-brand-soft text-brand",
        className,
      )}
    >
      <Icon className="size-[18px]" />
    </span>
  );
}

export function StatusCell({ doc }: { doc: DocumentDto }) {
  if (doc.status === "ready") {
    const partial = !doc.embedded && doc.warnings.some((w) => /^Semantic (search is off|indexing failed)/.test(w));
    return (
      <span className={clsx("inline-flex items-center gap-1.5 text-sm", partial ? "text-warning" : "text-success")}>
        {partial ? <AlertTriangle className="size-4" /> : <CheckCircle2 className="size-4" />}
        {partial ? "Keyword only" : "Ready"}
      </span>
    );
  }
  if (doc.status === "failed")
    return (
      <span className="inline-flex items-center gap-1.5 text-sm text-danger" title={doc.error ?? undefined}>
        <AlertTriangle className="size-4" /> Failed
      </span>
    );
  return (
    <div className="w-36">
      <div className="mb-1 flex items-center gap-1.5 text-xs text-muted">
        <Clock className="size-3.5 animate-pulse" />
        {STAGE_LABEL[doc.stage] ?? "Processing"}
      </div>
      <Progress value={doc.status === "queued" ? 2 : doc.progress} label={`Indexing ${doc.title}`} />
    </div>
  );
}
