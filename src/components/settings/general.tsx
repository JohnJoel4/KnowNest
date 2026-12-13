"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Download, ShieldAlert, Trash2 } from "lucide-react";
import { api, errorMessage, fieldErrors } from "@/lib/client/api";
import { Button, Card, Field, Input, Modal, Select, Textarea } from "../ui/primitives";
import { useToast } from "../ui/toast";
import { useWorkspace } from "../workspace/context";

export function GeneralSettings() {
  const { workspace, categories, can, refreshWorkspace } = useWorkspace();
  const toast = useToast();
  const router = useRouter();
  const admin = can("admin");
  const [name, setName] = useState(workspace.name);
  const [description, setDescription] = useState(workspace.description);
  const [category, setCategory] = useState(workspace.category);
  const [instructions, setInstructions] = useState(workspace.instructions);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmName, setConfirmName] = useState("");

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    try {
      await api(`/api/workspaces/${workspace.id}`, { method: "PATCH", json: { name, description, category, instructions } });
      await refreshWorkspace();
      toast("Workspace updated.", "success");
    } catch (err) {
      setErrors(fieldErrors(err));
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card className="p-6">
        <form onSubmit={save} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Business name" htmlFor="g-name" error={errors.name}>
              <Input id="g-name" value={name} onChange={(e) => setName(e.target.value)} disabled={!admin} required maxLength={80} />
            </Field>
            <Field label="Category" htmlFor="g-cat">
              <Select id="g-cat" value={category} onChange={(e) => setCategory(e.target.value)} disabled={!admin}>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="Description" htmlFor="g-desc" hint="Shared with the AI as background about your business.">
            <Textarea id="g-desc" value={description} onChange={(e) => setDescription(e.target.value)} disabled={!admin} rows={2} maxLength={500} />
          </Field>
          <Field
            label="Answer instructions"
            htmlFor="g-instr"
            hint="Optional tone and formatting guidance, e.g. “Answer in a friendly tone and always mention our phone number for bookings.” It cannot override the rule to answer only from your documents."
          >
            <Textarea id="g-instr" value={instructions} onChange={(e) => setInstructions(e.target.value)} disabled={!admin} rows={4} maxLength={4000} />
          </Field>
          {category === "healthcare" && (
            <p className="flex items-start gap-2 rounded-xl bg-warning/10 p-3 text-sm text-warning">
              <ShieldAlert className="mt-0.5 size-4 shrink-0" />
              KnowNest is not certified for protected health information (no HIPAA compliance or BAA). Use it for public material such as services, hours and policies, never patient records.
            </p>
          )}
          {admin && (
            <div className="flex justify-end">
              <Button type="submit" loading={busy}>
                Save changes
              </Button>
            </div>
          )}
        </form>
      </Card>

      {admin && (
        <Card className="p-6">
          <h2 className="font-semibold">Your data</h2>
          <p className="mt-1 text-sm text-muted">
            Download the workspace as JSON: profile, members, knowledge bases, documents with their extracted text, and conversations. API keys and original files are not included.
          </p>
          <a href={`/api/workspaces/${workspace.id}/export`} className="mt-4 inline-block">
            <Button variant="secondary" type="button">
              <Download className="size-4" /> Export workspace
            </Button>
          </a>
        </Card>
      )}

      {can("owner") && (
        <Card className="border-danger/30 p-6">
          <h2 className="font-semibold text-danger">Delete workspace</h2>
          <p className="mt-1 text-sm text-muted">Permanently deletes every knowledge base, document, conversation, API key and usage record in this workspace. This can&apos;t be undone.</p>
          <Button variant="danger" className="mt-4" onClick={() => setDeleting(true)}>
            <Trash2 className="size-4" /> Delete workspace
          </Button>
        </Card>
      )}

      <Modal open={deleting} onClose={() => setDeleting(false)} title="Delete this workspace?">
        <p className="text-sm text-muted">
          Type <b className="text-text">{workspace.name}</b> to confirm. Consider exporting it first.
        </p>
        <Input className="mt-4" value={confirmName} onChange={(e) => setConfirmName(e.target.value)} aria-label="Workspace name" autoFocus />
        <div className="mt-5 flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeleting(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={confirmName.trim() !== workspace.name}
            loading={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await api(`/api/workspaces/${workspace.id}`, { method: "DELETE" });
                toast("Workspace deleted.", "success");
                router.replace("/app");
              } catch (err) {
                toast(errorMessage(err), "error");
                setBusy(false);
              }
            }}
          >
            Delete permanently
          </Button>
        </div>
      </Modal>
    </div>
  );
}
