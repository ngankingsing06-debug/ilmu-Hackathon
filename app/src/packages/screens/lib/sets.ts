/**
 * "New set found" (ticket real-shop/10; board 2 screen 8) and the pairs in Sales intelligence. The numbers
 * come from the insights package's mining (code); this file picks the set to offer, prices it within the
 * Owner's limit and words the evidence from the numbers. Owner only; the real shop only.
 */
import type { Bakery } from "../../day/index.js";
import { OWNER, type Db } from "../../db/index.js";
import { findPairRules, type BasketReceipt, type PairMining, type PairRule } from "../../insights/index.js";
import { setPrice, webSetsFor, type WebSet } from "../../web-sets/index.js";

/** "6 in 10" for a share of 10% or more, else "3 in 100" (at least 1). Receipts, never customers. */
export function inTen(share: number): { count: number; of: 10 | 100 } {
  return share >= 0.095 ? { count: Math.round(share * 10), of: 10 } : { count: Math.max(1, Math.round(share * 100)), of: 100 };
}

/** The line customers see, in English (kept with the set; the screens word it per language from the numbers). */
export function evidenceLine(rule: Pick<PairRule, "confidence" | "baseRate">): string {
  const c = inTen(rule.confidence), b = inTen(rule.baseRate);
  return `${c.count} in ${c.of} receipts with the first item also have the second; across the shop, ${b.count} in ${b.of} do.`;
}

export interface FoundSet {
  /** The pair as the Owner reads it: "customers who buy `a` also buy `b`" (the stronger direction). */
  a: string;
  b: string;
  rule: PairRule;
  /** The other direction, when it is listed too. */
  reverse: PairRule | null;
  /** At the Owner's limit. */
  total: number;
  price: number;
  saving: number;
  discountPercent: number;
}

export interface PublishedSet extends WebSet {
  /** The weekly re-check (its own receipts left out): still a rule, an early sign, or not found any more. */
  now: "rule" | "early-sign" | "not-found";
}

export interface OwnerSetsPage {
  /** The Owner's limit, in percent. */
  cap: number;
  /** The best rule not yet published or put off: the "New set found" card. null: none passes. */
  found: FoundSet | null;
  /** Further rules that could be sets, best first. */
  more: FoundSet[];
  live: PublishedSet[];
  /** Everything mined: rules and early signs for home bakers, trade rules apart. */
  mining: PairMining;
  /** How long the mining took (ms), for the team. */
  ms: number;
}

export interface OwnerSets {
  page(): Promise<OwnerSetsPage>;
  /** Re-mines first: only a current home-baker rule can be published. The price is computed here. */
  publish(input: { a: string; b: string; discountPercent: number; posKey: string | null }): Promise<WebSet>;
  notNow(a: string, b: string): Promise<void>;
  unpublish(id: number): Promise<void>;
  setCap(percent: number): Promise<void>;
}

const pairKey = (a: string, b: string) => [a, b].sort().join("\u0000");

/** Reading every receipt takes seconds: kept per database until the receipts change (mining itself is quick). */
const cache = new WeakMap<Db, { key: string; baskets: BasketReceipt[]; last?: { key: string; mining: PairMining } }>();

export function setsScreens(bakery: Bakery, db: Db, options: { now: () => string; today: () => string }): OwnerSets {
  const owner = db.as(OWNER);
  const sets = webSetsFor(owner);
  const log = bakery.events(OWNER);

  async function mine(live: WebSet[]): Promise<{ mining: PairMining; ms: number }> {
    // The last 4 weeks are the last 4 weeks the POS imports cover: a late import must not empty them.
    const covered = await bakery.sales(OWNER).coveredUntil();
    const tomorrow = addDaysTo(options.today(), 1);
    const asOf = covered && addDaysTo(covered, 1) < tomorrow ? addDaysTo(covered, 1) : tomorrow;
    const [{ n, last }] = (await owner.query<{ n: number; last: number | null }>(`select count(*)::int as n, max(id)::int as last from sales_lines`)) as [{ n: number; last: number | null }];
    // Online orders are baskets too, and a matched one changes its POS receipt's basket (ticket real-shop/11).
    const [{ online }] = (await owner.query<{ online: string }>(`select count(*) || ':' || count(pos_receipt_id) as online from online_orders where status in ('picked_up', 'handed_over')`)) as [{ online: string }];
    const key = JSON.stringify([asOf, n, last, online]);
    const started = performance.now();
    let hit = cache.get(db);
    if (hit?.key !== key) {
      hit = { key, baskets: await bakery.insights(OWNER).baskets({ asOf }) };
      cache.set(db, hit);
    }
    const published = live.map((s) => ({ a: s.a, b: s.b, key: s.posKey }));
    const minedKey = JSON.stringify(published);
    if (hit.last?.key !== minedKey) hit.last = { key: minedKey, mining: findPairRules({ receipts: hit.baskets, asOf, published }) };
    return { mining: hit.last.mining, ms: Math.round(performance.now() - started) };
  }

  /** Each home-baker rule pair once, its stronger direction first, priced at `cap`. */
  async function candidates(mining: PairMining, cap: number): Promise<FoundSet[]> {
    const prices = new Map((await owner.query<{ name: string; price: string }>(`select name, price from products`)).map((p) => [p.name, Number(p.price)]));
    const byPair = new Map<string, FoundSet>();
    for (const rule of mining.home.rules) {
      const k = pairKey(rule.from, rule.to);
      const seen = byPair.get(k);
      if (seen) { seen.reverse ??= rule; continue; }
      const pa = prices.get(rule.from) ?? 0, pb = prices.get(rule.to) ?? 0;
      if (pa <= 0 || pb <= 0) continue;
      const { total, price, saving } = setPrice({ prices: [pa, pb], discountPercent: cap });
      byPair.set(k, { a: rule.from, b: rule.to, rule, reverse: null, total, price, saving, discountPercent: cap });
    }
    return [...byPair.values()];
  }

  return {
    async page() {
      const [cap, live, dismissed] = await Promise.all([sets.cap(), sets.live(), sets.dismissed()]);
      const { mining, ms } = await mine(live);
      const taken = new Set([...live.map((s) => pairKey(s.a, s.b)), ...dismissed.map(([a, b]) => pairKey(a, b))]);
      const open = (await candidates(mining, cap)).filter((c) => !taken.has(pairKey(c.a, c.b)));
      const status = (s: WebSet): PublishedSet["now"] => {
        const match = (r: PairRule) => pairKey(r.from, r.to) === pairKey(s.a, s.b);
        return mining.home.rules.some(match) ? "rule" : mining.home.earlySigns.some(match) ? "early-sign" : "not-found";
      };
      return { cap, found: open[0] ?? null, more: open.slice(1), live: live.map((s) => ({ ...s, now: status(s) })), mining, ms };
    },

    async publish({ a, b, discountPercent, posKey }) {
      const [cap, live] = await Promise.all([sets.cap(), sets.live()]);
      const { mining } = await mine(live);
      const found = (await candidates(mining, cap)).find((c) => pairKey(c.a, c.b) === pairKey(a, b));
      if (!found) throw new Error("This pair is not a rule in the receipts now, so it cannot be published as a set");
      const r = found.rule;
      const set = await sets.publish({
        a: found.a, b: found.b, discountPercent, posKey, at: options.now(),
        evidenceText: evidenceLine(r),
        evidence: {
          from: r.from, to: r.to, both: r.both, withFrom: r.withFrom, withTo: r.withTo, receipts: r.receipts,
          confidence: r.confidence, baseRate: r.baseRate, wilsonLow: r.wilsonLow, score: r.score, lift: r.lift, p: r.p,
          recent: r.recent, weeks: mining.weeks, asOf: mining.asOf, tradeApart: mining.trade.receipts, tested: mining.home.tested,
        },
      });
      await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: `Published a set: ${found.a} + ${found.b} at RM ${set.price.toFixed(2)}`, subject: { setId: set.id } });
      return set;
    },

    async notNow(a, b) {
      await sets.notNow(a, b, options.now());
      await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: `Not now for the set ${a} + ${b}` });
    },

    async unpublish(id) {
      await sets.unpublish(id, options.now());
      await log.record({ kind: "owner_tap", by: "person", at: options.now(), reason: "Took a set off the shop", subject: { setId: id } });
    },

    setCap: (percent) => sets.setCap(percent),
  };
}

function addDaysTo(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}
