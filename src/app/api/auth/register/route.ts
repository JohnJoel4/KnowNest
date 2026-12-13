import { json, readJson, route, ipHash, clientIp } from "@/lib/server/http";
import { registerSchema } from "@/lib/server/schemas";
import { enforceLimit, LIMITS } from "@/lib/server/ratelimit";
import { createSession, destroySession, sessionCookie } from "@/lib/server/auth";
import { registerUser } from "@/lib/server/services/users";

export const POST = route(async (req) => {
  await enforceLimit(LIMITS.register, clientIp(req));
  const body = await readJson(req, registerSchema);
  const user = await registerUser(body, ipHash(req));
  await destroySession(req);
  const token = await createSession(user.id, req);
  return json({ user }, { status: 201, headers: { "Set-Cookie": sessionCookie(token) } });
});
