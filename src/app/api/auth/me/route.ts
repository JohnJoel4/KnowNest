import { json, route } from "@/lib/server/http";
import { getSessionUser } from "@/lib/server/auth";

export const GET = route(async (req) => {
  const session = await getSessionUser(req);
  return json({ user: session?.user ?? null });
});
