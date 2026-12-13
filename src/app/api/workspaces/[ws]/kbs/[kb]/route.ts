
import { errors, json, readJson, route, ipHash } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { kbPatchSchema, uuidParam } from "@/lib/server/schemas";
import { background } from "@/lib/server/background";
import { processQueued } from "@/lib/server/ingest/pipeline";
import { deleteKnowledgeBase, getKnowledgeBase, updateKnowledgeBase } from "@/lib/server/services/knowledge";

type P<T> = { params: Promise<T> };

export const maxDuration = 300;

function check(kb: string) {
  if (!uuidParam.safeParse(kb).success) throw errors.notFound("Knowledge base not found.");
}

export const GET = route<P<{ ws: string; kb: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, kb } = await params;
  check(kb);
  return json({ knowledgeBase: await getKnowledgeBase(user.id, ws, kb) });
});

export const PATCH = route<P<{ ws: string; kb: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, kb } = await params;
  check(kb);
  const body = await readJson(req, kbPatchSchema);
  const result = await updateKnowledgeBase(user.id, ws, kb, body, ipHash(req));
  if (result.requeued) background("reindex", () => processQueued(ws, 20));
  return json({ knowledgeBase: result.kb, requeued: result.requeued });
});

export const DELETE = route<P<{ ws: string; kb: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, kb } = await params;
  check(kb);
  await deleteKnowledgeBase(user.id, ws, kb, ipHash(req));
  return json({ ok: true });
});
