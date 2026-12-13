"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, errorMessage, fieldErrors } from "@/lib/client/api";
import type { KnowledgeBaseDto } from "@/lib/client/types";
import { providerLabel } from "@/lib/client/format";
import { Button, Field, Input, Modal, Select, Textarea } from "../ui/primitives";
import { useToast } from "../ui/toast";
import { useWorkspace } from "../workspace/context";

export function CreateKnowledgeBase({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { workspace, embeddingOptions, providers, refreshKnowledgeBases } = useWorkspace();
  const router = useRouter();
  const toast = useToast();
  const connected = new Set(providers.filter((p) => p.connected).map((p) => p.provider));
  const firstConnected = embeddingOptions.find((o) => connected.has(o.provider as never) || o.provider === "mock");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [embedding, setEmbedding] = useState<string>(firstConnected?.provider ?? "");
  const [busy, setBusy] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      const r = await api<{ knowledgeBase: KnowledgeBaseDto }>(`/api/workspaces/${workspace.id}/kbs`, {
        method: "POST",
        json: { name, description, embeddingProvider: embedding || null },
      });
      await refreshKnowledgeBases();
      toast("Knowledge base created.", "success");
      onClose();
      router.push(`/w/${workspace.id}/kb/${r.knowledgeBase.id}`);
    } catch (err) {
      setErrors(fieldErrors(err));
      if (!Object.keys(fieldErrors(err)).length) toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="New knowledge base">
      <form onSubmit={submit} className="space-y-4">
        <Field label="Name" htmlFor="kb-name" error={errors.name}>
          <Input id="kb-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Menu and policies" required maxLength={80} autoFocus />
        </Field>
        <Field label="Description" htmlFor="kb-desc" hint="Optional. Helps your team know what belongs here.">
          <Textarea id="kb-desc" value={description} onChange={(e) => setDescription(e.target.value)} rows={2} maxLength={500} />
        </Field>
        <Field
          label="Semantic search"
          htmlFor="kb-embed"
          hint={
            embedding
              ? "Passages are embedded with this provider's key for meaning-based search, combined with keyword search."
              : "Keyword search only. You can turn on semantic search later; existing documents are re-indexed automatically."
          }
        >
          <Select id="kb-embed" value={embedding} onChange={(e) => setEmbedding(e.target.value)}>
            <option value="">Keyword search only</option>
            {embeddingOptions.map((o) => (
              <option key={o.provider} value={o.provider} disabled={o.provider !== "mock" && !connected.has(o.provider as never)}>
                {providerLabel(o.provider)} · {o.label}
                {o.provider !== "mock" && !connected.has(o.provider as never) ? " (connect a key first)" : ""}
              </option>
            ))}
          </Select>
        </Field>
        <div className="flex justify-end gap-2 pt-2">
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
