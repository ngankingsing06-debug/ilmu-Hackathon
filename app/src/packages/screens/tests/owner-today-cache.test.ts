// Today on a shop of real size (the sample shop: 163 products, months of receipts). Its sell-outs read nine weeks
// of sales lines and its numbers the week's sales: kept until a report input changes (sales, stock, products,
// orders, prices), so opening Today again is quick, and an import shows on the next look.
import { describe, expect, it } from "vitest";
import { openDb, type Db, type Session } from "../../db/index.js";
import { bellAlerts } from "../index.js";
import { openDemoStore } from "../demo-store.js";
import { loadSampleShopForJudges } from "../shop-story.js";
import { openShopStore } from "../shop.js";

// 13:12 on Mon 7 Dec in the shop: the sample shop's receipts end on Fri 4 Dec.
const NOW = () => new Date("2026-12-07T05:12:00Z");
const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";
const SACK = "SMP-Bintang Gandum Plain flour 25 kg sack";
const FLOUR = "Baker's Choice Cake Flour 1 kg";

/** The store's database, counting what it reads from sales lines: queries and rows. */
function counting(base: Db) {
  const read = { queries: 0, rows: 0 };
  const counted = (session: Session): Session => ({
    actor: session.actor,
    query: async <T,>(sql: string, params?: unknown[]) => {
      const rows = await session.query<T>(sql, params);
      if (/\bsales_lines\b/.test(sql)) {
        read.queries++;
        read.rows += rows.length;
      }
      return rows;
    },
    transaction: (fn) => session.transaction((tx) => fn(counted(tx))),
  });
  const db: Db = { as: (actor) => counted(base.as(actor)), close: () => base.close() };
  return { db, read };
}

async function sampleShop() {
  const { db, read } = counting(await openDb());
  const store = await openShopStore({ db, now: NOW, env: {} });
  await loadSampleShopForJudges(store, db, { receipts: "recent" });
  /** What one call read from sales lines. */
  const cost = async <T,>(call: () => Promise<T>) => {
    const before = { ...read };
    const result = await call();
    return { result, queries: read.queries - before.queries, rows: read.rows - before.rows };
  };
  return { store, cost };
}

describe("Today on a shop of real size", () => {
  it("reads the weeks of sales once, until an import", { timeout: 180_000 }, async () => {
    const { store, cost } = await sampleShop();
    const first = await cost(() => store.owner().today());
    expect(first.result.sellOuts).toEqual({ scope: "recent", items: [] });
    expect(first.rows).toBeGreaterThan(1_000);

    // Nothing changed: the same answer, without the weeks of sales lines again (only today's, for the day's numbers).
    const again = await cost(() => store.owner().today());
    expect(again.result).toEqual(first.result);
    expect(again.rows).toBeLessThan(100);
    // The Owner's minutes beacon is no report input: it keeps what Today read.
    await store.owner().recordForeground(60, "/owner");
    expect((await cost(() => store.owner().today())).rows).toBeLessThan(100);

    // An import is: the sales are read again (by the import's new plan, and Today's next look shares that read).
    const imported = await cost(() => store.owner().importPos(`${HEAD}T1,2026-12-07T10:00:00+08:00,${SACK},2,95.00\n`));
    const after = await cost(() => store.owner().today());
    expect(imported.rows + after.rows).toBeGreaterThan(1_000);
    expect(after.result.posSynced).toBe(true);
    expect(after.result.sales).toMatchObject({ revenue: 190, units: 2 });
    await store.close();
  });

  // The Buy list is worked out again after a Supplier's quote, a delivery or a season buy, and rewrites its draft
  // orders: they are no sales, so the weeks of sales Today read stay.
  it("the Buy list rewriting its drafts keeps the weeks of sales Today read", { timeout: 180_000 }, async () => {
    const { store, cost } = await sampleShop();
    const first = await cost(() => store.owner().today());
    expect(first.rows).toBeGreaterThan(1_000);
    const before = (await store.owner().whatToBuy()).orders;
    const buy = await store.owner().setSeasonBuy("Christmas");
    expect(buy.orders.map((o) => o.id)).not.toEqual(before.map((o) => o.id));
    const again = await cost(() => store.owner().today());
    expect(again.result).toEqual(first.result);
    expect(again.rows).toBeLessThan(100);
    await store.close();
  });

  it("a sale imported for a sell-out day changes that sell-out on the next look", { timeout: 180_000 }, async () => {
    // The retail demo has a planted sell-out: the cake flour, gone at 15:42 on Tue 24 Nov.
    const store = await openDemoStore({ retail: true });
    const before = (await store.owner().today()).sellOuts;
    expect(before.items).toContainEqual(expect.objectContaining({ product: FLOUR, date: "2026-11-24", soldOutAt: "15:42", sold: 38 }));

    const early = `${HEAD}X1,2026-11-24T09:00:00+08:00,${FLOUR},2,7.90\n`;
    await store.owner().importPos(early);
    const after = (await store.owner().today()).sellOuts;
    expect(after).not.toEqual(before);
    // The same as a store that never had the old answer.
    const fresh = await openDemoStore({ retail: true });
    await fresh.owner().importPos(early);
    expect(after).toEqual((await fresh.owner().today()).sellOuts);
    await Promise.all([store.close(), fresh.close()]);
  });

  // The bell asks on every page the Owner opens and every 15 seconds: it carries no insight (overstock, slow
  // sellers, bundles), so it never needs the weeks of sales they are worked out from.
  it("the bell carries what the Actions page does for the bell, without reading weeks of sales", { timeout: 180_000 }, async () => {
    const { store, cost } = await sampleShop();
    const bell = await cost(() => store.owner().workspace.bell());
    expect(bell.queries).toBe(0);
    expect(bell.result).toEqual(bellAlerts(await store.owner().workspace.alerts()));
    expect(bell.result.map((a) => a.kind)).toContain("sync");

    // A change on the Actions page shows in the bell as well.
    await store.owner().importPos(`${HEAD}T1,2026-12-07T10:00:00+08:00,${SACK},2,95.00\n`);
    const after = await cost(() => store.owner().workspace.bell());
    expect(after.queries).toBe(0);
    expect(after.result).toEqual(bellAlerts(await store.owner().workspace.alerts()));
    expect(after.result.map((a) => a.kind)).not.toContain("sync");
    await store.close();
  });

  it("the week's numbers are read once, and an import changes them on the next look", { timeout: 180_000 }, async () => {
    const { store, cost } = await sampleShop();
    const first = await cost(() => store.owner().workspace.overview());
    expect(first.queries).toBeGreaterThan(0);
    const again = await cost(() => store.owner().workspace.overview());
    expect(again.result).toEqual(first.result);
    expect(again.queries).toBe(0);

    await store.owner().importPos(`${HEAD}T1,2026-12-07T10:00:00+08:00,${SACK},2,95.00\n`);
    const after = await store.owner().workspace.overview();
    expect(after.week.at(-1)).toEqual({ date: "2026-12-07", units: 2 });
    expect(after.daily[0]).toMatchObject({ date: "2026-12-07", units: 2, revenue: 190, receipts: 1 });
    await store.close();
  });
});
