import { afterEach, describe, expect, it, vi } from "vitest";
import { openai, openAiModelFilter } from "@/lib/providers/openai";
import { anthropic } from "@/lib/providers/anthropic";
import { gemini, geminiModelFilter } from "@/lib/providers/gemini";
import { classify, sanitizeDetail } from "@/lib/providers/errors";
import { ProviderError, type StreamEvent } from "@/lib/providers/types";

function sse(events: string[]) {
  return new Response(events.map((e) => `data: ${e}\n\n`).join(""), { status: 200, headers: { "content-type": "text/event-stream" } });
}

async function drain(gen: AsyncGenerator<StreamEvent>) {
  let text = "";
  let usage: StreamEvent | undefined;
  for await (const e of gen) {
    if (e.type === "delta") text += e.text;
    else usage = e;
  }
  return { text, usage };
}

afterEach(() => vi.restoreAllMocks());

describe("OpenAI adapter", () => {
  it("streams chat completions and reports usage", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      sse([
        JSON.stringify({ choices: [{ delta: { content: "Hel" } }] }),
        JSON.stringify({ choices: [{ delta: { content: "lo" } }] }),
        JSON.stringify({ choices: [], usage: { prompt_tokens: 12, completion_tokens: 2 } }),
        "[DONE]",
      ]),
    );
    const out = await drain(openai.streamChat({ apiKey: "sk-test", model: "gpt-6.2-sol", system: "sys", messages: [{ role: "user", content: "hi" }], temperature: 0.5 }));
    expect(out.text).toBe("Hello");
    expect(out.usage).toEqual({ type: "usage", inputTokens: 12, outputTokens: 2 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).toBe("https://api.openai.com/v1/chat/completions");
    expect((init!.headers as Record<string, string>).Authorization).toBe("Bearer sk-test");
    const body = JSON.parse(String(init!.body));
    expect(body.messages[0]).toEqual({ role: "system", content: "sys" });
    expect(body.stream).toBe(true);
    // reasoning-family models only accept the default temperature
    expect(body.temperature).toBeUndefined();
  });

  it("maps 401 to invalid_key and quota errors to quota_exceeded", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "Incorrect API key provided: sk-abc12345678", code: "invalid_api_key" } }), { status: 401 }));
    await expect(openai.listModels("sk-bad")).rejects.toMatchObject({ code: "invalid_key" });
    vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(JSON.stringify({ error: { message: "You exceeded your current quota", type: "insufficient_quota" } }), { status: 429 }));
    await expect(drain(openai.streamChat({ apiKey: "k", model: "gpt-6-luna", messages: [{ role: "user", content: "x" }] }))).rejects.toMatchObject({ code: "quota_exceeded" });
  });

  it("filters non-chat models", () => {
    expect(openAiModelFilter("gpt-6.2-sol")).toBe(true);
    expect(openAiModelFilter("o4-mini")).toBe(true);
    expect(openAiModelFilter("text-embedding-3-large")).toBe(false);
    expect(openAiModelFilter("gpt-4o-realtime-preview")).toBe(false);
    expect(openAiModelFilter("whisper-1")).toBe(false);
  });
});

describe("Anthropic adapter", () => {
  it("streams messages events and combines usage", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      sse([
        JSON.stringify({ type: "message_start", message: { usage: { input_tokens: 20 } } }),
        JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: "Hi " } }),
        JSON.stringify({ type: "content_block_delta", delta: { type: "text_delta", text: "there" } }),
        JSON.stringify({ type: "message_delta", delta: { stop_reason: "end_turn" }, usage: { output_tokens: 5 } }),
        JSON.stringify({ type: "message_stop" }),
      ]),
    );
    const out = await drain(anthropic.streamChat({ apiKey: "sk-ant-x", model: "claude-sonnet-5-5", system: "sys", messages: [{ role: "user", content: "hi" }], temperature: 1.6 }));
    expect(out.text).toBe("Hi there");
    expect(out.usage).toEqual({ type: "usage", inputTokens: 20, outputTokens: 5 });
    const [, init] = fetchMock.mock.calls[0];
    const headers = init!.headers as Record<string, string>;
    expect(headers["x-api-key"]).toBe("sk-ant-x");
    expect(headers["anthropic-version"]).toBe("2023-06-01");
    const body = JSON.parse(String(init!.body));
    expect(body.system).toBe("sys");
    expect(body.max_tokens).toBeGreaterThan(0);
    expect(body.temperature).toBe(1); // clamped to Anthropic's range
  });

  it("surfaces in-stream overloaded errors as provider_unavailable", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(sse([JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } })]));
    await expect(drain(anthropic.streamChat({ apiKey: "k", model: "m", messages: [{ role: "user", content: "x" }] }))).rejects.toMatchObject({ code: "provider_unavailable" });
  });

  it("pages through the model list", async () => {
    vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ id: "a", display_name: "A" }], has_more: true, last_id: "a" })))
      .mockResolvedValueOnce(new Response(JSON.stringify({ data: [{ id: "b", display_name: "B" }], has_more: false })));
    expect(await anthropic.listModels("k")).toEqual([
      { id: "a", label: "A" },
      { id: "b", label: "B" },
    ]);
  });
});

describe("Gemini adapter", () => {
  it("streams content, skips thought parts, and keeps the key out of the URL", async () => {
    const fetchMock = vi.spyOn(globalThis, "fetch").mockResolvedValue(
      sse([
        JSON.stringify({ candidates: [{ content: { parts: [{ text: "thinking…", thought: true }, { text: "Bon" }] } }] }),
        JSON.stringify({ candidates: [{ content: { parts: [{ text: "jour" }] }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 9, candidatesTokenCount: 3, thoughtsTokenCount: 4 } }),
      ]),
    );
    const out = await drain(
      gemini.streamChat({ apiKey: "AIzaSecret", model: "gemini-3.8-flash", system: "sys", messages: [{ role: "user", content: "a" }, { role: "assistant", content: "b" }, { role: "user", content: "c" }] }),
    );
    expect(out.text).toBe("Bonjour");
    expect(out.usage).toEqual({ type: "usage", inputTokens: 9, outputTokens: 7 });
    const [url, init] = fetchMock.mock.calls[0];
    expect(String(url)).not.toContain("AIzaSecret");
    expect(String(url)).toContain("/models/gemini-3.8-flash:streamGenerateContent?alt=sse");
    expect((init!.headers as Record<string, string>)["x-goog-api-key"]).toBe("AIzaSecret");
    const body = JSON.parse(String(init!.body));
    expect(body.contents.map((c: { role: string }) => c.role)).toEqual(["user", "model", "user"]);
    expect(body.systemInstruction.parts[0].text).toBe("sys");
  });

  it("treats API_KEY_INVALID (HTTP 400) as an invalid key", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(
      new Response(JSON.stringify({ error: { code: 400, message: "API key not valid. Please pass a valid API key.", status: "INVALID_ARGUMENT", details: [{ reason: "API_KEY_INVALID" }] } }), { status: 400 }),
    );
    await expect(gemini.listModels("AIzaBad")).rejects.toMatchObject({ code: "invalid_key" });
  });

  it("reports safety blocks", async () => {
    vi.spyOn(globalThis, "fetch").mockResolvedValue(sse([JSON.stringify({ candidates: [{ finishReason: "SAFETY" }] })]));
    await expect(drain(gemini.streamChat({ apiKey: "k", model: "gemini-x", messages: [{ role: "user", content: "x" }] }))).rejects.toMatchObject({ code: "content_filtered" });
  });

  it("rejects model ids that could alter the request path", async () => {
    await expect(drain(gemini.streamChat({ apiKey: "k", model: "../files", messages: [{ role: "user", content: "x" }] }))).rejects.toBeInstanceOf(ProviderError);
  });

  it("filters to text generation models", () => {
    expect(geminiModelFilter({ name: "models/gemini-3.8-flash", supportedGenerationMethods: ["generateContent"] })).toBe(true);
    expect(geminiModelFilter({ name: "models/text-embedding-004", supportedGenerationMethods: ["embedContent"] })).toBe(false);
    expect(geminiModelFilter({ name: "models/gemini-2.5-flash-preview-tts", supportedGenerationMethods: ["generateContent"] })).toBe(false);
  });
});

describe("error classification", () => {
  it("classifies by status and message", () => {
    expect(classify(401, "")).toBe("invalid_key");
    expect(classify(403, "")).toBe("permission_denied");
    expect(classify(404, "model not found")).toBe("model_not_found");
    expect(classify(429, "Rate limit reached")).toBe("rate_limited");
    expect(classify(400, "This model's maximum context length is 8192 tokens")).toBe("context_too_long");
    expect(classify(400, "Your credit balance is too low")).toBe("quota_exceeded");
    expect(classify(529, "")).toBe("provider_unavailable");
  });

  it("redacts keys from provider error details", () => {
    expect(sanitizeDetail("bad key sk-abcdef1234567890 used")).toBe("bad key [redacted] used");
    expect(sanitizeDetail("AIzaSyA1234567890abcdefghijk invalid")).toBe("[redacted] invalid");
  });

  it("network failures become ProviderError(network)", async () => {
    vi.spyOn(globalThis, "fetch").mockRejectedValue(new TypeError("fetch failed"));
    await expect(openai.listModels("k")).rejects.toMatchObject({ code: "network" });
  });
});
