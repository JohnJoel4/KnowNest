import { sql } from "@/lib/server/db";
import { json } from "@/lib/server/http";

export async function GET() {
  try {
    await sql`select 1`;
    return json({ status: "ok", database: "ok", time: new Date().toISOString() });
  } catch {
    return json({ status: "degraded", database: "unreachable", time: new Date().toISOString() }, { status: 503 });
  }
}
