/**
 * The ILMU adapter: the ILMU API's OpenAI-compatible chat completions with image input and
 * JSON mode (docs.ilmu.ai/docs/capabilities/vision, /docs/api/structured-outputs).
 * The key travels only in the Authorization header; no error or note ever contains it.
 */
import type { Photo, ReadHint, ReadResult, Vision } from "./index.js";
import { promptFor } from "./lib/prompts.js";
import { parseReading, type VisionTask } from "./lib/readings.js";

export interface IlmuOptions {
  apiKey: string;
  /** `ilmu-mini-v3.3` (cheap, default) or `ilmu-v3.1` (flagship). Both take images and JSON mode. */
  model?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  /** Give up on one request after this long (default 15 s; the proposal's target is a reading within 8 s). */
  timeoutMs?: number;
}

export const DEFAULT_ILMU_MODEL = "ilmu-mini-v3.3";

export function ilmuVision({
  apiKey,
  model = DEFAULT_ILMU_MODEL,
  baseUrl = "https://api.ilmu.ai/v1",
  fetch: send = fetch,
  timeoutMs = 15_000,
}: IlmuOptions): Vision {
  // Every way ILMU can fail (down, slow, an HTML error page) is a refusal: a person looks instead.
  async function ask(prompt: string, dataUri: string): Promise<{ reply: string } | { failure: string }> {
    try {
      return await request(prompt, dataUri);
    } catch (error) {
      if (error instanceof DOMException && error.name === "TimeoutError") {
        return { failure: `ILMU did not answer within ${timeoutMs / 1000} s` };
      }
      return { failure: "ILMU could not be reached" };
    }
  }

  async function request(prompt: string, dataUri: string): Promise<{ reply: string } | { failure: string }> {
    const response = await send(`${baseUrl}/chat/completions`, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        model,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "user",
            content: [
              { type: "text", text: prompt },
              { type: "image_url", image_url: { url: dataUri, detail: "auto" } },
            ],
          },
        ],
      }),
    });
    if (!response.ok) return { failure: `ILMU API answered ${response.status}` };
    let body: { choices?: { message?: { content?: string } }[] };
    try {
      body = (await response.json()) as typeof body;
    } catch {
      return { failure: "ILMU answered with something that is not JSON" };
    }
    return { reply: body.choices?.[0]?.message?.content ?? "" };
  }

  return {
    async read<T extends VisionTask>(task: T, photo: Photo, hint?: ReadHint): Promise<ReadResult<T>> {
      if (!photo.dataUri) return { ok: false, reason: `photo ${photo.ref} has no image data` };
      // A reply that cannot be understood is asked for once more, then a person must look.
      for (let attempt = 1; attempt <= 2; attempt++) {
        const answer = await ask(promptFor(task, hint?.expect), photo.dataUri);
        if ("failure" in answer) return { ok: false, reason: answer.failure };
        const reading = parseReading(task, answer.reply);
        if (reading) return { ok: true, reading };
      }
      return { ok: false, reason: "ILMU's reply could not be understood twice" };
    },
  };
}

/** The real adapter when ILMU_API_KEY is set, otherwise `fallback` (the mock), with a note saying which. */
export function visionFromEnv(
  env: Record<string, string | undefined>,
  fallback: Vision,
): { vision: Vision; using: "ilmu" | "mock"; note: string } {
  const apiKey = env.ILMU_API_KEY?.trim();
  if (!apiKey) return { vision: fallback, using: "mock", note: "ILMU_API_KEY is not set: photos are answered by the mock, not by a model." };
  const model = env.ILMU_VISION_MODEL?.trim() || DEFAULT_ILMU_MODEL;
  return { vision: ilmuVision({ apiKey, model }), using: "ilmu", note: `Photos are read by ILMU model ${model}.` };
}
