
import { errors, json, readJson, route, ipHash } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { collectionSchema, uuidParam } from "@/lib/server/schemas";
import { createCollection } from "@/lib/server/services/knowledge";

type P<T> = { params: Promise<T> };

export const POST = route<P<{ ws: string; kb: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, kb } = await params;
  if (!uuidParam.safeParse(kb).success) throw errors.notFound("Knowledge base not found.");
  const body = await readJson(req, collectionSchema);
  return json({ collection: await createCollection(user.id, ws, kb, body.name, ipHash(req)) }, { status: 201 });
});
