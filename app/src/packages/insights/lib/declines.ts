import type { Decline, SellOut } from "../index.js";
import { dayNumber } from "./dates.js";

const WINDOW_DAYS = 28;

type Window = "recent" | "previous";

export function declinesIn(input: {
  dailySold: { date: string; product: string; sold: number }[];
  sellOuts: SellOut[];
  asOf: string;
  minDrop?: number;
  missingDates?: string[];
}): Decline[] {
  const { dailySold, sellOuts, asOf, minDrop = 0.15 } = input;
  const asOfDay = dayNumber(asOf);
  const missing = new Set((input.missingDates ?? []).map(dayNumber));
  const knownDays = (from: number, to: number) => {
    let n = 0;
    for (let back = from; back <= to; back++) if (!missing.has(asOfDay - back)) n++;
    return n;
  };
  const days = { recent: knownDays(1, WINDOW_DAYS), previous: knownDays(WINDOW_DAYS + 1, 2 * WINDOW_DAYS) };
  // With under half of a window known there is nothing to conclude from it.
  if (days.recent < WINDOW_DAYS / 2 || days.previous < WINDOW_DAYS / 2) return [];

  /** Which window a date falls in: recent = the 28 days before asOf, previous = the 28 before those. */
  const windowOf = (date: string): Window | null => {
    const daysBack = asOfDay - dayNumber(date);
    if (daysBack >= 1 && daysBack <= WINDOW_DAYS) return "recent";
    if (daysBack > WINDOW_DAYS && daysBack <= 2 * WINDOW_DAYS) return "previous";
    return null;
  };

  const units = new Map<string, Record<Window, number>>();
  for (const { date, product, sold } of dailySold) {
    const window = windowOf(date);
    if (!window || missing.has(dayNumber(date))) continue;
    const total = units.get(product) ?? { recent: 0, previous: 0 };
    units.set(product, total);
    total[window] += sold;
  }

  /** Distinct Sell-out dates per product in each window. */
  const sellOutDays = new Map<string, Record<Window, Set<string>>>();
  for (const { date, product } of sellOuts) {
    const window = windowOf(date);
    if (!window) continue;
    const days = sellOutDays.get(product) ?? { recent: new Set<string>(), previous: new Set<string>() };
    sellOutDays.set(product, days);
    days[window].add(date);
  }

  const declines: Decline[] = [];
  for (const [product, { recent, previous }] of units) {
    if (previous <= 0) continue;
    // Per day with sales, so a window with an unimported week is not a drop. 1 − recent ÷ previous,
    // written so that 100 → 85 is exactly 0.15 (1 − 0.85 is 0.15000000000000002).
    // Cross-multiplied so equal windows give exactly the old arithmetic (100 → 85 is 0.15, no float dust).
    const drop = (previous * days.recent - recent * days.previous) / (previous * days.recent);
    if (!(drop > minDrop)) continue;
    // Sold out more often lately: the drop is explained by supply, not by demand.
    const soldOut = sellOutDays.get(product);
    if (soldOut && soldOut.recent.size > soldOut.previous.size) continue;
    declines.push({ product, recent, previous, drop });
  }
  return declines.sort((x, y) => y.drop - x.drop);
}
