import { route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { exportUserData } from "@/lib/server/services/users";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  const data = await exportUserData(user.id);
  return new Response(JSON.stringify(data, null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="knownest-account-export.json"`,
      "Cache-Control": "no-store",
    },
  });
});
