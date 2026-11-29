import { describe, expect, it } from "vitest";
import { FALLBACK_ERROR, wordsFor } from "./errors";

describe("errors shown to people (review r3 nit 1)", () => {
  it("keeps a screen rule's sentence", () => {
    expect(wordsFor(new Error("Pick a reason for throwing it away"))).toBe("Pick a reason for throwing it away");
  });

  it("never shows the database talking", () => {
    for (const raw of [
      'new row for relation "stock_movements" violates check constraint "stock_movements_sign"',
      "numeric field overflow",
      'date/time field value out of range: "2026-02-31"',
      'permission denied for table purchase_orders',
    ]) {
      expect(wordsFor(new Error(raw))).toBe(FALLBACK_ERROR);
    }
    expect(wordsFor("not an error")).toBe(FALLBACK_ERROR);
  });
});
