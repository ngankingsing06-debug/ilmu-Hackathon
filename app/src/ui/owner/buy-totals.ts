import type { Buy } from "./types";

/**
 * The Buy step's money, from the server only (review 2026-12-04 r4, B1): each order's total with its
 * delivery and any whole-order discount, and the night's total. A page never adds up an order itself,
 * so it can never leave out a discount or a fee. `agreedFrom`: the order before an agreed discount.
 */
export function buyTotals(buy: Buy): { total: number | null; orders: Map<number, { total: number | null; agreedFrom: number | null }> } {
  return {
    total: buy.total,
    orders: new Map(buy.orders.map((o) => [o.id, {
      total: o.total,
      agreedFrom: o.discount > 0 && o.total !== null ? Math.round((o.total + o.discount) * 100) / 100 : null,
    }])),
  };
}
