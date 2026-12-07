// Build review round 1 nit: one Supplier is "1 Supplier", never "1 Suppliers". Round 2 nit: "asked 6 Suppliers for
// 280 × butter" in one Supplier's conversation read as if 280 were split between them: the note says what this
// Supplier was asked for, and how many others were asked too.
import { describe, expect, it } from "vitest";
import { holdWords, noteWords } from "./ready-to-order";

const asked = (suppliers: number) => ({ id: 1, at: "2026-12-04T01:02:00.000Z", kind: "asked" as const, detail: { suppliers, items: [{ quantity: 24, item: "Butter 250 g" }] }, afterMessageId: 0 });

describe("counting Suppliers", () => {
  it("says what this Supplier was asked for, then 1 other Supplier and 5 other Suppliers", () => {
    expect(noteWords(asked(1), "en", "code")).toMatch(/asked them to quote 24 × Butter 250 g$/);
    expect(noteWords(asked(2), "en", "code")).toMatch(/asked them to quote 24 × Butter 250 g · 1 other Supplier was asked too$/);
    expect(noteWords(asked(6), "en", "code")).toMatch(/asked them to quote 24 × Butter 250 g · 5 other Suppliers were asked too$/);
    expect(noteWords(asked(6), "zh", "code")).toContain("另外 5 家供应商");
  });

  it("the 12-hour reminder is a note of its own", () => {
    expect(noteWords({ id: 2, at: "2026-12-04T13:02:00.000Z", kind: "chased", detail: {}, afterMessageId: 3 }, "en", "code")).toMatch(/no reply for 12 hours → reminded them once$/);
  });
});

describe("every hold has words in the Owner's language", () => {
  const item = "Butter 250 g";
  it.each([
    [{ kind: "tiered", reason: "x", values: { item, price: 11.8, words: "RM11.80/pc for 40pcs and above" } }, "Butter 250 g: their price depends on the quantity (RM11.80/pc for 40pcs and above). Check it is the price for your order."],
    [{ kind: "tiered", reason: "x", values: { item } }, "Butter 250 g: their price depends on the quantity. Check it is the price for your order."],
    [{ kind: "pack", reason: "x", values: { item, price: 470, words: "butter ctn 12 RM470" } }, "Butter 250 g: the pack in their reply does not match your list (butter ctn 12 RM470). Check the price per unit."],
    [{ kind: "sst", reason: "x", values: { item, price: 8.7 } }, "Butter 250 g: their reply does not say if RM 8.70 includes SST. Ordering at this price confirms it for their later replies."],
    [{ kind: "disagree", reason: "x", values: { item, model: 8.7, code: 8.9 } }, "Butter 250 g: ILMU read RM 8.70, Stockvia's own reader RM 8.90. Check their reply."],
    [{ kind: "disagree", reason: "x", values: { item, code: 8.9 } }, "Butter 250 g: Stockvia's own reader read RM 8.90, ILMU found no price. Check their reply."],
  ])("%o", (hold, words) => {
    expect(holdWords(hold, "en")).toBe(words);
    // Not the English reason in the other languages.
    expect(holdWords(hold, "zh")).not.toBe(words);
    expect(holdWords(hold, "ms")).not.toBe(words);
  });
});
