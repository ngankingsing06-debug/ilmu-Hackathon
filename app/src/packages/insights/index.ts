/**
 * Insights: three findings read out of POS Sales Receipts (proposal §7 ④⑤⑥).
 * Every number is computed here; nothing is estimated by a model. Pure functions:
 * the caller passes the receipts and Sell-outs in and gets plain rows back.
 */
import { bundlesIn } from "./lib/bundles.js";
import { declinesIn } from "./lib/declines.js";
import { substitutionsIn } from "./lib/substitutions.js";

/** One Sales Receipt. `minute` = minutes after local midnight. */
export interface Receipt {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  minute: number;
  lines: { product: string; quantity: number }[];
}

/** A product that sold out on a day, and when (`minute` = minutes after local midnight). */
export interface SellOut {
  /** YYYY-MM-DD */
  date: string;
  product: string;
  minute: number;
}

/** Customers who could not get `from` after its Sell-out bought `to` instead. */
export interface Substitution {
  /** The product that sold out. */
  from: string;
  /** The product of the same category that then sold faster than usual. */
  to: string;
  /** Sell-out days on which `to` sold more than `minRatio` × its usual in the window. */
  days: number;
  /** Days `from` sold out at all. */
  sellOutDays: number;
  /** Mean of (units after the Sell-out ÷ usual units in the same window) over the counted `days`. */
  averageRatio: number;
}

/**
 * After `from` sells out at minute T on a day, did a product of the same category sell faster than usual until closing?
 *
 * "Usual" is the mean of that product's units in the same (T, closeMinute] window over the days of the
 * same weekday (date read as UTC) that have Sales Receipts and on which `from` did not sell out. A pair
 * is reported only when it repeats on at least `minDays` Sell-out days: one day proves nothing.
 * Most repeated first, then the larger averageRatio.
 */
export function findSubstitutions(input: {
  receipts: Receipt[];
  sellOuts: SellOut[];
  /** product → category. Only products of the same category are compared. */
  categories: Record<string, string>;
  /** Closing time, minutes after local midnight. */
  closeMinute: number;
  /** Default 1.3. A Sell-out day counts when the ratio is above this. */
  minRatio?: number;
  /** Default 3. */
  minDays?: number;
}): Substitution[] {
  return substitutionsIn(input);
}

/** A product that sells less than it used to, and not because it kept selling out. */
export interface Decline {
  product: string;
  /** Units sold in the 28 days ending the day before `asOf`. */
  recent: number;
  /** Units sold in the 28 days before those. */
  previous: number;
  /** 1 − recent ÷ previous. 0.25 = 25% down. */
  drop: number;
}

/**
 * Products whose last 4 weeks sold more than `minDrop` below the 4 weeks before.
 *
 * A product that sold out on more days in the recent window than in the previous one is left out:
 * it was supply-limited, not unwanted. Largest drop first.
 */
export function findDeclines(input: {
  /** Units sold per product per day. Days with no row count as 0. */
  dailySold: { date: string; product: string; sold: number }[];
  sellOuts: SellOut[];
  /** YYYY-MM-DD. The windows end the day before this date. */
  asOf: string;
  /** Default 0.15. Reported when the drop is above this. */
  minDrop?: number;
  /** YYYY-MM-DD days with no POS import: unknown, so each window is compared per day that has sales (round 7, I-1). */
  missingDates?: string[];
}): Decline[] {
  return declinesIn(input);
}

/** Two products that customers buy on the same Sales Receipt more often than chance. `a` < `b` alphabetically. */
export interface Bundle {
  a: string;
  b: string;
  /** Sales Receipts containing both products. */
  count: number;
  /** count ÷ all Sales Receipts. */
  support: number;
  /** Of the receipts containing `a`, the share that also contain `b`. */
  confidenceAB: number;
  /** Of the receipts containing `b`, the share that also contain `a`. */
  confidenceBA: number;
  /** support ÷ (support of `a` × support of `b`). 1 = no more often than chance. */
  lift: number;
}

/**
 * Pairs of products bought together: support >= `minSupport` and lift >= `minLift`,
 * strongest lift first (then the larger count), cut to the first `top`.
 */
export function findBundles(input: {
  receipts: Receipt[];
  /** Default 0.02 (2% of Sales Receipts). */
  minSupport?: number;
  /** Default 1.5. */
  minLift?: number;
  /** Default 5. */
  top?: number;
}): Bundle[] {
  return bundlesIn(input);
}
