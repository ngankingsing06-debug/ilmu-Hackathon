/** Shelf prices and Supplier costs over time: base × monthly food drift × planted steps. */
import type { Sku } from "./catalogue.js";
import { COSTS, PERIOD } from "./model.js";

/** Months since the period's first month (2024-10 = 0). */
export function monthIndex(dateOrMonth: string): number {
  const [y, m] = dateOrMonth.split("-").map(Number);
  const [y0, m0] = PERIOD.from.split("-").map(Number);
  return (y! - y0!) * 12 + (m! - m0!);
}

export const monthOf = (index: number) => {
  const [y0, m0] = PERIOD.from.split("-").map(Number);
  const total = y0! * 12 + (m0! - 1) + index;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, "0")}`;
};

const isFood = (sku: Sku) => !(COSTS.nonFoodCategories as readonly string[]).includes(sku.category);

function factor(sku: Sku, month: number, lag: number): number {
  let f = isFood(sku) ? (1 + COSTS.foodDriftPerMonth) ** Math.max(0, month) : 1;
  for (const step of COSTS.steps) if (step.match(sku) && month - lag >= monthIndex(step.from)) f *= step.factor;
  return f;
}

/** Supplier cost RM per retail unit in a month ("2025-07" or a date in it). */
export const costOn = (sku: Sku, dateOrMonth: string) => Math.round(sku.cost * factor(sku, monthIndex(dateOrMonth), 0) * 100) / 100;

/** Shelf price RM per unit on a date (rounded to 10 sen; follows cost steps one month later). */
export const priceOn = (sku: Sku, date: string) => Math.round(sku.price * factor(sku, monthIndex(date), COSTS.shelfLagMonths) * 10) / 10;
