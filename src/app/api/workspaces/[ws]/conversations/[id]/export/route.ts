
import { errors, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { uuidParam } from "@/lib/server/schemas";
import { conversationToMarkdown, getConversationDetail } from "@/lib/server/services/conversations";

type P<T> = { params: Promise<T> };

export const GET = route<P<{ ws: string; id: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, id } = await params;
  if (!uuidParam.safeParse(id).success) throw errors.notFound("Conversation not found.");
  const detail = await getConversationDetail(user.id, ws, id);
  const format = new URL(req.url).searchParams.get("format") === "json" ? "json" : "md";
  const base = detail.title.replace(/[^\w\- ]+/g, "").trim().slice(0, 60) || "conversation";
  const body = format === "json" ? JSON.stringify(detail, null, 2) : conversationToMarkdown(detail);
  return new Response(body, {
    headers: {
      "Content-Type": format === "json" ? "application/json; charset=utf-8" : "text/markdown; charset=utf-8",
      "Content-Disposition": `attachment; filename="${base}.${format}"`,
      "Cache-Control": "no-store",
    },
  });
});
