// Review 2026-12-04 r4, B1: a page never computes an order's money on its own. The Buy step shows the
// server's totals (delivery included, a whole-order discount taken off), and says what was agreed.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { buyTotals } from "./buy-totals";
import type { Buy } from "./types";

const line = (id: number, ingredient: string, quantity: number, unitPrice: number) =>
  ({ id, ingredient, unit: "pcs", quantity, suggested: quantity, packSize: 1, unitPrice, explanation: "" });

const buy: Buy = {
  deliverOn: "2026-12-01",
  total: 553.8,
  orders: [
    { id: 1, supplier: "Dairy Segar", contract: false, total: 105, discount: 0, lines: [line(1, "Cream", 6, 17.5)] },
    { id: 2, supplier: "Kilang Tepung Maju", contract: true, total: 148.8, discount: 0, lines: [line(2, "Flour", 24, 6.2)] },
    { id: 3, supplier: "Penang Baking Supply", contract: false, total: 300, discount: 12.4, lines: [line(3, "Chocolate", 8, 17.3), line(4, "Butter", 12, 9.9), line(5, "Sugar", 12, 4.6)] },
  ],
  unassigned: [], short: [], sentTonight: 0, rejectedToday: [],
};

describe("the Buy step's totals", () => {
  it("are the server's: the whole-order discount is taken off, and the card says what was agreed", () => {
    const t = buyTotals(buy);
    expect(t.total).toBe(553.8);
    expect(t.orders.get(3)).toEqual({ total: 300, agreedFrom: 312.4 });
    expect(t.orders.get(1)).toEqual({ total: 105, agreedFrom: null });
  });

  it("buy-form.tsx takes its totals from buyTotals and adds up no order on its own", () => {
    const source = readFileSync(join(import.meta.dirname, "buy-form.tsx"), "utf8");
    expect(source).toContain("buyTotals(");
    expect(source).not.toMatch(/total:\s*sum\(/);
    expect(source).not.toMatch(/const sum\s*=/);
  });
});
