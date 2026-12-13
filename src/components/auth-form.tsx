"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { api, errorMessage, fieldErrors } from "@/lib/client/api";
import { useApp } from "./providers";
import { Button, Field, Input, Logo } from "./ui/primitives";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const { refreshSession } = useApp();
  const [values, setValues] = useState({ email: "", password: "", displayName: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const isRegister = mode === "register";

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setErrors({});
    setFormError(null);
    try {
      await api(isRegister ? "/api/auth/register" : "/api/auth/login", {
        method: "POST",
        json: isRegister ? values : { email: values.email, password: values.password },
      });
      await refreshSession();
      // Only same-site app paths are allowed as a return target.
      const next = new URLSearchParams(window.location.search).get("next") ?? "";
      router.push(/^\/w\/[0-9a-f-]{36}(\/[\w\-/]*)?$/i.test(next) || next === "/account" ? next : "/app");
    } catch (err) {
      setErrors(fieldErrors(err));
      setFormError(errorMessage(err));
      setBusy(false);
    }
  }

  const set = (k: keyof typeof values) => (e: React.ChangeEvent<HTMLInputElement>) => setValues((v) => ({ ...v, [k]: e.target.value }));

  return (
    <div className="flex min-h-dvh items-center justify-center bg-[radial-gradient(50%_50%_at_50%_0%,color-mix(in_srgb,var(--brand)_14%,transparent),transparent)] px-4 py-10">
      <div className="w-full max-w-sm animate-slide-up">
        <Link href="/" className="mb-8 flex justify-center">
          <Logo className="text-lg" />
        </Link>
        <div className="rounded-2xl border border-border bg-surface p-7 shadow-xl shadow-brand/5">
          <h1 className="text-xl font-semibold">{isRegister ? "Create your account" : "Welcome back"}</h1>
          <p className="mt-1 text-sm text-muted">
            {isRegister
              ? "Create a workspace, upload your documents and start asking questions in minutes."
              : "Sign in to your workspaces and knowledge bases."}
          </p>
          <form className="mt-6 space-y-4" onSubmit={submit} noValidate>
            {isRegister && (
              <Field label="Name" htmlFor="displayName" error={errors.displayName}>
                <Input id="displayName" autoComplete="name" value={values.displayName} onChange={set("displayName")} invalid={!!errors.displayName} required />
              </Field>
            )}
            <Field label="Email" htmlFor="email" error={errors.email}>
              <Input id="email" type="email" autoComplete="email" value={values.email} onChange={set("email")} invalid={!!errors.email} required />
            </Field>
            <Field label="Password" htmlFor="password" error={errors.password} hint={isRegister ? "At least 10 characters with a letter and a number." : undefined}>
              <Input
                id="password"
                type="password"
                autoComplete={isRegister ? "new-password" : "current-password"}
                value={values.password}
                onChange={set("password")}
                invalid={!!errors.password}
                required
              />
            </Field>
            {formError && !Object.keys(errors).length && (
              <p role="alert" className="rounded-lg bg-danger/10 px-3 py-2 text-sm text-danger">
                {formError}
              </p>
            )}
            <Button type="submit" className="w-full" loading={busy}>
              {isRegister ? "Create account" : "Sign in"}
            </Button>
          </form>
        </div>
        <p className="mt-6 text-center text-sm text-muted">
          {isRegister ? "Already have an account? " : "New to KnowNest? "}
          <Link href={isRegister ? "/login" : "/register"} className="font-medium text-brand hover:underline">
            {isRegister ? "Sign in" : "Create an account"}
          </Link>
        </p>
      </div>
    </div>
  );
}
