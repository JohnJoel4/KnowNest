import { describe, expect, it } from "vitest";
import { Client, noParams, ownerSql, params, readEvents, setupCleanDatabase, setupWorkspace, signUp, uploadRequest } from "./helpers";
import * as login from "@/app/api/auth/login/route";
import * as me from "@/app/api/auth/me/route";
import * as workspaces from "@/app/api/workspaces/route";
import * as wsRoute from "@/app/api/workspaces/[ws]/route";
import * as members from "@/app/api/workspaces/[ws]/members/route";
import * as member from "@/app/api/workspaces/[ws]/members/[userId]/route";
import * as kbs from "@/app/api/workspaces/[ws]/kbs/route";
import * as documents from "@/app/api/workspaces/[ws]/documents/route";
import * as docRoute from "@/app/api/workspaces/[ws]/documents/[doc]/route";
import * as providers from "@/app/api/workspaces/[ws]/providers/route";
import * as provider from "@/app/api/workspaces/[ws]/providers/[provider]/route";
import * as chat from "@/app/api/workspaces/[ws]/chat/route";
import * as conversations from "@/app/api/workspaces/[ws]/conversations/route";
import * as conversation from "@/app/api/workspaces/[ws]/conversations/[id]/route";
import * as audit from "@/app/api/workspaces/[ws]/audit/route";
import * as exportRoute from "@/app/api/workspaces/[ws]/export/route";
import * as account from "@/app/api/account/route";
import { processQueued } from "@/lib/server/ingest/pipeline";

setupCleanDatabase();

async function addMember(c: Client, ws: string, email: string, role: string) {
  return members.POST(c.request(`/api/workspaces/${ws}/members`, { method: "POST", json: { email, role } }), params({ ws }));
}

async function seeded() {
  const owner = await signUp("owner@example.com", "Owner");
  const { ws, kb } = await setupWorkspace(owner.client);
  const res = await documents.POST(uploadRequest(owner.client, `/api/workspaces/${ws}/documents`, { kbId: kb }, "secret.md", "# Salary bands\nManagers earn 90k."), params({ ws }));
  const doc = (await res.json()).document.id as string;
  await processQueued(ws);
  return { owner, ws, kb, doc };
}

describe("authentication", () => {
  it("requires a session and sets an HttpOnly cookie on login", async () => {
    expect((await me.GET(new Client().request("/api/auth/me"), noParams)).status).toBe(200);
    const anon = new Client();
    expect((await workspaces.GET(anon.request("/api/workspaces"), noParams)).status).toBe(401);
    await signUp("ana@example.com");
    const c = new Client();
    const res = c.absorb(await login.POST(c.request("/api/auth/login", { method: "POST", json: { email: "ana@example.com", password: "Password123" } }), noParams));
    expect(res.status).toBe(200);
    expect(res.headers.get("set-cookie")).toMatch(/HttpOnly/);
    expect((await workspaces.GET(c.request("/api/workspaces"), noParams)).status).toBe(200);
  });

  it("locks an account after repeated failed logins with a generic error", async () => {
    await signUp("ana@example.com");
    const c = new Client();
    const attempt = (password: string) => login.POST(c.request("/api/auth/login", { method: "POST", json: { email: "ana@example.com", password } }), noParams);
    const first = await attempt("wrong-pass-1");
    expect(first.status).toBe(401);
    for (let i = 0; i < 4; i++) await attempt("wrong-pass-1");
    expect((await attempt("Password123")).status).toBe(423);
  });

  it("blocks cross-site requests", async () => {
    const { client } = await signUp("ana@example.com");
    const req = client.request("/api/workspaces", { method: "POST", json: { name: "X", category: "other" }, headers: { origin: "https://evil.example" } });
    expect((await workspaces.POST(req, noParams)).status).toBe(403);
  });
});

describe("workspace isolation", () => {
  it("hides every resource of a workspace from non-members", async () => {
    const { ws, kb, doc } = await seeded();
    const { client: outsider } = await signUp("outsider@example.com");
    const p = params({ ws });
    expect((await wsRoute.GET(outsider.request(`/api/workspaces/${ws}`), p)).status).toBe(404);
    expect((await kbs.GET(outsider.request(`/api/workspaces/${ws}/kbs`), p)).status).toBe(404);
    expect((await documents.GET(outsider.request(`/api/workspaces/${ws}/documents`), p)).status).toBe(404);
    expect((await docRoute.GET(outsider.request(`/api/workspaces/${ws}/documents/${doc}`), params({ ws, doc }))).status).toBe(404);
    expect((await providers.GET(outsider.request(`/api/workspaces/${ws}/providers`), p)).status).toBe(404);
    const upload = await documents.POST(uploadRequest(outsider, `/api/workspaces/${ws}/documents`, { kbId: kb }, "x.md", "hi"), p);
    expect(upload.status).toBe(404);
    const ask = await chat.POST(outsider.request(`/api/workspaces/${ws}/chat`, { method: "POST", json: { kbId: kb, provider: "mock", model: "mock-fast", content: "salary?" } }), p);
    expect(ask.status).toBe(404);
  });

  it("never retrieves another workspace's documents, even with a forged knowledge base or document id", async () => {
    const { kb, doc } = await seeded();
    const { client: other } = await signUp("other@example.com");
    const mine = await setupWorkspace(other);
    const p = params({ ws: mine.ws });
    const forgedKb = await chat.POST(other.request(`/api/workspaces/${mine.ws}/chat`, { method: "POST", json: { kbId: kb, provider: "mock", model: "mock-fast", content: "salary bands" } }), p);
    expect(forgedKb.status).toBe(404);
    const res = await chat.POST(
      other.request(`/api/workspaces/${mine.ws}/chat`, { method: "POST", json: { kbId: mine.kb, scope: { documentIds: [doc] }, provider: "mock", model: "mock-fast", content: "What do managers earn?" } }),
      p,
    );
    const events = await readEvents(res);
    expect(events.find((e) => e.type === "done").message.answered).toBe(false);
    expect(JSON.stringify(events)).not.toContain("90k");
  });

  it("keeps conversations private to their author inside a shared workspace", async () => {
    const { owner, ws, kb } = await seeded();
    await signUp("ed@example.com");
    await addMember(owner.client, ws, "ed@example.com", "editor");
    const events = await readEvents(await chat.POST(owner.client.request(`/api/workspaces/${ws}/chat`, { method: "POST", json: { kbId: kb, provider: "mock", model: "mock-fast", content: "Salary bands?" } }), params({ ws })));
    const id = events.find((e) => e.type === "start").conversationId;
    const ed = new Client();
    ed.absorb(await login.POST(ed.request("/api/auth/login", { method: "POST", json: { email: "ed@example.com", password: "Password123" } }), noParams));
    expect((await conversation.GET(ed.request(`/api/workspaces/${ws}/conversations/${id}`), params({ ws, id }))).status).toBe(404);
    expect((await (await conversations.GET(ed.request(`/api/workspaces/${ws}/conversations`), params({ ws }))).json()).conversations).toEqual([]);
  });

  it("encrypts provider keys and never returns them", async () => {
    const { owner, ws } = await seeded();
    const body = JSON.stringify(await (await providers.GET(owner.client.request(`/api/workspaces/${ws}/providers`), params({ ws }))).json());
    expect(body).not.toContain("mock-1234567890");
    const [row] = await ownerSql`select ciphertext from kn.provider_credentials where workspace_id = ${ws}`;
    expect(Buffer.from(row.ciphertext).toString("utf8")).not.toContain("mock-1234567890");
    const exported = await (await exportRoute.GET(owner.client.request(`/api/workspaces/${ws}/export`), params({ ws }))).text();
    expect(exported).not.toContain("mock-1234567890");
    expect(exported).toContain("Salary bands");
  });
});

describe("roles", () => {
  async function loginAs(email: string) {
    const c = new Client();
    c.absorb(await login.POST(c.request("/api/auth/login", { method: "POST", json: { email, password: "Password123" } }), noParams));
    return c;
  }

  it("lets viewers read and chat but not change documents, keys or members", async () => {
    const { owner, ws, kb, doc } = await seeded();
    await signUp("viewer@example.com");
    expect((await addMember(owner.client, ws, "viewer@example.com", "viewer")).status).toBe(201);
    const v = await loginAs("viewer@example.com");
    const p = params({ ws });
    expect((await documents.GET(v.request(`/api/workspaces/${ws}/documents`), p)).status).toBe(200);
    expect((await documents.POST(uploadRequest(v, `/api/workspaces/${ws}/documents`, { kbId: kb }, "x.md", "hello"), p)).status).toBe(403);
    expect((await docRoute.DELETE(v.request(`/api/workspaces/${ws}/documents/${doc}`, { method: "DELETE" }), params({ ws, doc }))).status).toBe(403);
    expect((await provider.PUT(v.request(`/api/workspaces/${ws}/providers/mock`, { method: "PUT", json: { apiKey: "mock-9999999999" } }), params({ ws, provider: "mock" }))).status).toBe(403);
    expect((await addMember(v, ws, "owner@example.com", "admin")).status).toBe(403);
    expect((await audit.GET(v.request(`/api/workspaces/${ws}/audit`), p)).status).toBe(403);
    const ask = await chat.POST(v.request(`/api/workspaces/${ws}/chat`, { method: "POST", json: { kbId: kb, provider: "mock", model: "mock-fast", content: "Salary bands?" } }), p);
    expect(ask.status).toBe(200);
  });

  it("lets editors manage documents but not delete the workspace", async () => {
    const { owner, ws, kb } = await seeded();
    await signUp("ed@example.com");
    await addMember(owner.client, ws, "ed@example.com", "editor");
    const e = await loginAs("ed@example.com");
    expect((await documents.POST(uploadRequest(e, `/api/workspaces/${ws}/documents`, { kbId: kb }, "hours.md", "Open 9-5"), params({ ws }))).status).toBe(201);
    expect((await wsRoute.DELETE(e.request(`/api/workspaces/${ws}`, { method: "DELETE" }), params({ ws }))).status).toBe(403);
  });

  it("protects the last owner and records changes in the audit log", async () => {
    const { owner, ws } = await seeded();
    const ownerId = (await ownerSql`select id from kn.users where email = 'owner@example.com'`)[0].id;
    const demote = await member.PATCH(owner.client.request(`/api/workspaces/${ws}/members/${ownerId}`, { method: "PATCH", json: { role: "viewer" } }), params({ ws, userId: ownerId }));
    expect(demote.status).toBe(400);
    const log = await (await audit.GET(owner.client.request(`/api/workspaces/${ws}/audit`), params({ ws }))).json();
    expect(log.entries.map((e: { action: string }) => e.action)).toEqual(expect.arrayContaining(["workspace.create", "credential.save", "kb.create", "document.upload"]));
  });

  it("deletes a sole-member workspace with the account and hands shared ones to another member", async () => {
    const { owner, ws } = await seeded();
    const solo = await setupWorkspace(owner.client);
    await signUp("ed@example.com");
    await addMember(owner.client, ws, "ed@example.com", "editor");
    const res = await account.DELETE(owner.client.request("/api/account", { method: "DELETE", json: { confirm: "DELETE" } }), noParams);
    expect(res.status).toBe(200);
    expect(await ownerSql`select id from kn.workspaces where id = ${solo.ws}`).toHaveLength(0);
    const [m] = await ownerSql`select m.role from kn.workspace_members m join kn.users u on u.id = m.user_id where m.workspace_id = ${ws} and u.email = 'ed@example.com'`;
    expect(m.role).toBe("owner");
    expect(await ownerSql`select id from kn.chunks where workspace_id = ${solo.ws}`).toHaveLength(0);
  });
});
