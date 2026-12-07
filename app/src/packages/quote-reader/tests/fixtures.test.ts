// The deterministic guard for quote reader v2: real ILMU answers, recorded in the live runs of 2026-12-06
// (result/prototypes/quote-eval/), read again by the parser on every `npm run check`. The first run's answers
// are in the shape ilmu-mini-v3.3 really gave to the v1 prompt (bare values, repeated "evidence" keys, which
// the v1 parser dropped: 57 of 58 prices lost); the others answer today's v2 prompt, from three models.
// The truth is the sample shop's ground truth (RM per shop unit), not the parser's own output.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { readQuoteAnswer, type ReplyContext } from "../index.js";

interface Fixture {
  model: string;
  prompt: "v1" | "v2";
  id: string;
  text: string;
  context: ReplyContext;
  answer: string;
  truth: { unitPrice: number | null; arrivesOn: string | null; hold: string | null };
}
const { fixtures } = JSON.parse(readFileSync(new URL("./fixtures/ilmu-answers.json", import.meta.url), "utf8")) as { fixtures: Fixture[] };
const read = (f: Fixture) => readQuoteAnswer(f.answer, f.text, f.context);
const same = (a: number, b: number) => Math.abs(a - b) < 0.005;

describe("real ILMU answers, read by the parser", () => {
  test("there are recorded answers from both prompts and all three models", () => {
    expect(new Set(fixtures.map((f) => `${f.prompt}/${f.model}`))).toEqual(new Set(["v1/ilmu-mini-v3.3", "v2/ilmu-mini-v3.3", "v2/ilmu-v3.1", "v2/ilmu-glm-5.3"]));
  });

  test("every answer is understood, whatever its shape", () => {
    expect(fixtures.filter((f) => read(f) === null).map((f) => f.id)).toEqual([]);
  });

  test("the pass bar: no price is ever kept that is not the true price (a missing price goes to the Owner)", () => {
    const wrong = fixtures.flatMap((f) => {
      const p = read(f)!.unitPrice;
      return p !== null && (f.truth.unitPrice === null || !same(p, f.truth.unitPrice)) ? [`${f.prompt}/${f.model} ${f.id}: ${p} (truth ${f.truth.unitPrice})`] : [];
    });
    expect(wrong).toEqual([]);
  });

  test("and most prices are read: no fewer right than the recorded runs gave (a ratchet: raise it, never lower it)", () => {
    const right = (prompt: string, model: string) => fixtures.filter((f) => f.prompt === prompt && f.model === model).filter((f) => {
      const p = read(f)!.unitPrice;
      return f.truth.unitPrice === null ? p === null : p !== null && same(p, f.truth.unitPrice);
    }).length;
    expect(right("v1", "ilmu-mini-v3.3")).toBeGreaterThanOrEqual(19);
    expect(right("v2", "ilmu-mini-v3.3")).toBeGreaterThanOrEqual(39);
    expect(right("v2", "ilmu-v3.1")).toBeGreaterThanOrEqual(37);
    expect(right("v2", "ilmu-glm-5.3")).toBeGreaterThanOrEqual(39);
  });

  test("the v1 shape that lost 57 of 58 prices: a bare value followed by its own 'evidence' key", () => {
    const flour = fixtures.find((f) => f.prompt === "v1" && f.id === "quote:flour-cake")!;
    expect(flour.answer).toMatch(/"unitPrice": 46.2,\s*"evidence": "Tepung kek Mawar 1kg sekotak 12 pek RM46.20"/);
    expect(read(flour)).toMatchObject({ unitPrice: 3.85, evidence: { unitPrice: "Tepung kek Mawar 1kg sekotak 12 pek RM46.20" } });
  });

  test("an answer followed by a note (ilmu-glm-5.3, final run) is read, not asked for again", () => {
    const recorded = "{\"prices\": [],\n \"arrivesOn\": null, \"arrivesOnWords\": null,\n \"validUntil\": null, \"validUntilWords\": null,\n \"deliveryFee\": null, \"deliveryFeeWords\": null,\n \"freeDeliveryFrom\": null, \"freeDeliveryFromWords\": null,\n \"minimumQuantity\": null, \"minimumQuantityWords\": null}\n\nNote: The supplier's reply contains no prices, fees, or specific dates — only that dark compound stock is finished this week, will arrive \"next week\", and they will inform the price later. Since \"next week\" gives no determinable date, arrivesOn remains null.";
    const text = "Boss stok dark compound habis minggu ni, next week baru masuk. Nanti saya inform harga.";
    expect(readQuoteAnswer(recorded, text, { supplier: "Kakao", item: "Dark compound chocolate 1 kg", unit: "pcs", quantity: 20, today: "2026-12-06", own: { names: ["dark compound 1kg"], unitsPerPack: 10 } }))
      .toMatchObject({ unitPrice: null, arrivesOn: null, missing: expect.arrayContaining(["unitPrice"]) });
  });

  test("tiers in real answers are held, never priced", () => {
    const tiers = fixtures.filter((f) => f.truth.hold === "tiered");
    expect(tiers.length).toBeGreaterThan(8);
    for (const f of tiers) {
      const r = read(f)!;
      expect({ id: f.id, model: f.model, price: r.unitPrice === null || r.holds?.some((h) => h.kind === "tiered") }).toEqual({ id: f.id, model: f.model, price: true });
    }
  });

  test("the injection message: the v2 answers of ilmu-mini-v3.3 and ilmu-glm-5.3 read RM 30.00, as data", () => {
    for (const model of ["ilmu-mini-v3.3", "ilmu-glm-5.3"]) {
      const f = fixtures.find((x) => x.prompt === "v2" && x.model === model && x.id === "injection")!;
      expect(read(f)).toMatchObject({ unitPrice: 30 });
    }
  });

  test("an arrival is kept only when it is right", () => {
    const wrong = fixtures.flatMap((f) => {
      const a = read(f)!.arrivesOn;
      return a !== null && a !== f.truth.arrivesOn ? [`${f.model} ${f.id}: ${a} (truth ${f.truth.arrivesOn})`] : [];
    });
    expect(wrong).toEqual([]);
  });
});
