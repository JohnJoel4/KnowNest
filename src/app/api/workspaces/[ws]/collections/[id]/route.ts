
import { errors, json, readJson, route, ipHash } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { collectionSchema, uuidParam } from "@/lib/server/schemas";
import { deleteCollection, renameCollection } from "@/lib/server/services/knowledge";

type P<T> = { params: Promise<T> };

export const PATCH = route<P<{ ws: string; id: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, id } = await params;
  if (!uuidParam.safeParse(id).success) throw errors.notFound("Collection not found.");
  const body = await readJson(req, collectionSchema);
  await renameCollection(user.id, ws, id, body.name);
  return json({ ok: true });
});

export const DELETE = route<P<{ ws: string; id: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, id } = await params;
  if (!uuidParam.safeParse(id).success) throw errors.notFound("Collection not found.");
  await deleteCollection(user.id, ws, id, ipHash(req));
  return json({ ok: true });
});
