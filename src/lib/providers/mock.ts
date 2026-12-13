import { ProviderError, type ChatRequest, type ModelInfo, type ProviderAdapter, type StreamEvent } from "./types";

/**
 * Deterministic offline provider used by automated tests and local demos.
 * Only registered when ENABLE_MOCK_PROVIDER=1; never available in production builds by default.
 */
function sleep(ms: number, signal?: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(t);
      reject(Object.assign(new Error("Aborted"), { name: "AbortError" }));
    });
  });
}

export const mock: ProviderAdapter = {
  id: "mock",
  name: "Mock (testing)",

  async listModels(apiKey): Promise<ModelInfo[]> {
    if (!apiKey.startsWith("mock-")) throw new ProviderError("mock", "invalid_key", 401);
    return [
      { id: "mock-fast", label: "Mock Fast" },
      { id: "mock-slow", label: "Mock Slow" },
      { id: "mock-error", label: "Mock Error" },
    ];
  },

  async *streamChat(req: ChatRequest): AsyncGenerator<StreamEvent> {
    if (!req.apiKey.startsWith("mock-")) throw new ProviderError("mock", "invalid_key", 401);
    if (req.model === "mock-error") throw new ProviderError("mock", "provider_unavailable", 503, "simulated outage");
    const last = req.messages[req.messages.length - 1]?.content ?? "";
    const isTitle = req.system?.includes("short title");
    const question = (/<question>([\s\S]*?)<\/question>/.exec(last)?.[1] ?? last).trim();
    const source = /<source id="(\d+)"[^>]*>\s*([\s\S]*?)<\/source>/.exec(last);
    const firstSentence = source ? (source[2].replace(/\s+/g, " ").match(/^.{1,220}?[.!?](\s|$)/)?.[0] ?? source[2].slice(0, 160)).trim() : "";
    const reply = isTitle
      ? `Title: ${question.replace(/^User:\s*/, "").split("\n")[0].split(/\s+/).slice(0, 5).join(" ").replace(/[?.!]+$/, "")}`
      : source
        ? `Based on the knowledge base: ${firstSentence} [${source[1]}]\n\n_Answered by ${req.model} for: ${question.slice(0, 80)}_`
        : `I couldn't find that in the knowledge base. (${req.model})`;
    const words = reply.split(/(?<=\s)/);
    const delay = req.model === "mock-slow" ? 120 : 5;
    for (const w of words) {
      await sleep(delay, req.signal);
      yield { type: "delta", text: w };
    }
    yield {
      type: "usage",
      inputTokens: req.messages.reduce((n, m) => n + Math.ceil(m.content.length / 4), 0),
      outputTokens: Math.ceil(reply.length / 4),
    };
  },
};
