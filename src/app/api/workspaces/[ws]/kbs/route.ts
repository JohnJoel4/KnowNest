
import { json, readJson, route, ipHash } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { kbSchema } from "@/lib/server/schemas";
import { createKnowledgeBase, listKnowledgeBases } from "@/lib/server/services/knowledge";

type P<T> = { params: Promise<T> };

export const GET = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  return json({ knowledgeBases: await listKnowledgeBases(user.id, ws) });
});

export const POST = route<P<{ ws: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws } = await params;
  const body = await readJson(req, kbSchema);
  return json({ knowledgeBase: await createKnowledgeBase(user.id, ws, body, ipHash(req)) }, { status: 201 });
});
