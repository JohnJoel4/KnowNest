"use client";

import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { RequireAuth } from "@/components/require-auth";
import { AccountSettings } from "@/components/settings/account";
import { Logo } from "@/components/ui/primitives";

export default function AccountPage() {
  return (
    <RequireAuth>
      <div className="min-h-dvh">
        <header className="border-b border-border bg-surface/80 backdrop-blur">
          <div className="mx-auto flex max-w-3xl items-center justify-between px-4 py-3">
            <Link href="/app" aria-label="Your workspaces">
              <Logo />
            </Link>
            <Link href="/app" className="inline-flex items-center gap-1 text-sm text-muted hover:text-text">
              <ArrowLeft className="size-4" /> Workspaces
            </Link>
          </div>
        </header>
        <main className="mx-auto max-w-3xl px-4 py-8">
          <AccountSettings />
        </main>
      </div>
    </RequireAuth>
  );
}
