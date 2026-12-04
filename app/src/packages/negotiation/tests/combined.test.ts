// Asking for free delivery or a discount on one Supplier's whole order (grilling Q39, design review N6),
// decided by code: when to ask, and whether their answer is taken.
import { describe, expect, test } from "vitest";
import { combinedOrderAsk, decideCombinedReply } from "../index.js";

describe("when to ask about the whole order", () => {
  test("short of free delivery by RM 30 or less: ask for free delivery", () => {
    expect(combinedOrderAsk({ goods: 128, deliveryFee: 15, freeDeliveryFrom: 150 })).toEqual({ kind: "free_delivery", short: 22 });
  });
  test("short by more than RM 30 and under RM 300: no ask", () => {
    expect(combinedOrderAsk({ goods: 110, deliveryFee: 15, freeDeliveryFrom: 150 })).toBeNull();
  });
  test("a delivery fee on an order of RM 300 or more: ask for free delivery", () => {
    expect(combinedOrderAsk({ goods: 320, deliveryFee: 20, freeDeliveryFrom: null })).toEqual({ kind: "free_delivery", short: null });
  });
  test("free delivery already and RM 300 or more: ask for a discount", () => {
    expect(combinedOrderAsk({ goods: 314.8, deliveryFee: 0, freeDeliveryFrom: 150 })).toEqual({ kind: "discount", short: null });
  });
  test("free delivery and under RM 300: no ask", () => {
    expect(combinedOrderAsk({ goods: 196, deliveryFee: 0, freeDeliveryFrom: 150 })).toBeNull();
  });
});

describe("their answer", () => {
  const order = { goods: 314.8, deliveryFee: 0, total: 314.8 };
  test("a lower total within the order limit is taken", () => {
    expect(decideCombinedReply({ ask: "discount", order, offered: { deliveryFee: null, total: 300 }, maxOrderTotal: 600 })).toEqual({ kind: "accept", total: 300 });
  });
  test("no lower total goes to the Owner", () => {
    expect(decideCombinedReply({ ask: "discount", order, offered: { deliveryFee: null, total: 314.8 }, maxOrderTotal: 600 }))
      .toEqual({ kind: "ask_owner", reason: "RM 314.80 is not less than the order's RM 314.80" });
    expect(decideCombinedReply({ ask: "discount", order, offered: { deliveryFee: null, total: null }, maxOrderTotal: 600 }))
      .toEqual({ kind: "ask_owner", reason: "The reply gives no new total for the order" });
  });
  test("free delivery offered is taken; a fee goes to the Owner", () => {
    const withFee = { goods: 128, deliveryFee: 15, total: 143 };
    expect(decideCombinedReply({ ask: "free_delivery", order: withFee, offered: { deliveryFee: 0, total: null }, maxOrderTotal: 600 })).toEqual({ kind: "accept", total: 128 });
    expect(decideCombinedReply({ ask: "free_delivery", order: withFee, offered: { deliveryFee: 15, total: null }, maxOrderTotal: 600 }))
      .toEqual({ kind: "ask_owner", reason: "The reply does not give free delivery" });
  });
  test("over the order limit goes to the Owner", () => {
    expect(decideCombinedReply({ ask: "discount", order: { goods: 700, deliveryFee: 0, total: 700 }, offered: { deliveryFee: null, total: 650 }, maxOrderTotal: 600 }))
      .toEqual({ kind: "ask_owner", reason: "RM 650.00 is over your limit of RM 600.00 for one order" });
  });
  test("a total more than 15% below the order goes to the Owner, never agreed on its own (review r3, I4)", () => {
    expect(decideCombinedReply({ ask: "discount", order, offered: { deliveryFee: null, total: 30 }, maxOrderTotal: 600 }))
      .toEqual({ kind: "ask_owner", reason: "RM 30.00 is 90% less than the order: check the reply" });
    // 15% off exactly is still taken; a sen more is not.
    expect(decideCombinedReply({ ask: "discount", order: { goods: 300, deliveryFee: 0, total: 300 }, offered: { deliveryFee: null, total: 255 }, maxOrderTotal: 600 }))
      .toEqual({ kind: "accept", total: 255 });
    expect(decideCombinedReply({ ask: "discount", order: { goods: 300, deliveryFee: 0, total: 300 }, offered: { deliveryFee: null, total: 254.99 }, maxOrderTotal: 600 }).kind).toBe("ask_owner");
  });
});
