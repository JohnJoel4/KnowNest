
import { errors, route } from "@/lib/server/http";
import { requireUser } from "@/lib/server/auth";
import { uuidParam } from "@/lib/server/schemas";
import { documentFile } from "@/lib/server/services/documents";

type P<T> = { params: Promise<T> };

const TYPES: Record<string, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
};

/** Downloads the original file. Always as an attachment, never rendered inline, so uploaded HTML cannot run. */
export const GET = route<P<{ ws: string; doc: string }>>(async (req, { params }) => {
  const user = await requireUser(req);
  const { ws, doc } = await params;
  if (!uuidParam.safeParse(doc).success) throw errors.notFound("Document not found.");
  const { doc: d, data } = await documentFile(user.id, ws, doc);
  const name = (d.fileName ?? `${d.title}.md`).replace(/[^\w.\- ]+/g, "_");
  return new Response(new Uint8Array(data), {
    headers: {
      "Content-Type": TYPES[d.fileType] ?? "application/octet-stream",
      "Content-Disposition": `attachment; filename="${name}"`,
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "sandbox",
      "Cache-Control": "private, no-store",
    },
  });
});
