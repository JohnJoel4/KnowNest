import { json, readJson, route, ipHash } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { workspaceSchema } from "@/lib/server/schemas";
import { enforceLimit, LIMITS } from "@/lib/server/ratelimit";
import { CATEGORIES, createWorkspace, listWorkspaces } from "@/lib/server/services/workspaces";
import { errors } from "@/lib/server/http";

export const GET = route(async (req) => {
  const user = await requireUser(req);
  return json({ workspaces: await listWorkspaces(user.id), categories: CATEGORIES });
});

export const POST = route(async (req) => {
  const user = await requireUser(req);
  await enforceLimit(LIMITS.workspaceCreate, user.id);
  const body = await readJson(req, workspaceSchema);
  if (!CATEGORIES.some((c) => c.id === body.category)) throw errors.badRequest("Choose a business category.");
  return json({ workspace: await createWorkspace(user.id, body, ipHash(req)) }, { status: 201 });
});
