"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/client/api";
import type { AuthUser } from "@/lib/client/types";
import { ToastProvider } from "./ui/toast";

type Theme = "system" | "light" | "dark";

interface AppState {
  ready: boolean;
  user: AuthUser | null;
  theme: Theme;
  setTheme: (t: Theme) => void;
  refreshSession: () => Promise<AuthUser | null>;
  setUser: (u: AuthUser | null) => void;
}

const Ctx = createContext<AppState | null>(null);

function applyTheme(t: Theme) {
  const dark = t === "dark" || (t === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

export function Providers({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [theme, setThemeState] = useState<Theme>("system");

  const refreshSession = useCallback(async () => {
    const res = await api<{ user: AuthUser | null }>("/api/auth/me");
    setUser(res.user);
    if (res.user) {
      setThemeState(res.user.theme);
      localStorage.setItem("kn-theme", res.user.theme);
      applyTheme(res.user.theme);
    }
    return res.user;
  }, []);

  const setTheme = useCallback(
    (t: Theme) => {
      setThemeState(t);
      localStorage.setItem("kn-theme", t);
      applyTheme(t);
      if (user) api("/api/account", { method: "PATCH", json: { theme: t } }).catch(() => {});
    },
    [user],
  );

  useEffect(() => {
    const saved = (localStorage.getItem("kn-theme") as Theme | null) ?? "system";
    // Reading browser storage once on mount; the server render cannot know it.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setThemeState(saved);
    refreshSession()
      .catch(() => {})
      .finally(() => setReady(true));
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme((localStorage.getItem("kn-theme") as Theme | null) ?? "system");
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [refreshSession]);

  const value = useMemo<AppState>(() => ({ ready, user, theme, setTheme, refreshSession, setUser }), [ready, user, theme, setTheme, refreshSession]);

  return (
    <Ctx.Provider value={value}>
      <ToastProvider>{children}</ToastProvider>
    </Ctx.Provider>
  );
}

export function useApp(): AppState {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error("useApp must be used inside <Providers>");
  return ctx;
}
