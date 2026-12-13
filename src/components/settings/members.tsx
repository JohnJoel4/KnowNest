"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { LogOut, UserPlus, UserRoundX } from "lucide-react";
import { api, errorMessage } from "@/lib/client/api";
import type { MemberDto, Role } from "@/lib/client/types";
import { roleLabel, timeAgo } from "@/lib/client/format";
import { useApp } from "../providers";
import { Button, Card, Field, Input, Select, Skeleton } from "../ui/primitives";
import { useToast } from "../ui/toast";
import { useWorkspace } from "../workspace/context";

const ROLE_HELP: Record<Role, string> = {
  owner: "Full control, including deleting the workspace.",
  admin: "Manage members, API keys, settings and the audit log.",
  editor: "Create knowledge bases and manage documents.",
  viewer: "Browse documents and chat.",
};

export function MembersSettings() {
  const { workspace, can } = useWorkspace();
  const { user } = useApp();
  const toast = useToast();
  const router = useRouter();
  const base = `/api/workspaces/${workspace.id}/members`;
  const [members, setMembers] = useState<MemberDto[] | null>(null);
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<Role>("editor");
  const [busy, setBusy] = useState(false);
  const admin = can("admin");

  const load = useCallback(async () => {
    const r = await api<{ members: MemberDto[] }>(base);
    setMembers(r.members);
  }, [base]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- async load; state is set after the request resolves
    load().catch((e) => toast(errorMessage(e), "error"));
  }, [load, toast]);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      const r = await api<{ members: MemberDto[] }>(base, { method: "POST", json: { email, role } });
      setMembers(r.members);
      setEmail("");
      toast("Member added.", "success");
    } catch (err) {
      toast(errorMessage(err), "error");
    } finally {
      setBusy(false);
    }
  }

  async function changeRole(m: MemberDto, next: Role) {
    try {
      const r = await api<{ members: MemberDto[] }>(`${base}/${m.userId}`, { method: "PATCH", json: { role: next } });
      setMembers(r.members);
      toast(`${m.displayName} is now ${roleLabel(next).toLowerCase()}.`, "success");
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  async function remove(m: MemberDto) {
    const self = m.userId === user?.id;
    if (!confirm(self ? `Leave ${workspace.name}? You'll lose access immediately.` : `Remove ${m.displayName} from ${workspace.name}?`)) return;
    try {
      await api(`${base}/${m.userId}`, { method: "DELETE" });
      if (self) router.replace("/app");
      else {
        await load();
        toast("Member removed.", "success");
      }
    } catch (err) {
      toast(errorMessage(err), "error");
    }
  }

  return (
    <div className="space-y-6">
      {admin && (
        <Card className="p-6">
          <h2 className="flex items-center gap-2 font-semibold">
            <UserPlus className="size-4 text-brand" /> Add a member
          </h2>
          <p className="mt-1 text-sm text-muted">They need a KnowNest account first. Ask them to sign up with this email address.</p>
          <form onSubmit={add} className="mt-4 grid gap-3 sm:grid-cols-[1fr_160px_auto] sm:items-end">
            <Field label="Email" htmlFor="mem-email">
              <Input id="mem-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required placeholder="colleague@business.com" />
            </Field>
            <Field label="Role" htmlFor="mem-role">
              <Select id="mem-role" value={role} onChange={(e) => setRole(e.target.value as Role)}>
                {(can("owner") ? (["owner", "admin", "editor", "viewer"] as Role[]) : (["admin", "editor", "viewer"] as Role[])).map((r) => (
                  <option key={r} value={r}>
                    {roleLabel(r)}
                  </option>
                ))}
              </Select>
            </Field>
            <Button type="submit" loading={busy}>
              Add
            </Button>
          </form>
          <p className="mt-2 text-xs text-muted">{ROLE_HELP[role]}</p>
        </Card>
      )}

      <Card className="overflow-hidden">
        {members === null ? (
          <div className="space-y-2 p-4">
            <Skeleton className="h-12 w-full" />
            <Skeleton className="h-12 w-full" />
          </div>
        ) : (
          <ul className="divide-y divide-border">
            {members.map((m) => {
              const self = m.userId === user?.id;
              const canEdit = admin && !self && (m.role !== "owner" || can("owner"));
              return (
                <li key={m.userId} className="flex flex-wrap items-center gap-3 px-5 py-3.5">
                  <span className="grid size-9 shrink-0 place-items-center rounded-full bg-brand-soft text-sm font-semibold text-brand">{m.displayName.slice(0, 1).toUpperCase()}</span>
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">
                      {m.displayName} {self && <span className="text-muted">(you)</span>}
                    </p>
                    <p className="truncate text-xs text-muted">
                      {m.email} · joined {timeAgo(m.joinedAt)}
                    </p>
                  </div>
                  {canEdit ? (
                    <Select value={m.role} onChange={(e) => changeRole(m, e.target.value as Role)} className="w-32 [&_select]:h-9" aria-label={`Role for ${m.displayName}`}>
                      {(can("owner") ? ["owner", "admin", "editor", "viewer"] : ["admin", "editor", "viewer"]).map((r) => (
                        <option key={r} value={r}>
                          {roleLabel(r)}
                        </option>
                      ))}
                    </Select>
                  ) : (
                    <span className="rounded-full bg-surface-2 px-2.5 py-1 text-xs font-medium">{roleLabel(m.role)}</span>
                  )}
                  {(canEdit || self) && (
                    <Button variant="ghost" size="sm" onClick={() => remove(m)} aria-label={self ? "Leave workspace" : `Remove ${m.displayName}`}>
                      {self ? <LogOut className="size-4" /> : <UserRoundX className="size-4" />}
                    </Button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
