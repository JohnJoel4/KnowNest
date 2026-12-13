
import { json, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { workspaceDashboard } from "@/lib/server/services/dashboard";

type P<T> = { params: Promise<T> };

export const GET = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  const days = Number(new URL(req.url).searchParams.get("days") ?? 30);
  return json(await workspaceDashboard(user.id, ws, [7, 30, 90].includes(days) ? days : 30));
});
