// Ticket real-shop/10 at the store seam, on the whole sample shop imported through the real POS import:
// the Owner's "New set found" offers a planted pair, never a chance, festival-only or bundle pair; the
// Owner publishes a set with a POS key at a price within the limit; "Not now" moves on; Staff get nothing.
import { beforeAll, describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF, type Db } from "../../db/index.js";
import { webSetsFor } from "../../web-sets/index.js";
import { DEFAULT_SEED, generateSampleShop } from "../../sample-shop/index.js";
import { loadSampleShop } from "../../sample-shop/load.js";
import { openShopStore, type OwnerSetsPage, type ShopStore } from "../shop.js";

const shop = generateSampleShop({ seed: DEFAULT_SEED });
const planted = (id: string) => shop.groundTruth.items.find((i) => i.id === id)!.planted as any;
const same = (x: { from: string; to: string } | { a: string; b: string }, a: string, b: string) => {
  const [p, q] = "from" in x ? [x.from, x.to] : [x.a, x.b];
  return (p === a && q === b) || (p === b && q === a);
};

describe("New set found, on the sample shop", { timeout: 120_000 }, () => {
  let db: Db;
  let store: ShopStore;
  let first: OwnerSetsPage;
  beforeAll(async () => {
    db = await openDb();
    await loadSampleShop(db, shop);
    // The day after the sample's last receipt (Fri 4 Dec 2026), in the evening.
    store = await openShopStore({ db, now: () => new Date("2026-12-05T20:00:00+08:00") });
    first = await store.sets().page();
  }, 300_000);

  test("the set offered is a planted pair; the 8-inch tin and board is among the rules", () => {
    console.log(`mining through the database: ${first.ms} ms; ${first.mining.home.receipts} home receipts, ${first.mining.trade.receipts} trade`);
    expect(first.ms).toBeLessThan(15_000);
    // The last 4 weeks end with the last day the imports cover (Fri 4 Dec), not with today.
    expect(first.mining.asOf).toBe("2026-12-05");
    const bags = planted("pair.piping-bags-nozzle"), tin = planted("pair.tin-board-8in");
    expect(same(first.found!, bags.a.product, bags.b.product)).toBe(true);
    expect(first.more.some((s) => same(s, tin.a.product, tin.b.product))).toBe(true);
    // Priced at the Owner's limit (5% by default), rounded up to 10 sen.
    expect(first.cap).toBe(5);
    expect(Math.round(first.found!.saving * 100)).toBeLessThanOrEqual(Math.floor(first.found!.total * 5));
  });

  test("no chance pair, festival-only pair, base-rate pair or POS bundle part is a rule or an early sign", () => {
    const shown = [...first.mining.home.rules, ...first.mining.home.earlySigns];
    const names = new Map(shop.files["catalogue.csv"]!.split("\n").slice(1).filter(Boolean).map((l) => [l.split(",")[0]!, l.split(",")[1]!]));
    for (const [x, y] of planted("pair.chance-pairs").pairs as [string, string][]) expect(shown.filter((r) => same(r, names.get(x)!, names.get(y)!))).toEqual([]);
    for (const id of ["pair.lotus-cookie-jar-festival-only", "pair.butter-sugar-base-rate"]) {
      const { a, b } = planted(id);
      expect(shown.filter((r) => same(r, a.product, b.product))).toEqual([]);
    }
    const tart = planted("pair.tart-mould-jam-cny");
    expect(first.mining.home.rules.filter((r) => same(r, tart.a.product, tart.b.product))).toEqual([]);
    const bundle = planted("pair.bundle-code");
    const kit = [bundle.bundle.product, ...bundle.parts.map((p: { product: string }) => p.product)];
    expect([...shown, ...first.mining.trade.rules].filter((r) => kit.includes(r.from) && kit.includes(r.to))).toEqual([]);
    const early = planted("pair.early-sign");
    expect(first.mining.home.earlySigns.some((r) => same(r, early.a.product, early.b.product))).toBe(true);
    const trade = planted("pair.trade-only");
    expect(first.mining.trade.rules.some((r) => same(r, trade.a.product, trade.b.product))).toBe(true);
  });

  test("the Owner publishes the tin and board with a POS key; it is live, priced in code, and no longer offered", async () => {
    const tin = planted("pair.tin-board-8in");
    const set = await store.sets().publish({ a: tin.b.product, b: tin.a.product, discountPercent: 5, posKey: "TIN-BOARD" });
    expect(set).toMatchObject({ posKey: "TIN-BOARD", discountPercent: 5, capPercent: 5, publishedBy: "Owner" });
    const offered = first.more.find((s) => same(s, tin.a.product, tin.b.product))!;
    expect([set.itemsTotal, set.price, set.saving]).toEqual([offered.total, offered.price, offered.saving]);
    expect(set.evidence).toMatchObject({ from: tin.a.product, to: tin.b.product });
    expect(set.evidenceText).toMatch(/^\d+ in 10 receipts with the first item also have the second; across the shop, \d+ in 100 do\.$/);
    const after = await store.sets().page();
    expect(after.live).toMatchObject([{ id: set.id, now: "rule" }]);
    expect(after.more.some((s) => same(s, tin.a.product, tin.b.product))).toBe(false);
    const log = await db.as(OWNER).query<{ reason: string }>(`select reason from agent_events where kind = 'owner_tap' order by id desc limit 1`);
    expect(log[0]!.reason).toMatch(/^Published a set: .* at RM \d+\.\d0$/);
  });

  test("a pair that is not a rule now cannot be published; above the limit is refused", async () => {
    const lotus = planted("pair.lotus-cookie-jar-festival-only");
    await expect(store.sets().publish({ a: lotus.a.product, b: lotus.b.product, discountPercent: 0, posKey: null })).rejects.toThrow(/not a rule/);
    const bags = planted("pair.piping-bags-nozzle");
    await expect(store.sets().publish({ a: bags.a.product, b: bags.b.product, discountPercent: 6, posKey: null })).rejects.toThrow(/limit/);
  });

  test("Not now: the next rule is offered instead; Staff cannot read sets", async () => {
    const before = await store.sets().page();
    await store.sets().notNow(before.found!.a, before.found!.b);
    const after = await store.sets().page();
    expect(after.found === null || !same(after.found, before.found!.a, before.found!.b)).toBe(true);
    await expect(webSetsFor(db.as(STAFF)).live()).rejects.toThrow(/Owner/);
  });
});
