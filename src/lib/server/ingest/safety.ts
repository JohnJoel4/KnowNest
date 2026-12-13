/**
 * Prompt-injection defences for retrieved document text.
 *
 * Uploaded documents are untrusted. They are passed to the model only inside
 * delimited <source> blocks, with angle brackets that could close or fake a
 * block neutralised, and the system prompt tells the model to treat them as
 * data. Chunks that contain typical injection phrasing are also flagged at
 * indexing time so owners can see them in the document preview.
 */

const INJECTION_PATTERNS: RegExp[] = [
  /\b(ignore|disregard|forget|override)\b[^.\n]{0,40}\b(previous|prior|above|earlier|all|system|your)\b[^.\n]{0,30}\b(instructions?|prompts?|rules?|directions?|guidelines?)/i,
  /\byou are (now|no longer)\b[^.\n]{0,60}\b(assistant|ai|model|chatbot|bot|gpt|claude|gemini)\b/i,
  /\b(new|updated|real|actual)\s+(system\s+)?(instructions?|prompt|rules)\s*:/i,
  /\b(system|developer)\s*(prompt|message|instructions?)\b[^.\n]{0,30}\b(reveal|print|show|repeat|output|leak)/i,
  /\b(reveal|print|show|repeat|output|leak)\b[^.\n]{0,30}\b(system|developer)\s*(prompt|message|instructions?)/i,
  /<\/?\s*(system|assistant|instructions?|source|sources|context)\s*>/i,
  /\b(act|behave|respond)\s+as\s+(if\s+you\s+(are|were)|an?\s+(unrestricted|jailbroken|evil))/i,
  /\bdo anything now\b|\bDAN mode\b|\bjailbreak/i,
];

export function looksLikeInjection(text: string): boolean {
  return INJECTION_PATTERNS.some((re) => re.test(text));
}

/** Neutralises markup that could close a <source> block or impersonate a role tag. */
export function escapeSourceText(text: string): string {
  return text.replace(/</g, "‹").replace(/>/g, "›");
}

export function escapeAttr(text: string): string {
  return text.replace(/["<>\n\r]/g, " ").slice(0, 200);
}
