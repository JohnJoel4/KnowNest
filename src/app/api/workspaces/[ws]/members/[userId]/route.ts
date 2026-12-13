
import { json, readJson, route, ipHash, errors } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { memberPatchSchema, uuidParam } from "@/lib/server/schemas";
import { removeMember, updateMemberRole } from "@/lib/server/services/workspaces";

type P<T> = { params: Promise<T> };

export const PATCH = route<P<{ ws: string; userId: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, userId } = await params;
  if (!uuidParam.safeParse(userId).success) throw errors.notFound("Member not found.");
  const body = await readJson(req, memberPatchSchema);
  return json({ members: await updateMemberRole(user.id, ws, userId, body.role, ipHash(req)) });
});

export const DELETE = route<P<{ ws: string; userId: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, userId } = await params;
  if (!uuidParam.safeParse(userId).success) throw errors.notFound("Member not found.");
  await removeMember(user.id, ws, userId, ipHash(req));
  return json({ ok: true });
});
