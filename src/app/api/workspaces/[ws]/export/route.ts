
import { route, ipHash } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { exportWorkspace } from "@/lib/server/services/workspaces";

type P<T> = { params: Promise<T> };

export const GET = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  const data = await exportWorkspace(user.id, ws, ipHash(req));
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="knownest-workspace-${ws.slice(0, 8)}.json"`,
      "Cache-Control": "no-store",
    },
  });
});
