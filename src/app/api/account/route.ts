import { json, readJson, route, ipHash } from "@/lib/server/http";
import { clearSessionCookie, requireUser } from "@/lib/server/auth";
import { deleteAccountSchema, profileSchema } from "@/lib/server/schemas";
import { deleteAccount, updateProfile } from "@/lib/server/services/users";
import { recordSecurityEvent } from "@/lib/server/ratelimit";

export const PATCH = route(async (req) => {
  const user = await requireUser(req);
  const body = await readJson(req, profileSchema);
  return json({ user: await updateProfile(user.id, body) });
});

export const DELETE = route(async (req) => {
  const user = await requireUser(req);
  await readJson(req, deleteAccountSchema);
  const result = await deleteAccount(user.id);
  await recordSecurityEvent("account_deleted", null, ipHash(req));
  return json({ ok: true, ...result }, { headers: { "Set-Cookie": clearSessionCookie() } });
});
