// The cart never holds more of a line than one order may take (review 2026-12-07 r2: the cart's + went to 23 and the
// order was refused only at "Place order"). Items and sets: the shop's per-item limit, at most 20; kits: 20.
import { describe, expect, it } from "vitest";
import { capCart, lineMost } from "./cart";

describe("the cart's limits", () => {
  it("is the shop's own limit for one item, never above 20", () => {
    expect(lineMost(5)).toBe(5);
    expect(lineMost(20)).toBe(20);
    expect(lineMost(999)).toBe(20);
  });

  it("brings every line down to what one order may take", () => {
    const cart = capCart({ items: [{ productId: 1, quantity: 23 }, { productId: 2, quantity: 3 }], sets: [{ setId: 4, quantity: 50 }], kits: [{ kitId: 7, quantity: 30, without: [9] }] }, 20);
    expect(cart).toEqual({ items: [{ productId: 1, quantity: 20 }, { productId: 2, quantity: 3 }], sets: [{ setId: 4, quantity: 20 }], kits: [{ kitId: 7, quantity: 20, without: [9] }] });
    expect(capCart({ items: [{ productId: 1, quantity: 8 }], sets: [] }, 5).items).toEqual([{ productId: 1, quantity: 5 }]);
  });
});
