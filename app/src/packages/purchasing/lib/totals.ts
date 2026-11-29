import { roundMoney } from "./rounding.js";

/** Order quantity × unit price in RM, 2 decimals; null when the price is unknown. */
export function lineTotal(orderQuantity: number, unitPrice: number | null): number | null {
  return unitPrice === null ? null : roundMoney(orderQuantity * unitPrice);
}

/**
 * The sum of the line totals as shown (already rounded), so the order total always equals
 * what the Owner gets by adding up the lines. One unknown price makes the whole total unknown.
 */
export function orderTotal(lineTotals: (number | null)[]): number | null {
  let sum = 0;
  for (const total of lineTotals) {
    if (total === null) return null;
    sum += total;
  }
  return roundMoney(sum);
}
