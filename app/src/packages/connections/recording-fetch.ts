/**
 * A recording HTTP stub for tests (ADR-0012: no test reaches a real service). It answers each call with
 * the next scripted answer (the last one repeats) and keeps what was sent. Pass its `fetch` to
 * `connectionsFromEnv(env, { fetch })`, or stub the global `fetch` with it.
 */

export interface Recorded {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: string;
}

/** `json` or `text` answers with that body; `bytes` with raw bytes (a file download). */
export type ScriptedAnswer = { status?: number; json?: unknown; text?: string; bytes?: Uint8Array };

export function recordingFetch(...answers: ScriptedAnswer[]) {
  const calls: Recorded[] = [];
  const fetch = (async (input: string | URL, init: RequestInit = {}) => {
    const headers: Record<string, string> = {};
    new Headers(init.headers).forEach((v, k) => (headers[k] = v));
    calls.push({ url: String(input), method: init.method ?? "GET", headers, body: typeof init.body === "string" ? init.body : init.body ? String(init.body) : "" });
    const answer = answers[Math.min(calls.length - 1, answers.length - 1)] ?? { status: 500, text: "no scripted answer" };
    if (answer.bytes) return new Response(new Uint8Array(answer.bytes), { status: answer.status ?? 200, headers: { "content-type": "application/octet-stream" } });
    const body = answer.json !== undefined ? JSON.stringify(answer.json) : answer.text ?? "";
    // 204, 205 and 304 carry no body by definition (a DELETE's "No Content").
    if ([204, 205, 304].includes(answer.status ?? 200)) return new Response(null, { status: answer.status });
    return new Response(body, { status: answer.status ?? 200, headers: { "content-type": "application/json" } });
  }) as unknown as typeof globalThis.fetch;
  return { fetch, calls };
}
