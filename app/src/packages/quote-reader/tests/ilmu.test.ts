// The ILMU adapter for Supplier replies, against a fake fetch: what it sends, and how it fails.
import { describe, expect, test } from "vitest";
import { ilmuQuoteReader, quoteReaderFromEnv } from "../ilmu.js";
import { sampleQuoteReader } from "../mock.js";

const KEY = "sk-test-secret-123";
const TEXT = "Hi boss, butter 250g RM9.60/pcs for 12. Can send Tuesday morning.";
const CONTEXT = { supplier: "Penang Baking Supply", item: "Dairy Segar Unsalted Butter 250 g", unit: "pcs", quantity: 12, today: "2026-11-30" };

function fakeFetch(answers: (string | number)[]) {
  const calls: { url: string; init: RequestInit }[] = [];
  const send = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    const next = answers[Math.min(calls.length - 1, answers.length - 1)]!;
    if (typeof next === "number") return new Response("upstream error", { status: next });
    return new Response(JSON.stringify({ choices: [{ message: { content: next } }] }), { status: 200 });
  }) as unknown as typeof fetch;
  return { send, calls };
}

const GOOD = JSON.stringify({
  unitPrice: { value: 9.6, evidence: "RM9.60/pcs" },
  quantity: { value: 12, evidence: "for 12" },
  arrivesOn: { value: "2026-12-01", evidence: "Can send Tuesday morning" },
});

describe("reading a Supplier's reply with ILMU", () => {
  test("asks the chat model for JSON about this item and order, and returns the backed values", async () => {
    const { send, calls } = fakeFetch([GOOD]);
    const result = await ilmuQuoteReader({ apiKey: KEY, fetch: send }).read(TEXT, CONTEXT);
    expect(result).toMatchObject({ ok: true, reading: { unitPrice: 9.6, quantity: 12, arrivesOn: "2026-12-01" } });

    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://api.ilmu.ai/v1/chat/completions");
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${KEY}`);
    const body = JSON.parse(String(calls[0]!.init.body));
    expect(body).toMatchObject({ model: "ilmu-mini-v3.3", response_format: { type: "json_object" } });
    const prompt = body.messages.map((m: { content: string }) => m.content).join("\n");
    for (const fact of [TEXT, "Dairy Segar Unsalted Butter 250 g", "12 pcs", "2026-11-30", "Penang Baking Supply"]) expect(prompt).toContain(fact);
  });

  test("an answer it cannot understand is asked for once more, then the reply stays with the Owner", async () => {
    const { send, calls } = fakeFetch(["not json", "still not json"]);
    const result = await ilmuQuoteReader({ apiKey: KEY, fetch: send }).read(TEXT, CONTEXT);
    expect(result).toEqual({ ok: false, reason: "ILMU's answer could not be understood twice: read it yourself" });
    expect(calls).toHaveLength(2);
  });

  test("an API error is a refusal that never shows the key", async () => {
    const { send } = fakeFetch([500]);
    const result = await ilmuQuoteReader({ apiKey: KEY, fetch: send }).read(TEXT, CONTEXT);
    expect(result).toEqual({ ok: false, reason: "ILMU API answered 500" });
    expect(JSON.stringify(result)).not.toContain(KEY);
  });

  test("a WhatsApp screenshot: ILMU vision copies the message text first, then the text is read and checked as usual", async () => {
    const { send, calls } = fakeFetch([JSON.stringify({ text: TEXT }), GOOD]);
    const result = await ilmuQuoteReader({ apiKey: KEY, fetch: send }).readScreenshot("data:image/png;base64,AAAA", CONTEXT);
    expect(result).toMatchObject({ ok: true, text: TEXT, reading: { unitPrice: 9.6, arrivesOn: "2026-12-01" } });
    expect(calls).toHaveLength(2);
    const first = JSON.parse(String(calls[0]!.init.body));
    expect(JSON.stringify(first.messages)).toContain("data:image/png;base64,AAAA");
  });

  test("a screenshot with no readable message stays with the Owner", async () => {
    const { send } = fakeFetch([JSON.stringify({ text: "" })]);
    expect(await ilmuQuoteReader({ apiKey: KEY, fetch: send }).readScreenshot("data:image/png;base64,AAAA", CONTEXT)).toEqual({
      ok: false, reason: "ILMU found no message text in the screenshot: paste the text instead",
    });
    expect(await sampleQuoteReader({}).readScreenshot("data:image/png;base64,AAAA", CONTEXT)).toEqual({
      ok: false, reason: "Reading screenshots needs ILMU_API_KEY: paste the text instead",
    });
  });

  test("without ILMU_API_KEY the sample reader is used, and says so", () => {
    const fallback = sampleQuoteReader({});
    expect(quoteReaderFromEnv({}, fallback)).toMatchObject({ reader: fallback, using: "sample" });
    expect(quoteReaderFromEnv({ ILMU_API_KEY: KEY }, fallback).using).toBe("ilmu");
  });

  test("the sample reader answers the replies it knows, and leaves any other text to the Owner", async () => {
    const reader = sampleQuoteReader({ [TEXT]: GOOD });
    expect(await reader.read(TEXT, CONTEXT)).toMatchObject({ ok: true, reading: { unitPrice: 9.6 } });
    expect(await reader.read("Boss, call me", CONTEXT)).toEqual({ ok: false, reason: "The built-in reader only knows its own example replies: read this one yourself" });
  });
});
