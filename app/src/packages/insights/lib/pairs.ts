import type { BasketReceipt, PairMining, PairRule, PairSegment } from "../index.js";

const Z95 = 1.959964;
const DAY_MS = 86_400_000;

const dayNumber = (date: string) => Math.round(Date.parse(`${date}T00:00:00Z`) / DAY_MS);
/** Weeks back from `asOf`: week 0 is the 7 days before it, so the last 4 weeks are weeks 0-3 exactly. */
const weeksBack = (asOf: string, date: string) => Math.floor((dayNumber(asOf) - 1 - dayNumber(date)) / 7);
const RECENT_WEEKS = 4;
const addDays = (date: string, days: number) => new Date((dayNumber(date) + days) * DAY_MS).toISOString().slice(0, 10);

/** Lower end of the Wilson 95% score interval for k successes in n. */
export function wilsonLowerBound(k: number, n: number): number {
  if (n === 0) return 0;
  const p = k / n, z2 = Z95 * Z95;
  const low = (p + z2 / (2 * n) - Z95 * Math.sqrt((p * (1 - p)) / n + z2 / (4 * n * n))) / (1 + z2 / n);
  return Math.max(0, low);
}

/** Complementary error function (Numerical Recipes erfcc, fractional error below 1.2e-7). */
function erfc(x: number): number {
  const z = Math.abs(x), t = 1 / (1 + 0.5 * z);
  const r = t * Math.exp(-z * z - 1.26551223 + t * (1.00002368 + t * (0.37409196 + t * (0.09678418 + t * (-0.18628806 + t * (0.27886807 +
    t * (-1.13520398 + t * (1.48851587 + t * (-0.82215223 + t * 0.17087277)))))))));
  return x >= 0 ? r : 2 - r;
}
/** P(Z > z) for a standard normal Z. */
const upperNormal = (z: number) => 0.5 * erfc(z / Math.SQRT2);

const logFactorials: number[] = [0];
function logFactorial(n: number): number {
  for (let i = logFactorials.length; i <= n; i++) logFactorials.push(logFactorials[i - 1]! + Math.log(i));
  return logFactorials[n]!;
}
const logChoose = (n: number, k: number) => logFactorial(n) - logFactorial(k) - logFactorial(n - k);

/** One stratum's counts for a pair (a week and a basket size): receipts, with A, with B, with both. */
interface Stratum { week: number; n: number; a: number; b: number; both: number }

/**
 * Strata are week × basket size. Big baskets hold more of everything, so mixing them with small ones makes
 * any two items look paired (on the sample shop: festival items on home bakers' big receipts beside one-item
 * walk-ins). A receipt with one product cannot hold a pair at all and is left out of the test (it still
 * counts for confidence and base rate).
 */
const SIZE_BANDS = 4;
const sizeBand = (size: number) => (size <= 1 ? -1 : size === 2 ? 0 : size === 3 ? 1 : size <= 5 ? 2 : 3);

/** The hypergeometric distribution of receipts with both in one stratum, from its lowest possible value. */
function hypergeometric(s: Stratum): { low: number; pmf: number[] } {
  const low = Math.max(0, s.a + s.b - s.n), high = Math.min(s.a, s.b);
  const pmf: number[] = [];
  for (let x = low; x <= high; x++) pmf.push(Math.exp(logChoose(s.a, x) + logChoose(s.n - s.a, s.b - x) - logChoose(s.n, s.b)));
  return { low, pmf };
}

/**
 * Exact conditional test: P(Σ both ≥ observed) when each stratum's count is hypergeometric given its margins.
 * The strata's distributions are convolved, cut at observed − 1 (only P(Σ < observed) is needed).
 */
function exactUpper(strata: Stratum[], observed: number): number {
  let below = [1]; // below[t] = P(Σ so far = t), for t < observed
  for (const s of strata) {
    const { low, pmf } = hypergeometric(s);
    const next = new Array<number>(Math.min(observed, below.length + low + pmf.length - 1)).fill(0);
    below.forEach((q, t) => {
      if (q === 0) return;
      for (let i = 0; i < pmf.length && t + low + i < observed; i++) next[t + low + i]! += q * pmf[i]!;
    });
    below = next;
    if (!below.length) return 1;
  }
  return Math.min(1, Math.max(0, 1 - below.reduce((n, q) => n + q, 0)));
}

/** Below this many receipts with both expected by chance, the exact conditional form is used. */
const EXACT_BELOW_EXPECTED = 10;

/**
 * One-sided Cochran-Mantel-Haenszel test over the strata: the closed form with continuity correction, or
 * its exact conditional form when the counts are small (with a single stratum that is Fisher's exact
 * test). The normal approximation understates the tail of a rare pair, which would show chance pairs.
 */
function stratifiedP(strata: Stratum[]): number {
  const informative = strata.filter((s) => s.n > 1 && s.a > 0 && s.a < s.n && s.b > 0 && s.b < s.n);
  if (informative.length === 0) return 1;
  let observed = 0, expected = 0, variance = 0;
  for (const s of informative) {
    observed += s.both;
    expected += (s.a * s.b) / s.n;
    variance += (s.a * (s.n - s.a) * s.b * (s.n - s.b)) / (s.n * s.n * (s.n - 1));
  }
  if (observed <= expected) return 1;
  if (informative.length === 1 || expected < EXACT_BELOW_EXPECTED) return exactUpper(informative, observed);
  return upperNormal((observed - expected - 0.5) / Math.sqrt(variance));
}

/** A receipt reduced to what mining needs: its week, stratum (-1: left out of the test) and tested items (ascending). */
interface Basket { week: number; stratum: number; items: number[]; products: Set<string> }

/** Benjamini-Hochberg: the largest rank r with p(r) ≤ r/m · q; every test up to r is a discovery. */
function discoveries<T extends { p: number; key: number }>(tests: T[], family: number, fdr: number): Set<number> {
  const sorted = [...tests].sort((x, y) => x.p - y.p || x.key - y.key);
  let cut = 0;
  sorted.forEach((t, r) => { if (t.p <= ((r + 1) / family) * fdr) cut = r + 1; });
  return new Set(sorted.slice(0, cut).map((t) => t.key));
}

function mineSegment(input: {
  receipts: BasketReceipt[];
  asOf: string;
  fdr: number;
  minItemReceipts: number;
  minBoth: number;
  published: { a: string; b: string; key: string | null }[];
  stratify: boolean;
}): PairSegment {
  const { receipts, asOf, fdr, minItemReceipts, minBoth, stratify } = input;
  const baskets0 = receipts.map((r) => {
    const products = new Set(r.products), week = weeksBack(asOf, r.date), band = sizeBand(products.size);
    // Not stratified: one table, every receipt in it (pooled Fisher; only to show what stratifying prevents).
    if (!stratify) return { week, stratum: (RECENT_WEEKS + 1) * SIZE_BANDS, products };
    return { week, stratum: band < 0 ? -1 : week * SIZE_BANDS + band, products };
  });

  // Items tested: on at least `minItemReceipts` receipts each (their own count, not the pair's).
  const own = new Map<string, number>();
  for (const b of baskets0) for (const p of b.products) own.set(p, (own.get(p) ?? 0) + 1);
  const names = [...own].filter(([, n]) => n >= minItemReceipts).map(([p]) => p).sort();
  const index = new Map(names.map((p, i) => [p, i]));
  const K = names.length;
  const baskets: Basket[] = baskets0.map((b) => ({ ...b, items: [...b.products].flatMap((p) => (index.has(p) ? [index.get(p)!] : [])).sort((x, y) => x - y) }));

  // Per stratum: receipts and receipts with each item. Per pair: receipts with both, per stratum.
  const stratumReceipts = new Map<number, number>();
  const itemStrata: Map<number, number>[] = names.map(() => new Map());
  const pairStrata = new Map<number, Map<number, number>>();
  for (const b of baskets) {
    if (b.stratum < 0) continue;
    stratumReceipts.set(b.stratum, (stratumReceipts.get(b.stratum) ?? 0) + 1);
    for (const i of b.items) itemStrata[i]!.set(b.stratum, (itemStrata[i]!.get(b.stratum) ?? 0) + 1);
    for (let x = 0; x < b.items.length; x++) {
      for (let y = x + 1; y < b.items.length; y++) {
        const key = b.items[x]! * K + b.items[y]!;
        let strata = pairStrata.get(key);
        if (!strata) pairStrata.set(key, (strata = new Map()));
        strata.set(b.stratum, (strata.get(b.stratum) ?? 0) + 1);
      }
    }
  }
  const strataOf = (i: number, j: number, joint: Map<number, number>): Stratum[] => {
    const out: Stratum[] = [];
    for (const [stratum, a] of itemStrata[i]!) {
      const b = itemStrata[j]!.get(stratum);
      if (b) out.push({ week: Math.floor(stratum / SIZE_BANDS), n: stratumReceipts.get(stratum)!, a, b, both: joint.get(stratum) ?? 0 });
    }
    return out;
  };

  // A published set's own receipts (its POS key on them) are left out when its pair is re-checked.
  const keyFor = new Map<number, string>();
  for (const s of input.published) {
    if (!s.key || !index.has(s.a) || !index.has(s.b)) continue;
    const [i, j] = [index.get(s.a)!, index.get(s.b)!].sort((x, y) => x - y) as [number, number];
    keyFor.set(i * K + j, s.key);
  }
  const countsWithout = (i: number, j: number, key: string) => {
    const pi = names[i]!, pj = names[j]!;
    const n = new Map<number, number>(), a = new Map<number, number>(), b = new Map<number, number>(), both = new Map<number, number>();
    for (const r of baskets) {
      if (r.products.has(key) || r.stratum < 0) continue;
      const bump = (m: Map<number, number>) => m.set(r.stratum, (m.get(r.stratum) ?? 0) + 1);
      bump(n);
      const hasA = r.products.has(pi), hasB = r.products.has(pj);
      if (hasA) bump(a);
      if (hasB) bump(b);
      if (hasA && hasB) bump(both);
    }
    return [...a].flatMap(([stratum, ai]): Stratum[] => (b.has(stratum) ? [{ week: Math.floor(stratum / SIZE_BANDS), n: n.get(stratum)!, a: ai, b: b.get(stratum)!, both: both.get(stratum) ?? 0 }] : []));
  };

  // Every pair of tested items is in the false-discovery family; a pair never seen together has p = 1.
  // Three families: all the weeks (shown at all?), the weeks before the last 4 (found earlier?) and the last 4
  // weeks alone (a new pattern too recent to show over the whole history: an early sign at most).
  const tested = (K * (K - 1)) / 2;
  const scored: { key: number; i: number; j: number; p: number; pEarlier: number; pRecent: number; excludedKey: string | null }[] = [];
  for (const [key, joint] of pairStrata) {
    const i = Math.floor(key / K), j = key % K;
    const excludedKey = keyFor.get(key) ?? null;
    const strata = excludedKey ? countsWithout(i, j, excludedKey) : strataOf(i, j, joint);
    scored.push({
      key, i, j, excludedKey, p: stratifiedP(strata),
      pEarlier: stratifiedP(strata.filter((x) => x.week >= RECENT_WEEKS)),
      pRecent: stratifiedP(strata.filter((x) => x.week < RECENT_WEEKS)),
    });
  }
  const shown = discoveries(scored, tested, fdr);
  const foundBefore = discoveries(scored.map((x) => ({ key: x.key, p: x.pEarlier })), tested, fdr);
  const foundLately = discoveries(scored.map((x) => ({ key: x.key, p: x.pRecent })), tested, fdr);

  const rules: PairRule[] = [];
  const earlySigns: PairRule[] = [];
  for (const s of scored.filter((x) => shown.has(x.key) || foundLately.has(x.key))) {
    const pi = names[s.i]!, pj = names[s.j]!;
    const kept = s.excludedKey ? baskets.filter((r) => !r.products.has(s.excludedKey!)) : baskets;
    const count = (weeks: (week: number) => boolean) => {
      let n = 0, a = 0, b = 0, both = 0;
      for (const r of kept) {
        if (!weeks(r.week)) continue;
        n++;
        const hasA = r.products.has(pi), hasB = r.products.has(pj);
        if (hasA) a++;
        if (hasB) b++;
        if (hasA && hasB) both++;
      }
      return { n, a, b, both, lift: a && b ? (both * n) / (a * b) : null };
    };
    const all = count(() => true);
    if (all.both < minBoth) continue;
    const earlier = count((w) => w >= RECENT_WEEKS);
    const recent = count((w) => w < RECENT_WEEKS);
    // Found in the weeks before the last 4 (its own test there), and still holding in them (spec "Stability check").
    const foundEarlier = foundBefore.has(s.key) && earlier.both >= minBoth;
    // Not shown over the whole history: only a new pattern of the last 4 weeks, on its own 5 receipts, is listed.
    if (!shown.has(s.key) && (foundEarlier || recent.both < minBoth)) continue;
    const holds = recent.both >= 3 && (recent.lift ?? 0) > 1;
    for (const [from, to, withFrom, withTo] of [[pi, pj, all.a, all.b], [pj, pi, all.b, all.a]] as const) {
      const confidence = all.both / withFrom;
      const baseRate = withTo / all.n;
      const rule: PairRule = {
        from, to, both: all.both, withFrom, withTo, receipts: all.n,
        confidence, baseRate, wilsonLow: wilsonLowerBound(all.both, withFrom),
        score: wilsonLowerBound(all.both, withFrom) - baseRate,
        lift: (all.both * all.n) / (all.a * all.b), p: s.p,
        recent: { receipts: recent.n, both: recent.both, lift: recent.lift },
        status: foundEarlier && holds ? "rule" : "early-sign",
        sign: foundEarlier && holds ? null : foundEarlier ? "faded" : holds ? "new" : "thin",
        excludedReceiptsWith: s.excludedKey,
      };
      // A direction whose confidence, even at its lower bound, is no better than the base rate is no claim.
      if (rule.score <= 0) continue;
      (rule.status === "rule" ? rules : earlySigns).push(rule);
    }
  }
  const byScore = (x: PairRule, y: PairRule) => y.score - x.score || y.both - x.both || x.from.localeCompare(y.from) || x.to.localeCompare(y.to);
  return { receipts: receipts.length, items: K, tested, rules: rules.sort(byScore), earlySigns: earlySigns.sort(byScore) };
}

export function pairRulesIn(input: {
  receipts: BasketReceipt[];
  asOf: string;
  fdr?: number;
  minItemReceipts?: number;
  minBoth?: number;
  published?: { a: string; b: string; key: string | null }[];
  stratify?: boolean;
}): PairMining {
  const { receipts, asOf, fdr = 0.1, minItemReceipts = 5, minBoth = 5, published = [], stratify = true } = input;
  const recentFrom = addDays(asOf, -7 * RECENT_WEEKS);
  const inRange = receipts.filter((r) => r.date < asOf);
  const options = { asOf, fdr, minItemReceipts, minBoth, published, stratify };
  const weeks = new Set(inRange.map((r) => weeksBack(asOf, r.date))).size;
  return {
    asOf, recentFrom, weeks,
    home: mineSegment({ receipts: inRange.filter((r) => !r.trade), ...options }),
    trade: mineSegment({ receipts: inRange.filter((r) => r.trade), ...options }),
  };
}
