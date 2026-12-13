
import { json, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { auditLog } from "@/lib/server/services/dashboard";

type P<T> = { params: Promise<T> };

export const GET = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  return json({ entries: await auditLog(user.id, ws) });
});
