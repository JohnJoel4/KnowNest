
import { json, readJson, route, ipHash } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { memberAddSchema } from "@/lib/server/schemas";
import { enforceLimit, LIMITS } from "@/lib/server/ratelimit";
import { addMember, listMembers } from "@/lib/server/services/workspaces";

type P<T> = { params: Promise<T> };

export const GET = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  return json({ members: await listMembers(user.id, ws) });
});

export const POST = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  await enforceLimit(LIMITS.invite, user.id);
  const body = await readJson(req, memberAddSchema);
  return json({ members: await addMember(user.id, ws, body.email, body.role, ipHash(req)) }, { status: 201 });
});
