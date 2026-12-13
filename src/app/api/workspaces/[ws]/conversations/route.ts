
import { json, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { listConversations } from "@/lib/server/services/conversations";

type P<T> = { params: Promise<T> };

export const GET = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  const sp = new URL(req.url).searchParams;
  return json({ conversations: await listConversations(user.id, ws, { q: sp.get("q")?.slice(0, 200), archived: sp.get("archived") === "1" }) });
});
