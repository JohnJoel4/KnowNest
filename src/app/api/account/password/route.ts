import { json, readJson, route } from "@/lib/server/http";
import { getSessionUser } from "@/lib/server/auth";
import { errors } from "@/lib/server/http";
import { passwordChangeSchema } from "@/lib/server/schemas";
import { enforceLimit, LIMITS } from "@/lib/server/ratelimit";
import { changePassword } from "@/lib/server/services/users";

export const POST = route(async (req) => {
  const session = await getSessionUser(req);
  if (!session) throw errors.unauthorized();
  await enforceLimit(LIMITS.login, `pw:${session.user.id}`);
  const body = await readJson(req, passwordChangeSchema);
  await changePassword(session.user.id, body.currentPassword, body.newPassword, session.sessionId);
  return json({ ok: true });
});
