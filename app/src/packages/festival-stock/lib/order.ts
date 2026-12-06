import { addDays, datesIn, daysBetween } from "./days.js";
import type { DayDemand, FestivalOrder, FestivalOrderInput, ItemKind, TopUp } from "./types.js";

/**
 * What a unit left after the festival is still worth, as a share of its cost (team assumptions, to be
 * replaced by the Owner's own numbers): an all-year item sells later (about 10% lost to carrying it),
 * a perishable one too as long as it sells before it goes off (the shelf cap sees to that), a
 * festival-only item only at a clearance price or a year later (30%).
 */
export const LEFTOVER_SHARE: Record<ItemKind, number> = { "all-year": 0.9, perishable: 0.9, "festival-only": 0.3 };
/** Without a cost on record the order aims at the shop's usual 90% (spec M1a "Service level"). */
export const DEFAULT_LEVEL = 0.9;
/** An item that keeps this many days or fewer is perishable. */
export const PERISHABLE_DAYS = 120;

/** Perishable when it goes off within PERISHABLE_DAYS; festival-only when it sold only for the festival. */
export function itemKind(input: { festivalOnly: boolean; shelfDays: number | null }): ItemKind {
  if (input.festivalOnly) return "festival-only";
  return input.shelfDays !== null && input.shelfDays <= PERISHABLE_DAYS ? "perishable" : "all-year";
}

/**
 * The newsvendor's critical ratio: what one unit short loses (price − cost) against what one unit left
 * over loses (cost − leftover value). Null when price or cost is unknown or there is no margin.
 */
export function criticalRatio(price: number | null, cost: number | null, leftoverShare: number): number | null {
  if (price === null || cost === null || !(cost > 0) || !(price > cost)) return null;
  const under = price - cost;
  const over = cost * (1 - leftoverShare);
  return under / (under + over);
}

/** The standard normal quantile (Acklam's rational approximation, |error| < 1.2e-9). */
export function normalQuantile(p: number): number {
  if (!(p > 0 && p < 1)) throw new Error(`A probability strictly between 0 and 1 is needed, not ${p}`);
  const a = [-39.69683028665376, 220.9460984245205, -275.9285104469687, 138.357751867269, -30.66479806614716, 2.506628277459239];
  const b = [-54.47609879822406, 161.5858368580409, -155.6989798598866, 66.80131188771972, -13.28068155288572];
  const c = [-0.007784894002430293, -0.3223964580411365, -2.400758277161838, -2.549732539343734, 4.374664141464968, 2.938163982698783];
  const d = [0.007784695709041462, 0.3224671290700398, 2.445134137142996, 3.754408661907416];
  const low = 0.02425;
  if (p < low) {
    const q = Math.sqrt(-2 * Math.log(p));
    return (((((c[0]! * q + c[1]!) * q + c[2]!) * q + c[3]!) * q + c[4]!) * q + c[5]!) / ((((d[0]! * q + d[1]!) * q + d[2]!) * q + d[3]!) * q + 1);
  }
  if (p > 1 - low) return -normalQuantile(1 - p);
  const q = p - 0.5;
  const r = q * q;
  return ((((((a[0]! * r + a[1]!) * r + a[2]!) * r + a[3]!) * r + a[4]!) * r + a[5]!) * q) / (((((b[0]! * r + b[1]!) * r + b[2]!) * r + b[3]!) * r + b[4]!) * r + 1);
}

/** The `level` point of a demand with this mean and variance (normal approximation, never below 0). */
export function demandPoint(mean: number, variance: number, level: number): number {
  return Math.max(0, mean + normalQuantile(level) * Math.sqrt(Math.max(0, variance)));
}

const sum = (days: DayDemand[]) => days.reduce((n, d) => ({ mean: n.mean + d.mean, variance: n.variance + d.variance }), { mean: 0, variance: 0 });
const round3 = (x: number) => Math.round(x * 1000) / 1000;

/**
 * The festival order of one item (ticket real-shop/16): how much to order now and the top-up planned.
 *
 * - The whole window is bought to the critical ratio's point of its demand, from `from` to the window's end.
 * - All-year items: one order (leftovers sell later, so the ratio is high: they may lean above the median).
 * - Festival-only items: leftovers are worth little, so the ratio is lower, and the first order covers
 *   only the first half of the window at that point; a top-up arriving mid-window brings the rest, after
 *   the first weeks have shown how it sells (the first order leans below the season's median).
 * - Perishables: never more on hand than sells, on average, before it goes off (from `from` to the
 *   arrival plus its shelf days); what the window needs above that comes as a top-up when the first
 *   order runs out, again within its own shelf life.
 * - Less projected stock and stock on order; whole packs, rounded down when a pack more would pass the shelf cap.
 */
export function planFestivalOrder(input: FestivalOrderInput): FestivalOrder {
  const { kind, from, arrives, lead, window, demandOn, shelfDays, price, cost, stock, onOrder, packSize } = input;
  if (!(packSize > 0)) throw new Error("A pack needs at least one unit");
  const leftoverShare = LEFTOVER_SHARE[kind];
  const ratio = criticalRatio(price, cost, leftoverShare);
  const level = ratio === null ? DEFAULT_LEVEL : Math.min(0.99, Math.max(0.01, ratio));
  const span = (to: string) => (to < from ? { mean: 0, variance: 0 } : sum(datesIn({ from, to }).map(demandOn)));
  const season = span(window.to);
  const target = demandPoint(season.mean, season.variance, level);

  let first = target;
  let topUp: TopUp | null = null;
  const planTopUp = (arrivesOn: string, quantity: number): TopUp | null => {
    const orderOn = addDays(arrivesOn, -lead);
    return arrivesOn <= window.to && orderOn >= addDays(from, -1) && quantity > 0 ? { orderOn, arrives: arrivesOn, quantity } : null;
  };

  if (kind === "festival-only") {
    const mid = addDays(window.from, Math.floor((daysBetween(window.from, window.to) + 1) / 2));
    const half = span(addDays(mid, -1));
    const plan = planTopUp(mid, 1);
    if (plan && mid > arrives) {
      first = demandPoint(half.mean, half.variance, level);
      topUp = { ...plan, quantity: Math.max(0, target - first) };
      if (!(topUp.quantity > 0)) topUp = null;
    }
  }

  let shelfCap: number | null = null;
  let shelfUntil: string | null = null;
  let capped = false;
  if (shelfDays !== null) {
    shelfUntil = addDays(arrives, shelfDays - 1);
    shelfCap = span(shelfUntil).mean;
    if (first > shelfCap) {
      capped = true;
      first = shelfCap;
      // The top-up arrives the day the first order runs out, on average.
      let runsOut = from;
      for (let used = 0; runsOut <= window.to; runsOut = addDays(runsOut, 1)) {
        used += demandOn(runsOut).mean;
        if (used > shelfCap) break;
      }
      const ownCap = datesIn({ from: runsOut, to: addDays(runsOut, shelfDays - 1) }).reduce((n, d) => n + demandOn(d).mean, 0);
      topUp = planTopUp(runsOut, Math.min(target - first, ownCap));
    }
  }

  const orderNow = Math.max(0, first - stock - onOrder);
  let orderPacks = Math.ceil(round3(orderNow / packSize));
  if (shelfCap !== null) while (orderPacks > 0 && stock + onOrder + orderPacks * packSize > shelfCap + 1e-9) orderPacks--;
  return {
    kind, level, leftoverShare: ratio === null ? null : leftoverShare, costKnown: ratio !== null,
    median: season.mean, variance: season.variance, target, first, shelfCap, shelfUntil, capped,
    orderNow, orderPacks, orderUnits: round3(orderPacks * packSize), topUp,
  };
}
