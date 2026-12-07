import { describe, expect, test } from "vitest";
import { ilmuVision, visionFromEnv } from "../ilmu.js";
import { mockVision } from "../mock.js";

const KEY = "sk-test-SECRET-123";
const PHOTO = { ref: "label.jpg", dataUri: "data:image/jpeg;base64,AAAA" };
const GOOD = '{"product":"Cream","expiry_date":"2026-12-15","date_text_seen":"EXP 15/12/2026","legible":true}';

/** A stand-in for the ILMU API: answers with the given replies in turn and records every request. */
function stubApi(replies: (string | { status: number })[]) {
  const calls: { url: string; headers: Record<string, string>; body: any }[] = [];
  const fetchStub = async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), headers: init!.headers as Record<string, string>, body: JSON.parse(init!.body as string) });
    const reply = replies[calls.length - 1] ?? replies[replies.length - 1]!;
    if (typeof reply !== "string") return new Response("upstream failed", { status: reply.status });
    return new Response(JSON.stringify({ choices: [{ message: { content: reply } }] }), { status: 200 });
  };
  return { calls, fetch: fetchStub as typeof fetch };
}

describe("telling the model what the Delivery holds (review round 2, R2)", () => {
  test("a goods photo is asked about by the names on the Delivery, so the answer can be matched", async () => {
    const reply = '{"items":[],"overall":"fresh","hidden_or_unclear":"","confidence":0.9}';
    const api = stubApi([reply]);
    await ilmuVision({ apiKey: KEY, fetch: api.fetch }).read("condition", PHOTO, { expect: ["Eggs", "Strawberries"] });
    const prompt: string = api.calls[0]!.body.messages[0].content[0].text;
    expect(prompt).toContain(`This Delivery should hold: "Eggs", "Strawberries".`);
    expect(prompt).toContain(`Use one of these names in "name" when the item is that product`);
    // A list is not a sighting: items not in the photo are left out (2026-12-07: the model listed every line).
    expect(prompt).toContain("leave out every item on this list that is not in it");
    // "Right product?" (2026-12-07): a label naming another brand or size is reported as read, never bent to the list.
    expect(prompt).toContain("Never change label_text to fit this list");
  });

  test("without a list the prompt is the plain one", async () => {
    const api = stubApi([GOOD]);
    await ilmuVision({ apiKey: KEY, fetch: api.fetch }).read("expiry", PHOTO);
    expect(api.calls[0]!.body.messages[0].content[0].text).not.toContain("This Delivery should hold");
  });
});

describe("the ILMU Vision adapter", () => {
  test("sends the photo to ILMU chat completions in JSON mode, as the ILMU docs describe", async () => {
    const api = stubApi([GOOD]);
    await ilmuVision({ apiKey: KEY, fetch: api.fetch }).read("expiry", PHOTO);

    const call = api.calls[0]!;
    expect(call.url).toBe("https://api.ilmu.ai/v1/chat/completions");
    expect(call.headers.Authorization).toBe(`Bearer ${KEY}`);
    expect(call.body.model).toBe("ilmu-mini-v3.3");
    expect(call.body.response_format).toEqual({ type: "json_object" });
    const [text, image] = call.body.messages[0].content;
    expect(text.type).toBe("text");
    expect(text.text).toMatch(/JSON/);
    expect(image).toEqual({ type: "image_url", image_url: { url: PHOTO.dataUri, detail: "auto" } });
  });

  test("a good reply becomes a reading", async () => {
    const api = stubApi(["```json\n" + GOOD + "\n```"]);
    const result = await ilmuVision({ apiKey: KEY, fetch: api.fetch }).read("expiry", PHOTO);
    expect(result).toEqual({ ok: true, reading: { product: "Cream", expiryDate: "2026-12-15", dateTextSeen: "EXP 15/12/2026", legible: true } });
  });

  test("a reply that cannot be understood is asked for once more, then refused", async () => {
    const twice = stubApi(["I think it is fine", "still not JSON"]);
    expect((await ilmuVision({ apiKey: KEY, fetch: twice.fetch }).read("expiry", PHOTO)).ok).toBe(false);
    expect(twice.calls).toHaveLength(2);

    const recovers = stubApi(["I think it is fine", GOOD]);
    expect((await ilmuVision({ apiKey: KEY, fetch: recovers.fetch }).read("expiry", PHOTO)).ok).toBe(true);
  });

  test("an API failure is a refusal that never shows the key", async () => {
    const api = stubApi([{ status: 500 }]);
    const result = await ilmuVision({ apiKey: KEY, fetch: api.fetch }).read("expiry", PHOTO);
    expect(result).toEqual({ ok: false, reason: "ILMU API answered 500" });
    expect(JSON.stringify(result)).not.toContain("SECRET");
  });

  test("a photo without image data is refused without calling the API", async () => {
    const api = stubApi([GOOD]);
    const result = await ilmuVision({ apiKey: KEY, fetch: api.fetch }).read("expiry", { ref: "label.jpg" });
    expect(result.ok).toBe(false);
    expect(api.calls).toHaveLength(0);
  });

  test("the model can be changed", async () => {
    const api = stubApi([GOOD]);
    await ilmuVision({ apiKey: KEY, model: "ilmu-v3.1", fetch: api.fetch }).read("expiry", PHOTO);
    expect(api.calls[0]!.body.model).toBe("ilmu-v3.1");
  });
});

describe("when ILMU cannot be reached (review 2026-11-29, B9)", () => {
  test("a network failure is a refusal, so a person looks, not a crash", async () => {
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as typeof fetch;
    const result = await ilmuVision({ apiKey: KEY, fetch: down }).read("expiry", PHOTO);
    expect(result).toEqual({ ok: false, reason: "ILMU could not be reached" });
  });

  test("an HTML error page with status 200 is a refusal", async () => {
    const html = (async () => new Response("<html>502 Bad Gateway</html>", { status: 200 })) as typeof fetch;
    const result = await ilmuVision({ apiKey: KEY, fetch: html }).read("expiry", PHOTO);
    expect(result.ok).toBe(false);
  });

  test("ILMU that never answers is given up on after the time limit", async () => {
    const hangs = ((_url: string, init?: RequestInit) =>
      new Promise((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal!.reason));
      })) as typeof fetch;
    const started = Date.now();
    const result = await ilmuVision({ apiKey: KEY, fetch: hangs, timeoutMs: 50 }).read("expiry", PHOTO);
    expect(result).toEqual({ ok: false, reason: "ILMU did not answer within 0.05 s" });
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

describe("choosing the adapter from the environment", () => {
  const fallback = mockVision({});

  test("without ILMU_API_KEY the mock is used, and says so", () => {
    const chosen = visionFromEnv({}, fallback);
    expect(chosen.using).toBe("mock");
    expect(chosen.vision).toBe(fallback);
    expect(chosen.note).toMatch(/ILMU_API_KEY is not set/);
  });

  test("with ILMU_API_KEY the real adapter is used and the note does not contain the key", () => {
    const chosen = visionFromEnv({ ILMU_API_KEY: KEY, ILMU_VISION_MODEL: "ilmu-v3.1" }, fallback);
    expect(chosen.using).toBe("ilmu");
    expect(chosen.note).toContain("ilmu-v3.1");
    expect(chosen.note).not.toContain("SECRET");
  });
});
