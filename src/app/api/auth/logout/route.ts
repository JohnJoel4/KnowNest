import { json, route } from "@/lib/server/http";
import { clearSessionCookie, destroySession } from "@/lib/server/auth";

export const POST = route(async (req) => {
  await destroySession(req);
  return json({ ok: true }, { headers: { "Set-Cookie": clearSessionCookie() } });
});
