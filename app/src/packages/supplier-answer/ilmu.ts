/**
 * The ILMU adapter for answers to Suppliers: the ILMU API's OpenAI-compatible chat completions in JSON mode
 * (as quote-reader/ilmu.ts). The key travels only in the Authorization header; no reason ever contains it.
 * Every failure is a refusal: nothing is sent and the Owner reads the message.
 */
import type { AnswerModel } from "./index.js";
import { readAnswer, SYSTEM, userPrompt } from "./lib/prompt.js";

export interface IlmuAnswerOptions {
  apiKey: string;
  /** Default `ilmu-v3.1` (the Owner's assistant's model: it must understand a question, not only find a price). */
  model?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

export const DEFAULT_ANSWER_MODEL = "ilmu-v3.1";

export function ilmuAnswerModel({
  apiKey,
  model = DEFAULT_ANSWER_MODEL,
  baseUrl = "https://api.ilmu.ai/v1",
  fetch: send = fetch,
  timeoutMs = 20_000,
}: IlmuAnswerOptions): AnswerModel {
  return {
    async write(asked) {
      try {
        const response = await send(`${baseUrl}/chat/completions`, {
          method: "POST",
          signal: AbortSignal.timeout(timeoutMs),
          headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
          body: JSON.stringify({
            model, response_format: { type: "json_object" }, temperature: 0, max_tokens: 400,
            messages: [{ role: "system", content: SYSTEM }, { role: "user", content: userPrompt(asked) }],
          }),
        });
        if (!response.ok) return { ok: false, reason: `ILMU API answered ${response.status}` };
        const body = (await response.json()) as { choices?: { message?: { content?: unknown } }[] };
        const content = body.choices?.[0]?.message?.content;
        return (typeof content === "string" ? readAnswer(content) : null) ?? { ok: false, reason: "ILMU's answer could not be understood" };
      } catch (error) {
        if (error instanceof DOMException && error.name === "TimeoutError") return { ok: false, reason: `ILMU did not answer within ${timeoutMs / 1000} s` };
        return { ok: false, reason: "ILMU could not be reached" };
      }
    },
  };
}

/** The ILMU model when ILMU_API_KEY is set (ILMU_SUPPLIER_ANSWER_MODEL picks another model); null without a key: nothing is answered. */
export function answerModelFromEnv(env: Record<string, string | undefined>): AnswerModel | null {
  const apiKey = env.ILMU_API_KEY?.trim();
  if (!apiKey || env.STOCKVIA_SUPPLIER_ANSWERS?.trim().toLowerCase() === "off") return null;
  return ilmuAnswerModel({ apiKey, model: env.ILMU_SUPPLIER_ANSWER_MODEL?.trim() || DEFAULT_ANSWER_MODEL });
}
