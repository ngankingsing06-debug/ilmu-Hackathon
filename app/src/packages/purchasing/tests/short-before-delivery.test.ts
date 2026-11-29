// Review 2026-11-29 (B16): an order delivered at 09:10 does not feed the 06:30 bake of the same day.
import { describe, expect, test } from "vitest";
import { shortBeforeDelivery } from "../index.js";

describe("shortBeforeDelivery: what stock cannot cover until the order arrives", () => {
  test("butter for tomorrow's 06:30 bake: 3.545 kg needed, 0.975 kg on hand -> 2.57 kg short", () => {
    const short = shortBeforeDelivery(
      [{ ingredient: "Butter", remaining: 0.975, expiryDate: null }],
      [{ date: "2026-12-01", ingredient: "Butter", quantity: 3.545 }],
      { from: "2026-12-01", deliverOn: "2026-12-01" },
    );
    expect(short).toEqual([{ ingredient: "Butter", short: 2.57, firstShortOn: "2026-12-01" }]);
  });

  test("a lot that expires before a bake day does not cover it; enough stock means no warning", () => {
    const lots = [
      { ingredient: "Cream", remaining: 5, expiryDate: "2026-11-30" },
      { ingredient: "Flour", remaining: 50, expiryDate: null },
    ];
    const needs = [
      { date: "2026-12-01", ingredient: "Cream", quantity: 2 },
      { date: "2026-12-01", ingredient: "Flour", quantity: 10 },
    ];
    expect(shortBeforeDelivery(lots, needs, { from: "2026-12-01", deliverOn: "2026-12-01" })).toEqual([
      { ingredient: "Cream", short: 2, firstShortOn: "2026-12-01" },
    ]);
  });

  test("bake days after the delivery day are covered by the order, not warned about", () => {
    const short = shortBeforeDelivery(
      [{ ingredient: "Butter", remaining: 1, expiryDate: null }],
      [
        { date: "2026-12-01", ingredient: "Butter", quantity: 1 },
        { date: "2026-12-02", ingredient: "Butter", quantity: 3 },
      ],
      { from: "2026-12-01", deliverOn: "2026-12-01" },
    );
    expect(short).toEqual([]);
  });
});
