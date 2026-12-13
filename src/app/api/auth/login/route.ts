import { json, readJson, route, ipHash, clientIp } from "@/lib/server/http";
import { loginSchema } from "@/lib/server/schemas";
import { enforceLimit, LIMITS } from "@/lib/server/ratelimit";
import { createSession, destroySession, sessionCookie } from "@/lib/server/auth";
import { authenticate } from "@/lib/server/services/users";

export const POST = route(async (req) => {
  await enforceLimit(LIMITS.login, clientIp(req));
  const body = await readJson(req, loginSchema);
  const user = await authenticate(body.email, body.password, ipHash(req));
  await destroySession(req);
  const token = await createSession(user.id, req);
  return json({ user }, { headers: { "Set-Cookie": sessionCookie(token) } });
});
