"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useApp } from "./providers";
import { Spinner } from "./ui/primitives";

/** Renders children only for signed-in users; otherwise redirects to sign in and comes back afterwards. */
export function RequireAuth({ children }: { children: React.ReactNode }) {
  const { ready, user } = useApp();
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (ready && !user) router.replace(`/login?next=${encodeURIComponent(pathname)}`);
  }, [ready, user, router, pathname]);
  if (!ready || !user) {
    return (
      <div className="grid min-h-dvh place-items-center">
        <Spinner className="size-6" />
      </div>
    );
  }
  return <>{children}</>;
}
