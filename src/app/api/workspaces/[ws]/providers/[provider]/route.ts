
import { errors, json, readJson, route, ipHash } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { apiKeySchema } from "@/lib/server/schemas";
import { enforceLimit, LIMITS } from "@/lib/server/ratelimit";
import { audit, requireMember } from "@/lib/server/services/access";
import { deleteCredential, saveCredential } from "@/lib/server/services/credentials";
import { isProviderId } from "@/lib/providers/registry";

type P<T> = { params: Promise<T> };

export const PUT = route<P<{ ws: string; provider: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, provider } = await params;
  await requireMember(user.id, ws, "admin");
  if (!isProviderId(provider)) throw errors.notFound("Unknown provider.");
  await enforceLimit(LIMITS.keyValidate, user.id);
  const { apiKey } = await readJson(req, apiKeySchema);
  const status = await saveCredential(ws, provider, apiKey);
  await audit({ workspaceId: ws, actorId: user.id, action: "credential.save", targetType: "provider", detail: { provider, status: status.status }, ipHash: ipHash(req) });
  return json({ provider: status });
});

export const DELETE = route<P<{ ws: string; provider: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, provider } = await params;
  await requireMember(user.id, ws, "admin");
  if (!isProviderId(provider)) throw errors.notFound("Unknown provider.");
  const removed = await deleteCredential(ws, provider);
  if (!removed) throw errors.notFound("This provider is not connected.");
  await audit({ workspaceId: ws, actorId: user.id, action: "credential.delete", targetType: "provider", detail: { provider }, ipHash: ipHash(req) });
  return json({ ok: true });
});
