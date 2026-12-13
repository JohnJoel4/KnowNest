import { describe, expect, it } from "vitest";
import { parseSse } from "@/lib/providers/sse";

function streamOf(chunks: string[]) {
  const enc = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    start(c) {
      for (const ch of chunks) c.enqueue(enc.encode(ch));
      c.close();
    },
  });
}

async function collect(chunks: string[]) {
  const out = [];
  for await (const e of parseSse(streamOf(chunks))) out.push(e);
  return out;
}

describe("parseSse", () => {
  it("parses events split across chunks", async () => {
    const events = await collect(["data: {\"a\"", ":1}\n\nevent: ping\nda", "ta: x\n\n"]);
    expect(events).toEqual([
      { event: "message", data: '{"a":1}' },
      { event: "ping", data: "x" },
    ]);
  });

  it("handles CRLF, comments and multi-line data", async () => {
    const events = await collect([": keep-alive\r\n", "data: line1\r\ndata: line2\r\n\r\n"]);
    expect(events).toEqual([{ event: "message", data: "line1\nline2" }]);
  });

  it("flushes a final event without a trailing blank line", async () => {
    expect(await collect(["data: [DONE]"])).toEqual([{ event: "message", data: "[DONE]" }]);
  });
});
