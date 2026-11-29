import { describe, expect, test } from "vitest";
import { repriceOrder } from "../index.js";

describe("repricing a draft order after the Owner edits quantities (S9)", () => {
  test("changing a quantity changes the line total and the order total", () => {
    // suggested: 50 kg flour × RM 3.20 = RM 160.00; 6 kg butter × RM 28.50 = RM 171.00; total RM 331.00
    expect(
      repriceOrder([
        { orderQuantity: 50, unitPrice: 3.2 },
        { orderQuantity: 6, unitPrice: 28.5 },
      ]),
    ).toEqual({ lineTotals: [160, 171], total: 331 });

    // the Owner takes 1 bag of flour instead of 2: 25 kg × RM 3.20 = RM 80.00; total 80.00 + 171.00 = RM 251.00
    expect(
      repriceOrder([
        { orderQuantity: 25, unitPrice: 3.2 },
        { orderQuantity: 6, unitPrice: 28.5 },
      ]),
    ).toEqual({ lineTotals: [80, 171], total: 251 });
  });

  test("a line without a price has no line total and makes the order total null", () => {
    // 25 kg × RM 3.20 = RM 80.00; 60 eggs at an unknown price → no total
    expect(
      repriceOrder([
        { orderQuantity: 25, unitPrice: 3.2 },
        { orderQuantity: 60, unitPrice: null },
      ]),
    ).toEqual({ lineTotals: [80, null], total: null });
  });

  test("float noise never shows in money", () => {
    // 3 × RM 0.10 = RM 0.30 (not 0.30000000000000004); 1 × RM 0.60 = RM 0.60; total RM 0.90 (not 0.8999999999999999)
    expect(
      repriceOrder([
        { orderQuantity: 3, unitPrice: 0.1 },
        { orderQuantity: 1, unitPrice: 0.6 },
      ]),
    ).toEqual({ lineTotals: [0.3, 0.6], total: 0.9 });
  });

  test("money is rounded to 2 decimals, half a sen up", () => {
    // 3 kg × RM 1.335 = RM 4.005 → RM 4.01; 7 kg × RM 0.333 = RM 2.331 → RM 2.33; total 4.01 + 2.33 = RM 6.34
    expect(
      repriceOrder([
        { orderQuantity: 3, unitPrice: 1.335 },
        { orderQuantity: 7, unitPrice: 0.333 },
      ]),
    ).toEqual({ lineTotals: [4.01, 2.33], total: 6.34 });
  });

  test("a quantity edited down to zero costs nothing", () => {
    // 0 kg × RM 3.20 = RM 0.00; 6 kg × RM 28.50 = RM 171.00; total RM 171.00
    expect(
      repriceOrder([
        { orderQuantity: 0, unitPrice: 3.2 },
        { orderQuantity: 6, unitPrice: 28.5 },
      ]),
    ).toEqual({ lineTotals: [0, 171], total: 171 });
  });

  test("an order with no lines totals zero", () => {
    expect(repriceOrder([])).toEqual({ lineTotals: [], total: 0 });
  });
});
