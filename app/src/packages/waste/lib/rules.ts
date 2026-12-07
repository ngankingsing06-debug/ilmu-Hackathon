/**
 * The rules of "Less waste" (ticket real-shop/20; design pic/stockvia-shop-9-trust-and-waste.png, 48–52; review
 * 2026-12-07-trust-waste-design.md, v6). Pure: no clock, no database. Money is worked in whole sen.
 */

/** Clearance starts this many days before the date, on every pack of that date at one price. */
export const CLEARANCE_DAYS = 4;
/** A set or a donation is offered from this many days before the date. */
export const RESCUE_DAYS = 5;
/** A donation is offered only while at least this many days remain (research 2026-12-07 §1: our rule, the Owner may change it). */
export const DONATE_MIN_DAYS = 3;
/**
 * An item "sells" when at usual sales at least this many go over the clearance days (4 × a day's sales). It is a
 * property of the item, not of the day, so a batch is not offered a clearance one day and a set the next (review r2 #6).
 */
export const SELLS_OVER_CLEARANCE = 1;
/** The clearance takes this share off the shelf price, never going below cost. */
export const CLEARANCE_OFF = 0.2;
/** A food bank collects by this hour (local) on its last day. */
export const PICKUP_HOUR = 18;

export interface Partner {
  name: string;
  price: number;
  /** What the shop paid for one; null when unknown (then no set: its cost cannot be checked). */
  cost: number | null;
  /** Receipts with both items, over `weeks` weeks (from the basket pairs, ticket 10). */
  together: number;
  weeks: number;
}

export interface BatchFacts {
  /** The date minus today: 0 on the date itself (it still sells), negative once past it. */
  daysLeft: number;
  /** Packs of this date left. */
  remaining: number;
  /** Usual sales a day (the monthly forecast, else the last 8 weeks of sales). */
  ratePerDay: number;
  shelfPrice: number;
  /** What the shop paid for one of this batch; null when unknown. */
  unitCost: number | null;
  partner: Omit<Partner, "name"> & { name: string } | null;
}

export interface SetOffer {
  partner: string;
  total: number;
  price: number;
  cost: number;
  keep: number;
  discountPercent: number;
  together: number;
  weeks: number;
}

export interface Suggestion {
  /** What would sell at usual sales from tomorrow through the date. */
  expectedSold: number;
  /** What would be left on the date: what "fewer thrown than expected" is counted against. */
  expectedLeft: number;
  clearance: { price: number } | null;
  set: SetOffer | null;
  donate: boolean;
  /** Past its date: Staff take it off the shelf and record it thrown away. Nothing else is offered. */
  pull: boolean;
}

const sen = (rm: number) => Math.round(rm * 100);
const up10 = (s: number) => Math.ceil(s / 10) * 10;

/**
 * The clearance price: the shelf price less 20%, rounded up to 10 sen, but always above what the shop paid
 * (the lowest 10-sen price above cost when 20% off would go below it). null when no such price is below the
 * shelf price, or the cost is unknown.
 */
export function clearancePrice({ shelf, cost }: { shelf: number; cost: number | null }): number | null {
  if (cost === null) return null;
  const shelfSen = sen(shelf);
  const floor = Math.floor(sen(cost) / 10) * 10 + 10;
  const price = Math.max(up10(Math.round(shelfSen * (1 - CLEARANCE_OFF))), floor);
  return price < shelfSen ? price / 100 : null;
}

/**
 * A clearance set: the near-date item at its clearance discount (20% off it), the partner at full price, the
 * total rounded up to 10 sen and never below the two items' cost. It may take more off than the Owner's usual
 * set limit (design 48; web-sets' clearance exception). null when nothing would be left to save.
 */
export function clearanceSetPrice(input: { near: { price: number; cost: number }; partner: { price: number; cost: number } }):
  { total: number; price: number; cost: number; keep: number; discountPercent: number } | null {
  const total = sen(input.near.price) + sen(input.partner.price);
  const cost = sen(input.near.cost) + sen(input.partner.cost);
  const price = Math.max(up10(total - Math.round(sen(input.near.price) * CLEARANCE_OFF)), up10(cost));
  if (price >= total) return null;
  // Rounded UP to 0.01%: web-sets' setPrice then gives back this very price (it rounds the price up to 10 sen).
  const discountPercent = Math.ceil(((total - price) * 10_000) / total) / 100;
  return { total: total / 100, price: price / 100, cost: cost / 100, keep: (price - cost) / 100, discountPercent };
}

/**
 * What a batch is offered, only for what would be left on its date: an item that sells (SELLS_OVER_CLEARANCE) gets
 * a clearance price from 4 days and nothing before; one that does not sell, or whose clearance cannot stay above
 * cost, gets a set with a partner and a donation from 5 days (donation while 3+ days remain). Nothing past its date.
 */
export function suggest(b: BatchFacts): Suggestion {
  const expectedSold = b.daysLeft > 0 ? Math.round(b.ratePerDay * b.daysLeft) : 0;
  const expectedLeft = Math.max(0, Math.round((b.remaining - expectedSold) * 1000) / 1000);
  const none: Suggestion = { expectedSold, expectedLeft, clearance: null, set: null, donate: false, pull: false };
  if (b.daysLeft < 0) return { ...none, expectedSold: 0, expectedLeft: b.remaining, pull: b.remaining > 0 };
  if (expectedLeft <= 0 || b.daysLeft > RESCUE_DAYS) return none;
  // An item that sells moves faster at a lower price: clear it, and wait for the clearance days. One that does not
  // sell would not clear by price alone.
  const sells = b.ratePerDay * CLEARANCE_DAYS >= SELLS_OVER_CLEARANCE;
  const clearPrice = sells ? clearancePrice({ shelf: b.shelfPrice, cost: b.unitCost }) : null;
  if (clearPrice !== null) return b.daysLeft <= CLEARANCE_DAYS ? { ...none, clearance: { price: clearPrice } } : none;
  const p = b.partner;
  const priced = p && p.cost !== null && b.unitCost !== null
    ? clearanceSetPrice({ near: { price: b.shelfPrice, cost: b.unitCost }, partner: { price: p.price, cost: p.cost } }) : null;
  return {
    ...none,
    set: p && priced ? { partner: p.name, ...priced, together: p.together, weeks: p.weeks } : null,
    donate: b.daysLeft >= DONATE_MIN_DAYS,
  };
}

/** Net kilograms of one pack: the shop's own weight, else the pack size in its name ("250 g", "1 kg", "1 L" ≈ 1 kg). */
export function netKg(name: string, weightGrams: number | null): number | null {
  if (weightGrams !== null && weightGrams > 0) return weightGrams / 1000;
  const m = /(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/i.exec(name);
  if (!m) return null;
  const n = Number(m[1]!.replace(",", "."));
  const unit = m[2]!.toLowerCase();
  return unit === "g" || unit === "ml" ? n / 1000 : n;
}

/** When a food bank needing `leadDays` before the date must collect: that many days before, at 6 pm Malaysia time. */
export function pickupBy(expiryDate: string, leadDays: number): string {
  const day = new Date(Date.parse(`${expiryDate}T00:00:00Z`) - leadDays * 86_400_000).toISOString().slice(0, 10);
  return `${day}T${String(PICKUP_HOUR).padStart(2, "0")}:00:00+08:00`;
}

export interface BatchCounts {
  /** The first thing the Owner did for the batch. */
  kind: "clearance" | "set" | "donation";
  /** Packs of the date left when it started. */
  unitsAtStart: number;
  /** What the forecast expected left on the date, when it started. */
  expectedLeft: number;
  /** Sold from the batch after it started (on the clearance key or in the set period). */
  rescueSold: number;
  donated: number;
  /** Recorded thrown away by Staff. */
  thrown: number;
  /** Still on the shelf by the ledger. */
  remaining: number;
  /** The date has passed: what is still on the shelf will be thrown away. */
  ended: boolean;
  unitCost: number | null;
  kgPerUnit: number | null;
  shelfPrice: number;
  clearancePrice: number | null;
}

export interface Amount {
  units: number;
  kg: number | null;
  rm: number | null;
}

export interface BatchOutcome {
  /** Expected left minus thrown: what was kept out of the bin (never every clearance sale). */
  fewerThrown: Amount;
  byClearance: number;
  bySet: number;
  byDonation: number;
  wasted: Amount;
  clearanceSold: number;
  /** Of the clearance sales, how many the forecast expected at full price anyway. */
  wouldHaveSoldAnyway: number;
  priceGivenUp: number;
}

const r3 = (n: number) => Math.round(n * 1000) / 1000;
const r2 = (n: number) => Math.round(n * 100) / 100;
export const amountOf = (units: number, kgPerUnit: number | null, unitCost: number | null): Amount => ({
  units: r3(units), kg: kgPerUnit === null ? null : r3(units * kgPerUnit), rm: unitCost === null ? null : r2(units * unitCost),
});

/**
 * How one batch ended. Fewer thrown than expected = expected left − thrown (what is still on the shelf after the
 * date counts as thrown), counted only once the date has passed; a donation counts first (it is the Owner's recorded
 * tap), then the set or the clearance it came from. RM is what the shop paid, not profit.
 */
export function batchOutcome(c: BatchCounts): BatchOutcome {
  const thrown = c.thrown + (c.ended ? c.remaining : 0);
  // Not over yet: what will be thrown is not known, so nothing counts as kept out of the bin (review r1 N-1).
  const saved = c.ended ? Math.max(0, r3(Math.min(c.expectedLeft, c.expectedLeft - thrown))) : 0;
  const byDonation = Math.min(c.donated, saved);
  const rest = r3(saved - byDonation);
  const byClearance = c.kind === "clearance" ? rest : 0;
  const bySet = c.kind === "set" ? rest : 0;
  const clearanceSold = c.kind === "clearance" ? c.rescueSold : 0;
  return {
    // The sum of its parts, so screen 50 and the month's card (51) always agree: in a donation batch, better
    // full-price sales than expected are no one's credit.
    fewerThrown: amountOf(r3(byDonation + byClearance + bySet), c.kgPerUnit, c.unitCost),
    byClearance,
    bySet,
    byDonation,
    wasted: amountOf(thrown, c.kgPerUnit, c.unitCost),
    clearanceSold,
    wouldHaveSoldAnyway: Math.min(clearanceSold, Math.max(0, r3(c.unitsAtStart - c.expectedLeft))),
    priceGivenUp: c.clearancePrice === null ? 0 : r2(clearanceSold * (c.shelfPrice - c.clearancePrice)),
  };
}
