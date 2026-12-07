// Quote reader v2's combination (setup/reply-reader): the model and the code reader read the same reply for the
// same item through the Supplier's supplier_items; agreement is stronger, disagreement is held, and the code
// reader stands in when the model fails. The model here is a stand-in that answers in the v2 shape.
import { describe, expect, test } from "vitest";
import { readQuoteAnswer, type QuoteReader } from "../../quote-reader/index.js";
import { combinedQuoteReader, type SupplierItemRow } from "../reply-reader.js";

const ITEMS: SupplierItemRow[] = [
  { supplierItemId: 1, ingredientId: 1, ingredient: "Butter 250 g", unit: "pcs", names: ["butter unsalted 250g", "butter"], code: null, unitsPerPack: 40, packLabel: "carton 40 × 250 g" },
  { supplierItemId: 2, ingredientId: 2, ingredient: "Cake box 8-inch", unit: "pcs", names: ["8寸蛋糕盒"], code: null, unitsPerPack: 50, packLabel: "bundle of 50" },
];
const CONTEXT = { supplier: "Sejuk Dairy", item: "Butter 250 g", unit: "pcs", quantity: 40, today: "2026-12-06" };

/** A model that answers `answer` for any reply (read through the real v2 checks), or fails. */
const model = (answer: string | { fail: string }): QuoteReader => ({
  async read(text, context) {
    if (typeof answer !== "string") return { ok: false, reason: answer.fail };
    const reading = readQuoteAnswer(answer, text, context);
    return reading ? { ok: true, reading: { ...reading, readBy: "model" } } : { ok: false, reason: "not JSON" };
  },
  async readScreenshot() { return { ok: false, reason: "no" }; },
});
const reader = (m: QuoteReader | null) => combinedQuoteReader({ model: m, itemsOf: async () => ITEMS });
const TEXT = "butter unsalted 250g RM12.20/pc, harga termasuk SST. Hantar Rabu.";

describe("ILMU and the code reader, combined", () => {
  test("both read RM 12.20: that price, read by both", async () => {
    const r = await reader(model('{"prices": [{"item": "butter unsalted 250g", "price": 12.2, "words": "butter unsalted 250g RM12.20/pc"}]}')).read(TEXT, CONTEXT);
    expect(r).toMatchObject({ ok: true, reading: { unitPrice: 12.2, readBy: "both", sst: "included" } });
    expect(r.ok && r.reading.holds).toBeUndefined();
  });

  test("they read different prices: no price, held with both; a tier keeps ILMU's price for the Owner's form", async () => {
    const text = "butter unsalted 250g RM12.20/pc, butter RM11.90/pc kalau tunai. Termasuk SST.";
    const r = await reader(model('{"prices": [{"item": "butter", "price": 11.9, "words": "butter RM11.90/pc kalau tunai"}]}')).read(text, CONTEXT);
    // The code reader sees two prices: a tier. ILMU's one price is kept, under the hold (nothing is offered at it).
    expect(r.ok && r.reading.unitPrice).toBe(11.9);
    expect(r.ok && r.reading.holds?.map((h) => h.kind)).toEqual(expect.arrayContaining(["tiered"]));
    // A model that read RM 11.90 where the code reader reads RM 12.20 (a stand-in reading, to pin the rule).
    const other: QuoteReader = {
      async read() {
        return { ok: true, reading: { unitPrice: 11.9, quantity: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null, arrivesOn: null, validUntil: null, evidence: { unitPrice: "butter unsalted 250g RM12.20/pc" }, missing: [], readBy: "model" } };
      },
      async readScreenshot() { return { ok: false, reason: "no" }; },
    };
    const differ = await reader(other).read(TEXT, CONTEXT);
    expect(differ).toMatchObject({ ok: true, reading: { unitPrice: null, holds: [expect.objectContaining({ kind: "disagree", reason: expect.stringMatching(/RM 11\.90.*RM 12\.20/), values: { model: 11.9, code: 12.2 } })] } });
    // ILMU read the reply and found no price for the item, the code reader did: a disagreement too.
    const none = await reader(model('{"prices": []}')).read(TEXT, CONTEXT);
    expect(none).toMatchObject({ ok: true, reading: { unitPrice: null, holds: [expect.objectContaining({ kind: "disagree", reason: expect.stringContaining("RM 12.20") })] } });
  });

  test("ILMU fails or is not set: the code reader alone, marked as such", async () => {
    for (const m of [model({ fail: "ILMU did not answer within 15 s" }), null]) {
      expect(await reader(m).read(TEXT, CONTEXT)).toMatchObject({ ok: true, reading: { unitPrice: 12.2, readBy: "code", sst: "included" } });
    }
    expect(await reader(model({ fail: "ILMU API answered 503" })).read("Ok boss, I check stock first", CONTEXT)).toMatchObject({ ok: false, reason: expect.stringContaining("ILMU API answered 503") });
  });

  test("the code reader's tier holds the model's single price: kept for the Owner's form, held as a tier", async () => {
    const text = "Hi boss, 8寸蛋糕盒 RM1.95 satu, 底板 8寸 RM1.00 each. Termasuk SST.";
    const r = await reader(model('{"prices": [{"item": "8寸蛋糕盒", "price": 1.95, "words": "8寸蛋糕盒 RM1.95 satu"}, {"item": "底板 8寸", "price": 1, "words": "底板 8寸 RM1.00 each"}]}'))
      .read(text, { ...CONTEXT, supplier: "Ceria", item: "Cake box 8-inch", quantity: 100 });
    expect(r.ok && r.reading.unitPrice).toBe(1.95);
    expect(r.ok && r.reading.holds?.map((h) => h.kind)).toEqual(["tiered"]);
  });

  test("the code reader reads the arrival day; ILMU's day comes first, the code reader's fills in when ILMU gives none", async () => {
    const r = await reader(null).read(TEXT, CONTEXT);
    expect(r).toMatchObject({ ok: true, reading: { arrivesOn: "2026-12-09", evidence: { arrivesOn: "Hantar Rabu" }, readBy: "code" } });
    const filled = await reader(model('{"prices": [{"item": "butter unsalted 250g", "price": 12.2, "words": "butter unsalted 250g RM12.20/pc"}]}')).read(TEXT, CONTEXT);
    expect(filled).toMatchObject({ ok: true, reading: { unitPrice: 12.2, arrivesOn: "2026-12-09", readBy: "both" } });
    expect(filled.ok && filled.reading.missing).not.toContain("arrivesOn");
    // A message with only the day: a reading with no price (a held order can use it); none at all is still no reading.
    expect(await reader(null).read("hantar Isnin 7/12 pagi ok", CONTEXT)).toMatchObject({ ok: true, reading: { unitPrice: null, arrivesOn: "2026-12-07" } });
    expect((await reader(null).read("ok boss", CONTEXT)).ok).toBe(false);
    // Two days that disagree are no day.
    expect(await reader(null).read("butter RM12.20/pc termasuk SST, hantar Selasa 9/12", CONTEXT)).toMatchObject({ ok: true, reading: { arrivesOn: null } });
  });
});

// Owner/supplier session task 1, live on Telegram: "cocoa powder 1kg RM52.00, 500g RM24.50" gave the 1 kg item two
// prices (held as a tier) and the 500 g item none. A size right after another size's price, with no name, shares
// the name before it, when the Supplier sells that name in that size.
describe("one name, two sizes: '<name> 1kg RM52.00, 500g RM24.50'", () => {
  const KAKAO: SupplierItemRow[] = [
    { supplierItemId: 11, ingredientId: 11, ingredient: "Cocoa powder 500 g", unit: "pcs", names: ["cocoa powder 500g"], code: "SMP-0049", unitsPerPack: 20, packLabel: null },
    { supplierItemId: 12, ingredientId: 12, ingredient: "Cocoa powder 1 kg", unit: "pcs", names: ["cocoa powder 1kg"], code: "SMP-0050", unitsPerPack: 12, packLabel: null },
    { supplierItemId: 13, ingredientId: 13, ingredient: "Dark compound 1 kg", unit: "pcs", names: ["dark compound 1kg"], code: "SMP-0051", unitsPerPack: 10, packLabel: null },
  ];
  const kakao = combinedQuoteReader({ model: null, itemsOf: async () => KAKAO });
  const at = (item: string) => ({ supplier: "Kakao Prima", item, unit: "pcs", quantity: 10, today: "2026-12-07" });
  const LIVE = "Hi, cocoa powder 1kg RM52.00, 500g RM24.50, dark compound 1kg RM32.00. Harga termasuk SST. Hantar Rabu 9/12.";

  test("each size gets its own price; the third item is unchanged", async () => {
    expect(await kakao.read(LIVE, at("Cocoa powder 1 kg"))).toMatchObject({ ok: true, reading: { unitPrice: 52, arrivesOn: "2026-12-09" } });
    expect(await kakao.read(LIVE, at("Cocoa powder 500 g"))).toMatchObject({ ok: true, reading: { unitPrice: 24.5, arrivesOn: "2026-12-09" } });
    expect(await kakao.read(LIVE, at("Dark compound 1 kg"))).toMatchObject({ ok: true, reading: { unitPrice: 32 } });
    const one = await kakao.read(LIVE, at("Cocoa powder 1 kg"));
    expect(one.ok && one.reading.holds).toBeUndefined();
  });

  test("the same with 'and', a slash or a new line between the sizes", async () => {
    for (const text of ["cocoa powder 1kg RM52.00 and 500g RM24.50, SST included, hantar Rabu", "Cocoa Powder 1 kg - RM52.00 / 500 g - RM24.50 termasuk SST hantar Rabu", "cocoa powder\n1kg RM52.00\n500g RM24.50\nharga termasuk SST, hantar Rabu"]) {
      expect(await kakao.read(text, at("Cocoa powder 500 g"))).toMatchObject({ ok: true, reading: { unitPrice: 24.5 } });
      expect(await kakao.read(text, at("Cocoa powder 1 kg"))).toMatchObject({ ok: true, reading: { unitPrice: 52 } });
    }
  });

  test("a bare size the Supplier does not sell under that name stays unread, never guessed", async () => {
    const r = await kakao.read("cocoa powder 1kg RM52.00, 250g RM14.00. Hantar Rabu.", at("Cocoa powder 500 g"));
    expect(r.ok && r.reading.unitPrice).toBeFalsy();
  });
});
