// The AI Purchasing Assistant compares quotes on what the Owner really pays (grilling-log Q39):
// total including the delivery fee, the minimum order, and whether it arrives in time.
import { describe, expect, test } from "vitest";
import { compareQuotes } from "../index.js";

const need = { item: "Butter", unit: "kg", quantity: 10, neededBy: "2026-12-03", today: "2026-12-02" };
const A = { supplier: "Dairy Segar", unitPrice: 22, deliveryFee: 25, minimumQuantity: 0, arrivesOn: "2026-12-03", validUntil: "2026-12-05" };
const B = { supplier: "Kedai Runcit Hock", unitPrice: 23, deliveryFee: 0, minimumQuantity: 0, arrivesOn: "2026-12-03", validUntil: "2026-12-05" };

describe("comparing quotes", () => {
  test("same arrival: the lower total wins, and the reason says by how much (B: RM 230 against RM 245)", () => {
    const result = compareQuotes({ need, quotes: [A, B] });
    expect(result.options.map((o) => [o.supplier, o.total])).toEqual([
      ["Kedai Runcit Hock", 230],
      ["Dairy Segar", 245],
    ]);
    expect(result.recommended?.supplier).toBe("Kedai Runcit Hock");
    expect(result.reason).toBe("Kedai Runcit Hock: RM 230.00 for 10 kg, arriving 3 Dec, RM 15.00 less than Dairy Segar (RM 245.00).");
  });

  test("when Dairy Segar agrees to free delivery, the comparison runs again and recommends it (RM 220)", () => {
    const result = compareQuotes({ need, quotes: [{ ...A, deliveryFee: 0 }, B] });
    expect(result.recommended).toMatchObject({ supplier: "Dairy Segar", total: 220 });
  });

  test("a minimum order is paid in full: 20 kg minimum at RM 21 costs more than 10 kg at RM 23", () => {
    const cheapButMinimum = { ...A, supplier: "Borong Besar", unitPrice: 21, deliveryFee: 0, minimumQuantity: 20 };
    const result = compareQuotes({ need, quotes: [cheapButMinimum, B] });
    expect(result.options.find((o) => o.supplier === "Borong Besar")).toMatchObject({ quantity: 20, total: 420, note: "must buy 20 kg (minimum order)" });
    expect(result.recommended?.supplier).toBe("Kedai Runcit Hock");
  });

  test("free delivery above an order value: 10 kg × RM 22 = RM 220 reaches RM 200, so no fee (RM 220 beats B's RM 230)", () => {
    const result = compareQuotes({ need, quotes: [{ ...A, deliveryFee: 25, freeDeliveryFrom: 200 }, B] });
    expect(result.recommended).toMatchObject({ supplier: "Dairy Segar", total: 220, note: "free delivery (order RM 220.00, free from RM 200.00)" });
    // Below the threshold the fee is paid: RM 220 + RM 25.
    expect(compareQuotes({ need, quotes: [{ ...A, deliveryFee: 25, freeDeliveryFrom: 300 }] }).recommended?.total).toBe(245);
  });

  test("a delivery fee the Supplier did not state is asked about, never guessed: the quote is not recommended", () => {
    const unknownFee = { ...A, supplier: "Penang Baking Supply", unitPrice: 15, deliveryFee: null, freeDeliveryFrom: 300 };
    const result = compareQuotes({ need, quotes: [unknownFee, B] });
    expect(result.recommended?.supplier).toBe("Kedai Runcit Hock");
    expect(result.options.find((o) => o.supplier === "Penang Baking Supply")).toMatchObject({
      total: 150,
      excluded: "the delivery fee for an order of RM 150.00 is not known (free only from RM 300.00): ask Penang Baking Supply",
    });
  });

  test("a quote that arrives after the goods are needed, or has expired, is shown but never recommended", () => {
    const late = { ...A, supplier: "Lambat Sdn Bhd", unitPrice: 15, arrivesOn: "2026-12-04" };
    const expired = { ...A, supplier: "Lama Trading", unitPrice: 16, validUntil: "2026-12-01" };
    const result = compareQuotes({ need, quotes: [late, expired, B] });
    expect(result.recommended?.supplier).toBe("Kedai Runcit Hock");
    expect(result.options.find((o) => o.supplier === "Lambat Sdn Bhd")?.excluded).toBe("arrives 4 Dec, after it is needed (3 Dec)");
    expect(result.options.find((o) => o.supplier === "Lama Trading")?.excluded).toBe("the quote expired on 1 Dec");
  });

  test("equal totals: the earlier arrival wins", () => {
    // "Zippy" sorts after "Kedai Runcit Hock", so only the arrival date can put it first.
    const soon = { ...B, supplier: "Zippy", arrivesOn: "2026-12-02" };
    expect(compareQuotes({ need, quotes: [B, soon] }).recommended?.supplier).toBe("Zippy");
  });

  test("no usable quote: nothing is recommended, and the reason says why", () => {
    const result = compareQuotes({ need, quotes: [{ ...A, validUntil: "2026-12-01" }] });
    expect(result.recommended).toBeNull();
    expect(result.reason).toBe("No quote can deliver 10 kg of Butter by 3 Dec: ask the Suppliers again.");
  });
});
