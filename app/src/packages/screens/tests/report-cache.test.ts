// The Owner's reports are cached per database snapshot (screens/lib/report-cache, merged from the Stockvia UI
// branch): a POS import and its Undo change what Reports say on the next read, and the shop's decimal
// quantities are not rounded to whole packs on the way.
import { describe, expect, test } from "vitest";
import { OWNER, openDb, type Db, type Session } from "../../db/index.js";
import { openShopStore } from "../shop.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";
const CSV = `${HEAD}R1,2026-12-06T10:00:00+08:00,SMP-Glaze,1.5,6.00\nR2,2026-12-06T11:00:00+08:00,SMP-Glaze,2.25,6.00\n`;

describe("the report cache in the shop store", () => {
  test("an import shows at once, decimals kept, and Undo takes it back out", async () => {
    const db = await openDb();
    const store = await openShopStore({ db, now: () => new Date("2026-12-06T21:00:00+08:00") });
    const reports = () => store.owner().workspace.reports(7);
    expect((await reports()).daily).toEqual([]);
    // A second read with nothing changed is served from the same snapshot and says the same.
    expect((await reports()).daily).toEqual([]);

    const { token } = await store.setup().makeLink("POS computer");
    await store.upload.send(token, CSV);
    expect((await reports()).daily).toEqual([{ date: "2026-12-06", units: 3.75, revenue: 22.5, receipts: 2 }]);
    expect((await store.owner().workspace.overview()).bestSellers).toEqual([{ product: "SMP-Glaze", units: 3.75 }]);

    const [listed] = await store.setup().imports();
    await store.setup().undoImport(listed!.id);
    expect((await reports()).daily).toEqual([]);
  });

  // The Owner's pages send a foreground-minutes beacon every minute (agent_events): that write is not a report
  // input, so it must not throw the cached reports away. A sales import, its Undo, a product or a stock change is.
  test("the minutes beacon keeps the cached reports; an import and its Undo clear them", async () => {
    const base = await openDb();
    let reads = 0;
    const counted = (session: Session): Session => ({
      actor: session.actor,
      query: (sql, params) => { reads++; return session.query(sql, params); },
      transaction: (fn) => session.transaction((tx) => fn(counted(tx))),
    });
    const db: Db = { as: (actor) => counted(base.as(actor)), close: () => base.close() };
    const store = await openShopStore({ db, now: () => new Date("2026-12-06T21:00:00+08:00") });
    const reports = () => store.owner().workspace.reports(7);
    const { token } = await store.setup().makeLink("POS computer");
    await store.upload.send(token, CSV);
    await reports();
    const cost = async () => { const before = reads; const report = await reports(); return { queries: reads - before, report }; };
    const cached = (await cost()).queries;

    await store.owner().recordForeground(60, "/owner");
    const afterBeacon = await cost();
    expect(afterBeacon.queries).toBe(cached);
    expect(afterBeacon.report.daily).toEqual([{ date: "2026-12-06", units: 3.75, revenue: 22.5, receipts: 2 }]);

    await store.upload.send(token, `${HEAD}R3,2026-12-06T12:00:00+08:00,SMP-Glaze,1,6.00\n`);
    const afterImport = await cost();
    expect(afterImport.queries).toBeGreaterThan(cached);
    expect(afterImport.report.daily).toEqual([{ date: "2026-12-06", units: 4.75, revenue: 28.5, receipts: 3 }]);

    const [latest] = await store.setup().imports();
    await store.setup().undoImport(latest!.id);
    const afterUndo = await cost();
    expect(afterUndo.queries).toBeGreaterThan(cached);
    expect(afterUndo.report.daily).toEqual([{ date: "2026-12-06", units: 3.75, revenue: 22.5, receipts: 2 }]);
  });

  // Migration 0041: the weeks of sales are kept across order and price writes (the Buy list rewrites its drafts
  // often), and read again after any write to a sale, an import, a product, a stock item or a stock movement.
  // Seen through the bell: the days with sales it checks are one of those reads.
  test("the sales reads move on a sales, product or stock write, and stay on an order or a price", async () => {
    const base = await openDb();
    let salesReads = 0;
    const counted = (session: Session): Session => ({
      actor: session.actor,
      query: (sql, params) => { if (/\bsales_receipts\b/.test(sql)) salesReads++; return session.query(sql, params); },
      transaction: (fn) => session.transaction((tx) => fn(counted(tx))),
    });
    const db: Db = { as: (actor) => counted(base.as(actor)), close: () => base.close() };
    const store = await openShopStore({ db, now: () => new Date("2026-12-06T21:00:00+08:00") });
    const today = "2026-12-06";
    const o = base.as(OWNER);
    /** Whether the bell read the sales again. */
    const readAgain = async () => { const before = salesReads; await store.owner().workspace.bell(); return salesReads > before; };
    const [{ id: supplier }] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ('Supplier S', '60111000009', 2) returning id`) as [{ id: number }];
    const [{ id: item }] = await o.query<{ id: number }>(`insert into ingredients (name, unit, default_supplier_id) values ('Flour 1 kg', 'pcs', $1) returning id`, [supplier]) as [{ id: number }];
    await store.owner().workspace.bell();
    expect(await readAgain()).toBe(false);

    // Orders, prices and festive days: the same sales reads.
    const [{ id: order }] = await o.query<{ id: number }>(`insert into purchase_orders (supplier_id, needed_from, deliver_on) values ($1, '2026-12-08', '2026-12-08') returning id`, [supplier]) as [{ id: number }];
    await o.query(`insert into purchase_order_lines (order_id, ingredient_id, quantity, explanation) values ($1, $2, 10, 'test')`, [order, item]);
    await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 3.2, $3)`, [supplier, item, today]);
    await o.query(`insert into festive_days (day, name, factor) values ('2026-12-25', 'Christmas', 1.5)`);
    expect(await readAgain()).toBe(false);

    // Each sales input: read again.
    for (const write of [
      `update ingredients set name = name where id = ${item}`,
      `insert into products (name, price) values ('Bun', 2.5)`,
      `insert into stock_movements (ingredient_id, quantity, kind, occurred_at) values (${item}, 5, 'adjustment', now())`,
      `insert into pos_imports (source, covers_from, covers_to, receipts, lines) values ('owner', '${today}', '${today}', 0, 0)`,
      `insert into sales_receipts (pos_receipt_id, sold_at) values ('R9', '2026-12-06T10:00:00+08:00')`,
      `insert into sales_lines (receipt_id, product_id, quantity, unit_price) select max(r.id), max(p.id), 1, 2.5 from sales_receipts r, products p`,
    ]) {
      await o.query(write);
      expect(await readAgain(), write).toBe(true);
      expect(await readAgain(), write).toBe(false);
    }
  });
});
