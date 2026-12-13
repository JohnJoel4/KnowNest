"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api, errorMessage, fieldErrors } from "@/lib/client/api";
import type { Category, WorkspaceDto } from "@/lib/client/types";
import { Button, Field, Input, Modal, Select, Textarea } from "../ui/primitives";

export function CreateWorkspaceModal({ open, onClose, categories }: { open: boolean; onClose: () => void; categories: Category[] }) {
  const router = useRouter();
  const [values, setValues] = useState({ name: "", description: "", category: "restaurant" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    try {
      const { workspace } = await api<{ workspace: WorkspaceDto }>("/api/workspaces", { method: "POST", json: values });
      router.push(`/w/${workspace.id}/kb?welcome=1`);
    } catch (err) {
      setErrors(fieldErrors(err));
      setFormError(errorMessage(err));
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="Create a workspace">
      <p className="-mt-2 mb-5 text-sm text-muted">A workspace holds one business&apos;s knowledge, team and AI keys. Everything inside it is isolated from other workspaces.</p>
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Business name" htmlFor="ws-name" error={errors.name}>
          <Input id="ws-name" value={values.name} onChange={(e) => setValues({ ...values, name: e.target.value })} placeholder="e.g. Medina Grill" maxLength={80} required />
        </Field>
        <Field label="Category" htmlFor="ws-category" error={errors.category}>
          <Select id="ws-category" value={values.category} onChange={(e) => setValues({ ...values, category: e.target.value })}>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>
        {values.category === "healthcare" && (
          <p className="rounded-xl bg-warning/12 px-3 py-2 text-xs text-warning">
            Use KnowNest for public clinic information only (services, FAQs, procedures). It is not certified for protected health information and does not claim HIPAA compliance.
          </p>
        )}
        <Field label="Description" htmlFor="ws-desc" hint="Optional. Helps the assistant introduce your business." error={errors.description}>
          <Textarea id="ws-desc" rows={3} value={values.description} onChange={(e) => setValues({ ...values, description: e.target.value })} maxLength={500} placeholder="Family-owned Mediterranean restaurant in Austin, TX." />
        </Field>
        {formError && !Object.keys(errors).length && <p className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">{formError}</p>}
        <div className="flex justify-end gap-2 pt-1">
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" loading={busy}>
            Create workspace
          </Button>
        </div>
      </form>
    </Modal>
  );
}
