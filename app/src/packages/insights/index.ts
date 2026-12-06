/**
 * Insights: three findings read out of POS Sales Receipts (proposal §7 ④⑤⑥).
 * Every number is computed here; nothing is estimated by a model. Pure functions:
 * the caller passes the receipts and Sell-outs in and gets plain rows back.
 */
import { bundlesIn } from "./lib/bundles.js";
import { declinesIn } from "./lib/declines.js";
import { pairRulesIn, wilsonLowerBound } from "./lib/pairs.js";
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

/**
 * One receipt as basket mining sees it (ticket real-shop/10): the products the customer chose. The caller
 * leaves out lines sold at RM 0.00 (the parts of the shop's own POS bundle, a free gift) and what was
 * refunded. `trade`: a wholesale receipt, mined apart from home bakers'.
 */
export interface BasketReceipt {
  id: string;
  /** YYYY-MM-DD */
  date: string;
  products: string[];
  trade?: boolean;
}

/** "Customers who buy `from` also buy `to`", with the numbers behind it. Every number is computed in code. */
export interface PairRule {
  from: string;
  to: string;
  /** Receipts with both, with `from`, with `to`, and all receipts of the segment. */
  both: number;
  withFrom: number;
  withTo: number;
  receipts: number;
  /** both ÷ withFrom: of the receipts with `from`, the share that also have `to`. */
  confidence: number;
  /** withTo ÷ receipts: how often `to` is bought anyway. */
  baseRate: number;
  /** Wilson 95% lower bound of `confidence`. */
  wilsonLow: number;
  /** wilsonLow − baseRate: the ranking (2 of 2 does not beat 40 of 60; an item everyone buys does not top every list). */
  score: number;
  /** Context only, never the ranking. */
  lift: number;
  /** One-sided Mantel-Haenszel p by week (Fisher's exact when one week), before Benjamini-Hochberg. */
  p: number;
  /** The last 4 weeks before `asOf`. */
  recent: { receipts: number; both: number; lift: number | null };
  /** `rule`: found before the last 4 weeks and holding in them (≥ 3 receipts with both, lift > 1). */
  status: "rule" | "early-sign";
  /**
   * For an early sign: `new` = holding in the last 4 weeks but not found before them; `faded` = found before,
   * not holding lately; `thin` = shown over the whole history, but neither part alone carries it.
   */
  sign: "new" | "faded" | "thin" | null;
  /** A published set's POS key: receipts with it were left out, so the set cannot prove itself. */
  excludedReceiptsWith: string | null;
}

export interface PairSegment {
  receipts: number;
  /** Items on at least 5 receipts: the only ones tested. */
  items: number;
  /** Pairs of those items: the Benjamini-Hochberg family. */
  tested: number;
  /** Best first (score). Each direction of a pair is listed when its score is above 0. */
  rules: PairRule[];
  earlySigns: PairRule[];
}

export interface PairMining {
  asOf: string;
  /** First day of the last 4 weeks. */
  recentFrom: string;
  /** Weeks with receipts. */
  weeks: number;
  /** Home bakers and walk-ins. */
  home: PairSegment;
  /** Trade (wholesale) receipts, mined apart. */
  trade: PairSegment;
}

/**
 * Pairs bought together more than chance (spec "Product association mining"). Receipts before `asOf`;
 * items on at least `minItemReceipts` (5) receipts; one-sided Mantel-Haenszel test stratified by week and
 * basket size, closed form with continuity correction, exact conditional form when the counts are small
 * (Fisher's exact when one stratum carries the pair); Benjamini-Hochberg at
 * `fdr` (10%) over every pair of tested items; at least `minBoth` (5) receipts with both. A pair found
 * before the last 4 weeks and holding in them is a rule; anything else that passes is an early sign.
 * Trade receipts are mined apart. `published`: the shop's published sets; for each, receipts with its
 * POS key are left out of its own pair's test.
 */
export function findPairRules(input: {
  receipts: BasketReceipt[];
  /** YYYY-MM-DD: receipts before this day are mined. */
  asOf: string;
  fdr?: number;
  minItemReceipts?: number;
  minBoth?: number;
  published?: { a: string; b: string; key: string | null }[];
  /** Default true. false = one pooled table (Fisher): only to show what the strata prevent; never for the Owner. */
  stratify?: boolean;
}): PairMining {
  return pairRulesIn(input);
}

export { wilsonLowerBound };
