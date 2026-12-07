/**
 * The ILMU adapter for Supplier replies: the ILMU API's OpenAI-compatible chat completions in
 * JSON mode (docs.ilmu.ai). The key travels only in the Authorization header; no reason ever
 * contains it. Every failure is a refusal: the Owner reads the reply.
 */
import { readQuoteAnswer, type QuoteReader, type ReplyContext } from "./index.js";
import { SYSTEM, TRANSCRIBE, userPrompt } from "./lib/prompt.js";

export interface IlmuQuoteOptions {
  apiKey: string;
  /** Default `ilmu-mini-v3.3`. */
  model?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export const DEFAULT_QUOTE_MODEL = "ilmu-mini-v3.3";

export function ilmuQuoteReader({
  apiKey,
  model = DEFAULT_QUOTE_MODEL,
  baseUrl = "https://api.ilmu.ai/v1",
  fetch: send = fetch,
  timeoutMs = 15_000,
}: IlmuQuoteOptions): QuoteReader {
  async function chat(messages: unknown[]): Promise<{ reply: string } | { failure: string }> {
    try {
      const response = await send(`${baseUrl}/chat/completions`, {
        method: "POST",
        signal: AbortSignal.timeout(timeoutMs),
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model, response_format: { type: "json_object" }, temperature: 0, messages }),
      });
      if (!response.ok) return { failure: `ILMU API answered ${response.status}` };
      const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
      return { reply: body.choices?.[0]?.message?.content ?? "" };
    } catch (error) {
      if (error instanceof DOMException && error.name === "TimeoutError") return { failure: `ILMU did not answer within ${timeoutMs / 1000} s` };
      return { failure: "ILMU could not be reached" };
    }
  }

  const ask = (text: string, context: ReplyContext) =>
    chat([
      { role: "system", content: SYSTEM },
      { role: "user", content: userPrompt(text, context) },
    ]);

  async function read(text: string, context: ReplyContext): ReturnType<QuoteReader["read"]> {
    if (!text.trim()) return { ok: false, reason: "The reply is empty" };
    for (let attempt = 1; attempt <= 2; attempt++) {
      const answer = await ask(text, context);
      if ("failure" in answer) return { ok: false, reason: answer.failure };
      const reading = readQuoteAnswer(answer.reply, text, context);
      if (reading) return { ok: true, reading: { ...reading, readBy: "model" } };
    }
    return { ok: false, reason: "ILMU's answer could not be understood twice: read it yourself" };
  }

  return {
    read,
    async readScreenshot(dataUri, context) {
      const copied = await chat([
        {
          role: "user",
          content: [
            { type: "text", text: `${TRANSCRIBE} The message is from ${context.supplier}.` },
            { type: "image_url", image_url: { url: dataUri, detail: "auto" } },
          ],
        },
      ]);
      if ("failure" in copied) return { ok: false, reason: copied.failure };
      let text = "";
      try {
        const value = (JSON.parse(copied.reply) as { text?: unknown }).text;
        text = typeof value === "string" ? value.trim() : "";
      } catch {
        text = "";
      }
      if (!text) return { ok: false, reason: "ILMU found no message text in the screenshot: paste the text instead" };
      const result = await read(text, context);
      return result.ok ? { ok: true, text, reading: result.reading } : result;
    },
  };
}
/** The ILMU reader when ILMU_API_KEY is set, otherwise `fallback` (the sample reader), with a note saying which. */
export function quoteReaderFromEnv(
  env: Record<string, string | undefined>,
  fallback: QuoteReader,
): { reader: QuoteReader; using: "ilmu" | "sample"; note: string } {
  const apiKey = env.ILMU_API_KEY?.trim();
  if (!apiKey) return { reader: fallback, using: "sample", note: "ILMU_API_KEY is not set: only the demo replies can be read." };
  const model = env.ILMU_TEXT_MODEL?.trim() || DEFAULT_QUOTE_MODEL;
  return { reader: ilmuQuoteReader({ apiKey, model }), using: "ilmu", note: `Supplier replies are read by ILMU model ${model}.` };
}
