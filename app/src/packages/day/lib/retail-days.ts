import type { Session } from "../../db/index.js";
import { salesFor } from "../../sales/index.js";

/** Shared by the Buy list (planning.ts) and festival stock (festival.ts). */
export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Retail with covered days (ticket real-shop/08): every day in `range` without any receipt. Each covered
 * day has receipts unless the shop was closed, so these are the closed days and the days never imported
 * (also those before the first import): the forecast leaves them out and counts every other day.
 */
export async function daysWithoutReceipts(session: Session, range: { from: string; to: string }): Promise<string[]> {
  const open = new Set(await salesFor(session).datesWithSales(range));
  const missing: string[] = [];
  for (let d = range.from; d <= range.to; d = addDays(d, 1)) if (!open.has(d)) missing.push(d);
  return missing;
}

/** One festive uplift row (setup day 8): a category sells `factor` times more from `from` to `to`. */
export interface Uplift { festival: string; category: string; from: string; to: string; factor: number }

export const sameCategory = (a: string | null, b: string | null) => a !== null && b !== null && a.trim().toLowerCase() === b.trim().toLowerCase();

/** The uplift on `date` for a product of `category` (the largest when two rows overlap), 1 when none. */
export const upliftOn = (uplifts: Uplift[], category: string | null, date: string) =>
  uplifts.filter((u) => sameCategory(u.category, category) && u.from <= date && date <= u.to).reduce((f, u) => Math.max(f, u.factor), 1);

