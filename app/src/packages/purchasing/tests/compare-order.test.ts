// The AI Purchasing Assistant compares the whole order, not item by item (review 2026-12-03 r1):
// a Supplier's delivery fee is paid once per order, and free delivery counts the order's total.
import { describe, expect, test } from "vitest";
import { compareOrder } from "../index.js";

const today = "2026-11-30";
const neededBy = "2026-12-01";
const quote = { minimumQuantity: 0, arrivesOn: "2026-12-01", validUntil: "2026-12-05" };
// Penang: RM 15 a delivery, free once its order reaches RM 150.
const penang = { ...quote, supplier: "Penang Baking Supply", deliveryFee: 15, freeDeliveryFrom: 150 };
const dairy = { ...quote, supplier: "Dairy Segar", deliveryFee: 0 };

const lines = [
  { item: "Butter", unit: "pcs", quantity: 12, neededBy, lastPaid: { unitPrice: 10.5, supplier: "Dairy Segar", paidOn: "2026-11-18" } },
  { item: "Chocolate", unit: "pcs", quantity: 8, neededBy, lastPaid: { unitPrice: 22.8, supplier: "Dairy Segar", paidOn: "2026-11-18" } },
  { item: "Sugar", unit: "pcs", quantity: 12, neededBy, lastPaid: { unitPrice: 4.8, supplier: "Penang Baking Supply", paidOn: "2026-11-18" } },
];
const quotes = [
  { ...dairy, item: "Butter", unitPrice: 10.5 },
  { ...penang, item: "Butter", unitPrice: 9.9 },
  { ...quote, supplier: "Bake Mart KL", deliveryFee: 0, item: "Butter", unitPrice: 9.2, minimumQuantity: 24, arrivesOn: "2026-12-03" },
  { ...penang, item: "Chocolate", unitPrice: 21.5 },
  { ...dairy, item: "Chocolate", unitPrice: 22.8 },
  { ...penang, item: "Sugar", unitPrice: 4.6 },
];

describe("comparing the whole order", () => {
  test("butter joins Penang's order: RM 346.00 with free delivery, RM 7.20 less than each item's own best quote, ordered per Supplier (RM 353.20)", () => {
    const result = compareOrder({ today, lines, quotes });
    expect(result.orders).toEqual([
      {
        supplier: "Penang Baking Supply",
        lines: [
          { item: "Butter", quantity: 12, unitPrice: 9.9, goods: 118.8, note: null },
          { item: "Chocolate", quantity: 8, unitPrice: 21.5, goods: 172, note: null },
          { item: "Sugar", quantity: 12, unitPrice: 4.6, goods: 55.2, note: null },
        ],
        goods: 346,
        deliveryFee: 0,
        freeDelivery: true,
        total: 346,
        arrivesOn: "2026-12-01",
        overLimit: false,
      },
    ]);
    expect(result.total).toBe(346);
    // Each item's own best: butter Dairy RM 126.00; chocolate and sugar Penang RM 227.20, free delivery. One fee per Supplier.
    expect(result.itemByItemTotal).toBe(353.2);
    expect(result.savedByCombining).toBe(7.2);
    expect(result.moved).toEqual([{ item: "Butter", from: "Dairy Segar", to: "Penang Baking Supply" }]);
    expect(result.reason).toBe(
      "One order from Penang Baking Supply comes to RM 346.00, with free delivery on orders of RM 150.00 or more: RM 7.20 less than taking each item's own best quote (RM 353.20). Butter moves from Dairy Segar to Penang Baking Supply.",
    );
  });

  test("against what was last paid per unit: RM 7.20 + RM 10.40 + RM 2.40 = RM 20.00 less", () => {
    const { versusLastPaid } = compareOrder({ today, lines, quotes });
    expect(versusLastPaid).toEqual({
      saved: 20,
      items: [
        { item: "Butter", lastPaid: 10.5, lastSupplier: "Dairy Segar", paidOn: "2026-11-18", now: 9.9, saved: 7.2 },
        { item: "Chocolate", lastPaid: 22.8, lastSupplier: "Dairy Segar", paidOn: "2026-11-18", now: 21.5, saved: 10.4 },
        { item: "Sugar", lastPaid: 4.8, lastSupplier: "Penang Baking Supply", paidOn: "2026-11-18", now: 4.6, saved: 2.4 },
      ],
    });
  });

  test("a fee that must be paid is paid once per order: butter still joins Penang (RM 361.00, not RM 368.20)", () => {
    // Penang's free delivery now needs RM 500, so its order pays RM 15 once, whatever it holds.
    // All three at Penang: 118.80 + 172 + 55.20 + 15 = 361.00; butter at Dairy: 126 + 172 + 55.20 + 15 = 368.20.
    const highBar = quotes.map((q) => (q.supplier === "Penang Baking Supply" ? { ...q, freeDeliveryFrom: 500 } : q));
    const result = compareOrder({ today, lines, quotes: highBar });
    expect(result.total).toBe(361);
    expect(result.orders.map((o) => [o.supplier, o.deliveryFee])).toEqual([["Penang Baking Supply", 15]]);
  });

  test("a Supplier whose fee for this order is unknown is not chosen; an item nobody can deliver in time is listed", () => {
    const unknown = quotes.map((q) => (q.supplier === "Penang Baking Supply" ? { ...q, deliveryFee: null, freeDeliveryFrom: 400 } : q));
    const result = compareOrder({ today, lines, quotes: unknown });
    // Only Dairy Segar is usable: butter 126 + chocolate 182.40; sugar has no other quote.
    expect(result.orders.map((o) => [o.supplier, o.total])).toEqual([["Dairy Segar", 308.4]]);
    expect(result.unassigned).toEqual([{ item: "Sugar", reason: "no quote that can be ordered: the delivery fee is not known for Penang Baking Supply", kind: "fee_unknown" }]);
  });

  test("an order over the Owner's limit for one order is flagged: the Owner decides", () => {
    const result = compareOrder({ today, lines, quotes, maxOrderTotal: 300 });
    expect(result.orders.map((o) => [o.supplier, o.total, o.overLimit])).toEqual([["Penang Baking Supply", 346, true]]);
    expect(result.reason).toContain("Penang Baking Supply's order (RM 346.00) is over your limit of RM 300.00 for one order: you decide.");
  });
});
