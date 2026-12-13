import { afterAll, beforeEach } from "vitest";
import postgres from "postgres";
import { getSql } from "@/lib/server/db";

const owner = postgres(process.env.TEST_OWNER_DATABASE_URL ?? "postgres://postgres:postgres@localhost:5432/knownest_test", { max: 1, onnotice: () => {} });

export const ORIGIN = "http://localhost:3000";

/** A tiny cookie-jar client that calls Next route handlers directly. */
export class Client {
  cookie = "";
  constructor(public ip = `10.0.${Math.floor(Math.random() * 250)}.${Math.floor(Math.random() * 250)}`) {}

  request(path: string, init: { method?: string; json?: unknown; headers?: Record<string, string>; signal?: AbortSignal } = {}) {
    const headers: Record<string, string> = {
      host: "localhost:3000",
      origin: ORIGIN,
      "x-forwarded-for": this.ip,
      ...(this.cookie ? { cookie: this.cookie } : {}),
      ...(init.json !== undefined ? { "content-type": "application/json" } : {}),
      ...init.headers,
    };
    return new Request(`${ORIGIN}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: init.json !== undefined ? JSON.stringify(init.json) : undefined,
      signal: init.signal,
    });
  }

  absorb(res: Response) {
    const set = res.headers.get("set-cookie");
    if (set) {
      const pair = set.split(";")[0];
      this.cookie = pair.endsWith("=") ? "" : pair;
    }
    return res;
  }
}

export async function readEvents(res: Response) {
  const text = await res.text();
  return text
    .split("\n")
    .filter(Boolean)
    .map((l) => JSON.parse(l));
}

export function setupCleanDatabase() {
  beforeEach(async () => {
    await owner`truncate kn.users, kn.workspaces, kn.rate_limits, kn.security_events cascade`;
  });
  afterAll(async () => {
    await owner.end();
    await getSql().end();
    (globalThis as { __knSql?: unknown }).__knSql = undefined;
  });
}

/** Owner connection for assertions that need to look at raw rows. */
export const ownerSql = owner;

import * as registerRoute from "@/app/api/auth/register/route";
import * as workspacesRoute from "@/app/api/workspaces/route";
import * as providerRoute from "@/app/api/workspaces/[ws]/providers/[provider]/route";
import * as kbsRoute from "@/app/api/workspaces/[ws]/kbs/route";

export const noParams = { params: Promise.resolve({}) };
export const params = <T extends Record<string, string>>(p: T) => ({ params: Promise.resolve(p) });

export async function signUp(email: string, name = "Tester") {
  const c = new Client();
  const res = c.absorb(await registerRoute.POST(c.request("/api/auth/register", { method: "POST", json: { email, password: "Password123", displayName: name } }), noParams));
  const body = await res.json();
  return { client: c, userId: body.user.id as string };
}

/** Creates a workspace with the offline mock provider connected and one knowledge base. */
export async function setupWorkspace(c: Client, opts: { embedding?: string | null; category?: string } = {}) {
  const ws = (await (await workspacesRoute.POST(c.request("/api/workspaces", { method: "POST", json: { name: "Bella Pizza", description: "Pizzeria", category: opts.category ?? "restaurant" } }), noParams)).json()).workspace.id as string;
  await providerRoute.PUT(c.request(`/api/workspaces/${ws}/providers/mock`, { method: "PUT", json: { apiKey: "mock-1234567890" } }), params({ ws, provider: "mock" }));
  const kb = (await (await kbsRoute.POST(c.request(`/api/workspaces/${ws}/kbs`, { method: "POST", json: { name: "Handbook", embeddingProvider: opts.embedding === undefined ? "mock" : opts.embedding } }), params({ ws }))).json()).knowledgeBase.id as string;
  return { ws, kb };
}

/** Multipart upload request for one file. */
export function uploadRequest(c: Client, path: string, fields: Record<string, string>, name: string, bytes: Uint8Array | string) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append("file", new Blob([typeof bytes === "string" ? new TextEncoder().encode(bytes) : new Uint8Array(bytes)]), name);
  return new Request(`${ORIGIN}${path}`, {
    method: "POST",
    headers: { host: "localhost:3000", origin: ORIGIN, "x-forwarded-for": c.ip, cookie: c.cookie },
    body: form,
  });
}
