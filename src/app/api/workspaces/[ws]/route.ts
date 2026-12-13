
import { errors, json, readJson, route, ipHash } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { workspacePatchSchema } from "@/lib/server/schemas";
import { CATEGORIES, deleteWorkspace, getWorkspace, updateWorkspace } from "@/lib/server/services/workspaces";
import { isProviderId } from "@/lib/providers/registry";

type P<T> = { params: Promise<T> };

export const GET = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  return json({ workspace: await getWorkspace(user.id, ws), categories: CATEGORIES });
});

export const PATCH = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  const body = await readJson(req, workspacePatchSchema);
  if (body.category && !CATEGORIES.some((c) => c.id === body.category)) throw errors.badRequest("Choose a business category.");
  if (body.defaultProvider && !isProviderId(body.defaultProvider)) throw errors.badRequest("Unknown provider.");
  return json({ workspace: await updateWorkspace(user.id, ws, body, ipHash(req)) });
});

export const DELETE = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  await deleteWorkspace(user.id, ws, ipHash(req));
  return json({ ok: true });
});
