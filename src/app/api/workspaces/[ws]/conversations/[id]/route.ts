
import { errors, json, readJson, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { conversationPatchSchema, uuidParam } from "@/lib/server/schemas";
import { deleteConversation, getConversationDetail, updateConversation } from "@/lib/server/services/conversations";

type P<T> = { params: Promise<T> };

function check(id: string) {
  if (!uuidParam.safeParse(id).success) throw errors.notFound("Conversation not found.");
}

export const GET = route<P<{ ws: string; id: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, id } = await params;
  check(id);
  return json({ conversation: await getConversationDetail(user.id, ws, id) });
});

export const PATCH = route<P<{ ws: string; id: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, id } = await params;
  check(id);
  const body = await readJson(req, conversationPatchSchema);
  return json({ conversation: await updateConversation(user.id, ws, id, body) });
});

export const DELETE = route<P<{ ws: string; id: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, id } = await params;
  check(id);
  await deleteConversation(user.id, ws, id);
  return json({ ok: true });
});
