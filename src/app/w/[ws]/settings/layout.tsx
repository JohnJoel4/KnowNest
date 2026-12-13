"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { PageHeader } from "@/components/ui/primitives";
import { useWorkspace } from "@/components/workspace/context";

export default function SettingsLayout({ children }: { children: React.ReactNode }) {
  const { workspace, can } = useWorkspace();
  const pathname = usePathname();
  const base = `/w/${workspace.id}/settings`;
  const tabs = [
    { href: base, label: "General" },
    { href: `${base}/members`, label: "Members" },
    { href: `${base}/providers`, label: "AI providers" },
    ...(can("admin") ? [{ href: `${base}/audit`, label: "Audit log" }] : []),
  ];
  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader title="Settings" description={`Manage ${workspace.name}.`} />
      <nav className="mb-6 flex gap-1 overflow-x-auto border-b border-border" aria-label="Settings sections">
        {tabs.map((t) => (
          <Link
            key={t.href}
            href={t.href}
            className={clsx(
              "-mb-px border-b-2 px-3 py-2 text-sm whitespace-nowrap transition",
              pathname === t.href ? "border-brand font-medium text-brand" : "border-transparent text-muted hover:text-text",
            )}
          >
            {t.label}
          </Link>
        ))}
      </nav>
      <div className="animate-fade-in">{children}</div>
    </div>
  );
}
