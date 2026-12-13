"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { Download, ShieldAlert } from "lucide-react";
import { api, errorMessage, fieldErrors } from "@/lib/client/api";
import type { AuthUser } from "@/lib/client/types";
import { useApp } from "../providers";
import { useToast } from "../ui/toast";
import { Button, Card as BaseCard, Field, Input, Modal, PageHeader } from "../ui/primitives";

const Card = ({ className, children }: { className?: string; children: React.ReactNode }) => <BaseCard className={`p-6 ${className ?? ""}`}>{children}</BaseCard>;

export function AccountSettings() {
  const { user, setUser, refreshSession } = useApp();
  const toast = useToast();
  const router = useRouter();
  const [name, setName] = useState(user?.displayName ?? "");
  const [pw, setPw] = useState({ currentPassword: "", newPassword: "" });
  const [pwErrors, setPwErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [confirm, setConfirm] = useState("");

  return (
    <div className="space-y-5">
      <PageHeader title="Account" description="Your profile, security and personal data across all workspaces." />
      <>
          <Card>
            <h2 className="font-semibold">Profile</h2>
            <form
              className="mt-4 space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy("profile");
                try {
                  const r = await api<{ user: AuthUser }>("/api/account", { method: "PATCH", json: { displayName: name } });
                  setUser(r.user);
                  toast("Profile updated.", "success");
                } catch (err) {
                  toast(errorMessage(err), "error");
                } finally {
                  setBusy(null);
                }
              }}
            >
              <Field label="Email" htmlFor="acct-email">
                <Input id="acct-email" value={user?.email ?? ""} disabled />
              </Field>
              <Field label="Name" htmlFor="acct-name">
                <Input id="acct-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} />
              </Field>
              <Button type="submit" loading={busy === "profile"} disabled={!name.trim()}>
                Save profile
              </Button>
            </form>
          </Card>
          <Card>
            <h2 className="font-semibold">Change password</h2>
            <p className="mt-1 text-sm text-muted">Changing your password signs out all your other sessions.</p>
            <form
              className="mt-4 space-y-4"
              onSubmit={async (e) => {
                e.preventDefault();
                setBusy("pw");
                setPwErrors({});
                try {
                  await api("/api/account/password", { method: "POST", json: pw });
                  setPw({ currentPassword: "", newPassword: "" });
                  toast("Password changed. Other sessions were signed out.", "success");
                } catch (err) {
                  setPwErrors(fieldErrors(err));
                  toast(errorMessage(err), "error");
                } finally {
                  setBusy(null);
                }
              }}
            >
              <Field label="Current password" htmlFor="cur-pw" error={pwErrors.currentPassword}>
                <Input id="cur-pw" type="password" autoComplete="current-password" value={pw.currentPassword} onChange={(e) => setPw({ ...pw, currentPassword: e.target.value })} />
              </Field>
              <Field label="New password" htmlFor="new-pw" error={pwErrors.newPassword} hint="At least 10 characters with a letter and a number.">
                <Input id="new-pw" type="password" autoComplete="new-password" value={pw.newPassword} onChange={(e) => setPw({ ...pw, newPassword: e.target.value })} />
              </Field>
              <Button type="submit" loading={busy === "pw"} disabled={!pw.currentPassword || !pw.newPassword}>
                Change password
              </Button>
            </form>
          </Card>
      </>
      <Card>
        <h2 className="font-semibold">Your data</h2>
        <p className="mt-1 text-sm text-muted">Download your profile, workspace memberships and your conversations as JSON. Workspace documents are exported from each workspace&apos;s settings.</p>
        <a href="/api/account/export" className="mt-4 inline-flex h-10 items-center gap-2 rounded-xl border border-border px-4 text-sm font-medium hover:bg-surface-2" data-testid="export-data">
          <Download className="size-4" /> Export my data
        </a>
      </Card>
      <Card className="border-danger/30">
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 size-5 text-danger" />
          <div className="flex-1">
            <h2 className="font-semibold text-danger">Delete account</h2>
            <p className="mt-1 text-sm text-muted">Permanently deletes your account and conversations. Workspaces where you are the only member are deleted too; in shared workspaces another member is made owner if needed. This cannot be undone.</p>
            <Button variant="danger" className="mt-4" onClick={() => setDeleteOpen(true)}>
              Delete my account
            </Button>
          </div>
        </div>
      </Card>
      <Modal open={deleteOpen} onClose={() => setDeleteOpen(false)} title="Delete your account?">
        <p className="text-sm text-muted">
          Type <strong className="font-mono text-text">DELETE</strong> to confirm. All data is removed immediately.
        </p>
        <Input className="mt-4" value={confirm} onChange={(e) => setConfirm(e.target.value)} aria-label="Type DELETE to confirm" />
        <div className="mt-6 flex justify-end gap-2">
          <Button variant="secondary" onClick={() => setDeleteOpen(false)}>
            Cancel
          </Button>
          <Button
            variant="danger"
            disabled={confirm !== "DELETE"}
            loading={busy === "delete"}
            onClick={async () => {
              setBusy("delete");
              try {
                await api("/api/account", { method: "DELETE", json: { confirm } });
                                await refreshSession();
                router.push("/");
              } catch (err) {
                toast(errorMessage(err), "error");
                setBusy(null);
              }
            }}
          >
            Permanently delete
          </Button>
        </div>
      </Modal>
    </div>
  );
}
