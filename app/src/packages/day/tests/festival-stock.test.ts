// Ticket real-shop/16 at the planning seam: the "CNY: what to stock" list and the season buy read the same
// numbers from the database. Two years of hand-made history (one receipt per product a day): butter sells 10
// a day, 27 a day in the CNY 2026 weeks (6 Jan – 16 Feb); the tart mould 2 and 10; a CNY jar only in those
// weeks (4 a day); flour 5 every day. Today Sat 5 Dec 2026, sales imported to Fri 4 Dec, Supplier lead 1 day.
import { describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { addDays, openBakery } from "../index.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";
const TODAY = "2026-12-05";
const inCny2026 = (d: string) => d >= "2026-01-06" && d <= "2026-02-16";

async function shop({ from = "2024-12-01", lead = 1 }: { from?: string; lead?: number } = {}) {
  const db = await openDb();
  const store = openBakery({ db, vision: mockVision({}), retail: true });
  const owner = db.as(OWNER);
  const [supplier] = await owner.query<{ id: number }>(
    `insert into suppliers (name, whatsapp, return_window_hours, lead_days) values ('Kedai Bekal', '60123456789', 24, $1) returning id`, [lead],
  );
  const add = async (name: string, category: string, { pack = 1, price = 10, cost = null as number | null, shelf = null as number | null } = {}) => {
    const p = await store.catalog(OWNER).addProduct({ name, category, unit: "pcs", packSize: pack, sellingPrice: price, supplierId: supplier!.id, safetyStock: 0, stockStartedOn: TODAY });
    if (cost !== null) await owner.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, $3, '2026-11-01')`, [supplier!.id, p.stockItemId, cost]);
    if (shelf !== null) await owner.query(`update ingredients set usual_shelf_days = $1 where id = $2`, [shelf, p.stockItemId]);
    return p;
  };
  const sell = async (rows: [string, (d: string) => number][]) => {
    let csv = HEAD;
    for (let d = from; d < TODAY; d = addDays(d, 1)) {
      rows.forEach(([product, units], i) => {
        const q = units(d);
        if (q > 0) csv += `R${i}-${d},${d}T12:00:00+08:00,${product},${q},10.00\n`;
      });
    }
    await store.sales(OWNER).importPosCsv(csv);
  };
  return { db, store, owner, supplierId: supplier!.id, add, sell };
}

async function cnyShop() {
  const s = await shop();
  const butter = await s.add("Butter 250g", "Butter", { pack: 40, price: 12, cost: 9.48, shelf: 60 });
  const mould = await s.add("Tart mould", "Tools", { pack: 12, price: 7.9, cost: 4.74 });
  const jar = await s.add("CNY cookie jar", "Festive packaging", { price: 3.5, cost: 1.925 });
  const flour = await s.add("Plain flour 1kg", "Flour", { cost: 2.4 });
  await s.sell([
    ["Butter 250g", (d) => (inCny2026(d) ? 27 : 10)],
    ["Tart mould", (d) => (inCny2026(d) ? 10 : 2)],
    ["CNY cookie jar", (d) => (inCny2026(d) ? 4 : 0)],
    ["Plain flour 1kg", () => 5],
  ]);
  await s.store.stock(OWNER).record({ ingredientId: butter.stockItemId, quantity: 100, kind: "received", occurredAt: "2026-12-04T20:00:00+08:00", expiryDate: "2027-12-31" });
  return { ...s, butter, mould, jar, flour };
}

describe("CNY: what to stock, from last year's CNY in the sales history", () => {
  test("each item's uplift, expected demand, order and top-up, with one plain line each", async () => {
    const s = await cnyShop();
    const cny = (await s.store.planning(OWNER).festivalStock({ today: TODAY, festival: "CNY" }))!;
    expect(cny).toMatchObject({ festival: "CNY", key: "cny", day1: "2027-02-06", window: { from: "2026-12-26", to: "2027-02-05" }, lastYear: { from: "2026-01-06", to: "2026-02-16" }, inHistory: true, salesTo: "2026-12-04" });
    const item = (name: string) => cny.items.find((i) => i.product === name)!;

    // Butter: ×2.7, trend 1 (as many sales a day as a year ago): 10 × 2.7 × 42 = 1,134 in the window.
    const butter = item("Butter 250g");
    expect([butter.demand.source, butter.demand.uplift, butter.demand.trend]).toEqual(["item", 2.7, 1]);
    expect(butter.demand.expected).toBeCloseTo(1134, 6);
    // 6–25 Dec normal (20 × 10) + the window (1,134) = 1,334. Arriving Sun 6 Dec, it keeps to Wed 3 Feb:
    // 200 + 40 × 27 = 1,280 sells by then. 100 received less Sat 5 Dec's 10 = 90 on hand: 1,190 → 30 cartons
    // would make 1,290 > 1,280, so 29 cartons (1,160). The rest (54) comes Thu 4 Feb, ordered Wed 3 Feb.
    expect(butter.kind).toBe("perishable");
    expect(butter.stock).toBeCloseTo(90, 9);
    expect(butter.order.median).toBeCloseTo(1334, 6);
    expect(butter.order.shelfUntil).toBe("2027-02-03");
    expect(butter.order.shelfCap).toBeCloseTo(1280, 6);
    expect([butter.order.capped, butter.order.orderPacks, butter.order.orderUnits]).toEqual([true, 29, 1160]);
    expect(butter.order.topUp).toMatchObject({ orderOn: "2027-02-03", arrives: "2027-02-04" });
    expect(butter.order.topUp!.quantity).toBeCloseTo(54, 6);
    expect(butter.raised).toBe(true);
    expect(butter.text).toBe("Last CNY it sold 2.7× its normal weeks. Sales are level with last year. Expect about 1134 pcs from Sat 26 Dec to Fri 5 Feb. About 200 pcs more sell before then. It keeps 60 days: no more than sells by Wed 3 Feb (1280 pcs). Order 1160 pcs now (29 × 40). Top up about 54 pcs around Wed 3 Feb.");

    // The tart mould keeps and sells all year: one order for the season, 40 + 420 = 460 → 39 boxes of 12.
    const mould = item("Tart mould");
    expect([mould.kind, mould.demand.uplift, mould.order.topUp, mould.order.orderUnits]).toEqual(["all-year", 5, null, 468]);

    // The jar sold only in CNY weeks: 4 a day; the first half (26 Dec – 15 Jan, 84) now, 84 more mid-season.
    const jar = item("CNY cookie jar");
    expect([jar.kind, jar.demand.source, jar.demand.expected]).toEqual(["festival-only", "festival-only", 168]);
    expect(jar.order.orderUnits).toBe(84);
    expect(jar.order.topUp).toEqual({ orderOn: "2027-01-15", arrives: "2027-01-16", quantity: 84 });

    // Flour: no festival uplift, stays on its usual cycle.
    const flour = item("Plain flour 1kg");
    expect([flour.demand.uplift, flour.raised]).toEqual([1, false]);
    expect(cny.items.map((i) => i.product)).toEqual(["Butter 250g", "Tart mould", "CNY cookie jar", "Plain flour 1kg"]);
  }, 60_000);

  test("the season buy orders the same quantities; flour stays on its cycle; stock on order is taken off", async () => {
    const s = await cnyShop();
    const [order] = await s.owner.query<{ id: number }>(
      `insert into purchase_orders (supplier_id, needed_from, deliver_on, status) values ($1, '2026-12-06', '2027-01-10', 'confirmed') returning id`, [s.supplierId],
    );
    await s.owner.query(`insert into purchase_order_lines (order_id, ingredient_id, quantity, unit_price, explanation) values ($1, $2, 24, 4.74, 'earlier')`, [order!.id, s.mould.stockItemId]);
    const usual = await s.store.planning(OWNER).reorder({ today: TODAY });
    const flourLine = (r: typeof usual) => r.orders.flatMap((o) => o.lines).find((l) => l.ingredient === "Plain flour 1kg")!;
    expect(usual.festivals.map((f) => [f.festival, f.until, f.inHistory, f.open])).toEqual([["Christmas", "2026-12-24", true, false], ["CNY", "2027-02-05", true, false]]);

    const season = await s.store.planning(OWNER).reorder({ today: TODAY, season: { festival: "CNY" } });
    const cny = (await s.store.planning(OWNER).festivalStock({ today: TODAY, festival: "CNY" }))!;
    const lines = Object.fromEntries(season.orders.flatMap((o) => o.lines).map((l) => [l.ingredient, Number(l.quantity)]));
    expect(lines["Butter 250g"]).toBe(1160);
    // 468 less the 24 on order = 444 → 37 boxes of 12.
    expect(cny.items.find((i) => i.product === "Tart mould")!.order.orderUnits).toBe(444);
    expect(lines["Tart mould"]).toBe(444);
    expect(lines["CNY cookie jar"]).toBe(84);
    expect(Number(flourLine(season).quantity)).toBe(Number(flourLine(usual).quantity));
    const note = season.orders.flatMap((o) => o.lines).find((l) => l.ingredient === "Butter 250g")!.explanation;
    expect(note).toMatch(/^CNY season buy to Fri 5 Feb last CNY ×2\.7, level with last year, \d+% sure, no more than sells in 60 days; top up about 54 on Wed 3 Feb: /);
    expect(season.festivals.find((f) => f.festival === "CNY")!.open).toBe(true);
  }, 60_000);

  test("Festival Kits' expected sales are added (an input, 0 until ticket 15)", async () => {
    const s = await cnyShop();
    const cny = (await s.store.planning(OWNER).festivalStock({ today: TODAY, festival: "CNY", kitDemand: (productId) => (productId === s.mould.productId ? 30 : 0) }))!;
    const mould = cny.items.find((i) => i.product === "Tart mould")!;
    expect([mould.demand.kits, mould.demand.expected]).toEqual([30, 450]);
    expect(mould.text).toMatch(/Expect about 450 pcs from Sat 26 Dec to Fri 5 Feb, 30 of them in Festival Kits\. About 40 pcs more sell before then\./);
  }, 60_000);

  test("by default a published Festival Kit (ticket 15) raises its items: the list and the season buy read the same kits", async () => {
    const s = await cnyShop();
    const before = (await s.store.planning(OWNER).festivalStock({ today: TODAY, festival: "CNY" }))!.items.find((i) => i.product === "Tart mould")!;
    expect(before.demand.kits).toBe(0);
    // A live CNY kit with 2 moulds, the Owner expecting 15 kits: 30 moulds in CNY's 6 selling weeks.
    const [kit] = await s.owner.query<{ id: number }>(
      `insert into festival_kits (festival, festival_day, title, recipe_key, source_kind, source_label, batch_size, batch_unit, discount_percent, cap_percent, items_total, price, expected_kits, published_by, published_at)
       values ('cny', '2027-02-06', 'Pineapple tarts', 'pineapple-tarts', 'team', 'Stockvia team library', 100, 'pieces', 0, 5, 15.80, 15.80, 15, 'Owner', '2026-12-05T09:00:00+08:00') returning id`,
    );
    await s.owner.query(`insert into festival_kit_items (kit_id, position, product_id, ingredient, role, need_amount, need_unit, packs, unit_price, how) values ($1, 1, $2, 'Pineapple tart mould', 'tool', 2, 'pc', 2, 7.90, 'matched')`, [kit!.id, s.mould.productId]);
    const after = (await s.store.planning(OWNER).festivalStock({ today: TODAY, festival: "CNY" }))!.items.find((i) => i.product === "Tart mould")!;
    expect([after.demand.kits, after.demand.expected]).toEqual([30, before.demand.expected + 30]);
    expect(after.order.orderUnits).toBeGreaterThan(before.order.orderUnits);
    const season = await s.store.planning(OWNER).reorder({ today: TODAY, season: { festival: "CNY" } });
    expect(Number(season.orders.flatMap((o) => o.lines).find((l) => l.ingredient === "Tart mould")!.quantity)).toBe(after.order.orderUnits);
  }, 60_000);
});

describe("without last year's CNY in the history", () => {
  test("the Owner's uplift is used for its category and the line says so; Staff cannot read it", async () => {
    const s = await shop({ from: "2026-10-11" });
    await s.add("Pineapple jam 1kg", "CNY jams");
    await s.add("Plain flour 1kg", "Flour");
    await s.sell([["Pineapple jam 1kg", () => 5], ["Plain flour 1kg", () => 5]]);
    await s.owner.query(`insert into festive_uplifts (festival, category, from_day, to_day, factor) values ('CNY', 'CNY jams', '2026-12-10', '2027-02-05', 1.8)`);
    const cny = (await s.store.planning(OWNER).festivalStock({ today: TODAY, festival: "CNY" }))!;
    expect([cny.inHistory, cny.lastYear, cny.window]).toEqual([false, null, { from: "2026-12-10", to: "2027-02-05" }]);
    const jam = cny.items.find((i) => i.product === "Pineapple jam 1kg")!;
    expect([jam.demand.source, jam.demand.uplift, jam.raised]).toEqual(["owner", 1.8, true]);
    // 58 days × 5 × 1.8 = 522 in the season; 6–9 Dec 4 × 5 = 20 before it.
    expect(jam.demand.expected).toBeCloseTo(522, 6);
    expect(jam.order.orderUnits).toBe(542);
    expect(jam.text).toMatch(/^CNY is not in your sales history: your ×1\.8 uplift for CNY jams\. Expect about 522 pcs from Thu 10 Dec to Fri 5 Feb\. About 20 pcs more sell before then\. No cost on record: 90% sure\. Order 542 pcs now/);
    const flour = cny.items.find((i) => i.product === "Plain flour 1kg")!;
    expect([flour.demand.source, flour.raised]).toEqual(["none", false]);
    await expect(s.store.planning(STAFF).festivalStock({ today: TODAY, festival: "CNY" })).rejects.toThrow(/Owner/);
  }, 60_000);
});
