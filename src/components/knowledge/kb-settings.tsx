"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, RefreshCw, Trash2 } from "lucide-react";
import { api, errorMessage } from "@/lib/client/api";
import type { KnowledgeBaseDto } from "@/lib/client/types";
import { providerLabel } from "@/lib/client/format";
import { Button, Field, Input, Modal, Select, Textarea } from "../ui/primitives";
import { useToast } from "../ui/toast";
import { useWorkspace } from "../workspace/context";

export function KbSettings({ kb, onClose, onChanged }: { kb: KnowledgeBaseDto; onClose: () => void; onChanged: (kb: KnowledgeBaseDto) => void }) {
  const { workspace, embeddingOptions, providers, can, refreshKnowledgeBases } = useWorkspace();
  const toast = useToast();
  const router = useRouter();
  const connected = new Set<string>(providers.filter((p) => p.connected).map((p) => p.provider));
  const [name, setName] = useState(kb.name);
  const [description, setDescription] = useState(kb.description);
  const [embedding, setEmbedding] = useState(kb.embeddingProvider ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const base = `/api/workspaces/${workspace.id}/kbs/${kb.id}`;
  const embeddingChanged = (kb.embeddingProvider ?? "") !== embedding;

  async function save(e: React.FormEvent) {
    e.preventDefault();
    if (embeddingChanged && kb.stats.documents > 0 && !confirm("Changing semantic search re-indexes every document in this knowledge base. Continue?")) return;
    setBusy("save");
    try {
      const r = await api<{ knowledgeBase: KnowledgeBaseDto; requeued: number }>(base, {
        method: "PATCH",
        json: { name, description, ...(embeddingChanged ? { embeddingProvider: embedding || null } : {}) },
      });
      onChanged(r.knowledgeBase);
      toast(r.requeued ? `Saved. Re-indexing ${r.requeued} documents.` : "Saved.", "success");
      onClose();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(null);
    }
  }

  async function rebuild() {
    if (!confirm("Rebuild the index? Every document is re-extracted, re-chunked and re-embedded. Search keeps working on the current index meanwhile for documents not yet requeued.")) return;
    setBusy("rebuild");
    try {
      const r = await api<{ queued: number }>(`${base}/rebuild`, { method: "POST" });
      toast(`Rebuilding ${r.queued} documents.`, "success");
      const k = await api<{ knowledgeBase: KnowledgeBaseDto }>(base);
      onChanged(k.knowledgeBase);
      onClose();
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(null);
    }
  }

  async function remove() {
    const typed = prompt(`This permanently deletes "${kb.name}", its ${kb.stats.documents} documents and their index. Type the knowledge base name to confirm.`);
    if (typed?.trim() !== kb.name) return;
    setBusy("delete");
    try {
      await api(base, { method: "DELETE" });
      await refreshKnowledgeBases();
      toast("Knowledge base deleted.", "success");
      router.replace(`/w/${workspace.id}/kb`);
    } catch (err) {
      toast(errorMessage(err), "error");
      setBusy(null);
    }
  }

  return (
    <Modal open onClose={onClose} title="Knowledge base settings">
      <form onSubmit={save} className="space-y-4">
        <Field label="Name" htmlFor="ks-name">
          <Input id="ks-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={80} />
        </Field>
        <Field label="Description" htmlFor="ks-desc">
          <Textarea id="ks-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={500} />
        </Field>
        <Field label="Semantic search" htmlFor="ks-embed" hint="Embeddings from different providers can't be mixed, so changing this re-indexes the knowledge base.">
          <Select id="ks-embed" value={embedding} onChange={(e) => setEmbedding(e.target.value)}>
            <option value="">Keyword search only</option>
            {embeddingOptions.map((o) => (
              <option key={o.provider} value={o.provider} disabled={o.provider !== "mock" && !connected.has(o.provider) && o.provider !== kb.embeddingProvider}>
                {providerLabel(o.provider)} · {o.label}
              </option>
            ))}
          </Select>
        </Field>
        {embeddingChanged && kb.stats.documents > 0 && (
          <p className="flex items-start gap-2 rounded-xl bg-warning/10 p-3 text-sm text-warning">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" /> All {kb.stats.documents} documents will be re-indexed after you save.
          </p>
        )}
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy === "save"}>
            Save
          </Button>
        </div>
      </form>
      <div className="mt-6 space-y-3 border-t border-border pt-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <p className="text-sm font-medium">Rebuild index</p>
            <p className="text-xs text-muted">Re-process every document, for example after a pipeline upgrade.</p>
          </div>
          <Button variant="secondary" size="sm" onClick={rebuild} loading={busy === "rebuild"}>
            <RefreshCw className="size-4" /> Rebuild
          </Button>
        </div>
        {can("admin") && (
          <div className="flex items-center justify-between gap-4">
            <div>
              <p className="text-sm font-medium text-danger">Delete knowledge base</p>
              <p className="text-xs text-muted">Removes all documents, passages and embeddings. Conversations are kept.</p>
            </div>
            <Button variant="danger" size="sm" onClick={remove} loading={busy === "delete"}>
              <Trash2 className="size-4" /> Delete
            </Button>
          </div>
        )}
      </div>
    </Modal>
  );
}
