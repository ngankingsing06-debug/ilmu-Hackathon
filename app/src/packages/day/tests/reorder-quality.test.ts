// Ticket real-shop/08: reorder numbers a shop can trust. The Buy list covers each Supplier's lead days plus
// its order cycle, on the projected stock, up to the 90% point of demand; only linked products are bought;
// a festive uplift raises only its categories; the season buy covers up to the festival.
import { describe, expect, test } from "vitest";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { DEFAULT_SEED, generateSampleShop, type TruthItem } from "../../sample-shop/index.js";
import { mockVision } from "../../vision/mock.js";
import { addDays, openBakery } from "../index.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";

async function shop(options: { lead?: number; cycle?: number } = {}) {
  const db = await openDb();
  const store = openBakery({ db, vision: mockVision({}), retail: true });
  const owner = db.as(OWNER);
  const [supplier] = await owner.query<{ id: number }>(
    `insert into suppliers (name, whatsapp, return_window_hours, lead_days) values ('Kedai Bekal', '60123456789', 24, $1) returning id`,
    [options.lead ?? 3],
  );
  if (options.cycle !== undefined) await owner.query(`update suppliers set order_cycle_days = $1`, [options.cycle]);
  /** A product the shop reorders, from the day after its sales history (that history comes before its opening count). */
  const add = (name: string, category: string, startedOn: string, safetyStock = 0) =>
    store.catalog(OWNER).addProduct({ name, category, unit: "pcs", packSize: 1, sellingPrice: 10, supplierId: supplier!.id, safetyStock, stockStartedOn: startedOn });
  const receive = (stockItemId: number, quantity: number, at: string) =>
    store.stock(OWNER).record({ ingredientId: stockItemId, quantity, kind: "received", occurredAt: at, expiryDate: "2027-12-31" });
  /** `units(date)` sold of `product` every day from `from` to `to`, one receipt each (none when 0). */
  const sell = async (product: string, from: string, to: string, units: (date: string) => number) => {
    let csv = HEAD;
    for (let d = from; d <= to; d = addDays(d, 1)) if (units(d) > 0) csv += `${product.slice(0, 3)}-${d},${d}T12:00:00+08:00,${product},${units(d)},10.00\n`;
    return store.sales(OWNER).importPosCsv(csv);
  };
  return { db, store, owner, supplierId: supplier!.id, add, receive, sell };
}

const lines = (orders: { lines: { ingredient: string; quantity: number }[] }[]) => orders.flatMap((o) => o.lines).map((l) => [l.ingredient, Number(l.quantity)]);

describe("lead time plus order cycle, at the 90% point", () => {
  test("a 7-day cycle with 3 days' lead orders 10 days of projected demand at P90", async () => {
    const s = await shop({ lead: 3 });
    const box = await s.add("Cake box 8in", "Boxes", "2026-12-06");
    // 8 weeks before Sun 6 Dec: each weekday sold 4, 6, 4, 6, … (mean 5, sample variance 8/7).
    const weekBack = (d: string) => Math.floor((Date.parse("2026-12-06") - Date.parse(d)) / 86_400_000 - 1) / 7 | 0;
    await s.sell("Cake box 8in", "2026-10-11", "2026-12-05", (d) => (weekBack(d) % 2 === 0 ? 4 : 6));
    await s.receive(box.stockItemId, 20, "2026-12-05T20:00:00+08:00");

    const result = await s.store.planning(OWNER).reorder({ today: "2026-12-05" });
    // 10 days × 5 = 50, σ = √(10 × 8/7) = 3.38: 50 + 1.28 × 3.38 = 54.33; less 20 on the shelf = 34.33 → 35.
    expect(lines(result.orders)).toEqual([["Cake box 8in", 35]]);
    expect(result.orders[0]!.deliverOn).toBe("2026-12-08");
    expect(result.orders[0]!.lines[0]!.explanation).toMatch(/^10 days \(3 to delivery \+ 7 to the next order\), 90% sure: Need 54\.327 pcs/);

    // The Owner raises it per item with the buffer: 3 more.
    await s.owner.query(`update ingredients set buffer_quantity = 3 where id = $1`, [box.stockItemId]);
    expect(lines((await s.store.planning(OWNER).reorder({ today: "2026-12-05" })).orders)).toEqual([["Cake box 8in", 38]]);
  });

  test("the order cycle is per Supplier: a 1-day cycle covers lead days + 1", async () => {
    const s = await shop({ lead: 3, cycle: 1 });
    const box = await s.add("Cake box 8in", "Boxes", "2026-12-06");
    await s.sell("Cake box 8in", "2026-10-11", "2026-12-05", () => 5);
    await s.receive(box.stockItemId, 20, "2026-12-05T20:00:00+08:00");
    // 4 days × 5 = 20 (no spread): nothing to order.
    expect(lines((await s.store.planning(OWNER).reorder({ today: "2026-12-05" })).orders)).toEqual([]);
  });

  test("a slow, lumpy item is ordered at its Poisson 90% point, not its average", async () => {
    const s = await shop({ lead: 3 });
    await s.add("Cake turntable", "Tools", "2026-12-06");
    // One sale every 9 days: never twice on the same weekday in 8 weeks, so a Croston/SBA rate of about 0.1 a day.
    const sold = new Set([2, 11, 20, 29, 38, 47].map((back) => addDays("2026-12-06", -back)));
    await s.add("Caster sugar 1kg", "Sugar", "2026-12-06");
    // The shop sells sugar every day: those days were open, so the turntable's empty days count as 0.
    await s.sell("Caster sugar 1kg", "2026-10-11", "2026-12-05", () => 30);
    await s.sell("Cake turntable", "2026-10-11", "2026-12-05", (d) => (sold.has(d) ? 1 : 0));

    const result = await s.store.planning(OWNER).reorder({ today: "2026-12-05" });
    // λ ≈ 10 × 0.103 = 1.03: P(≤ 1) = 0.73, P(≤ 2) = 0.91 → 2 (the mean would order 1).
    expect(lines(result.orders).filter(([item]) => item === "Cake turntable")).toEqual([["Cake turntable", 2]]);
  });
});

describe("projected stock", () => {
  test("with the last import on Tuesday and the clock on Saturday, Wednesday–Friday's forecast comes off the stock", async () => {
    const s = await shop({ lead: 3 });
    const box = await s.add("Cake box 8in", "Boxes", "2026-12-05");
    await s.sell("Cake box 8in", "2026-10-06", "2026-12-01", () => 5);
    await s.receive(box.stockItemId, 40, "2026-12-01T20:00:00+08:00");

    // The night run on Saturday 5 Dec: sales known to Tue 1 Dec.
    const result = await s.store.planning(OWNER).reorder({ today: "2026-12-05", from: "2026-12-05" });
    expect(result.salesTo).toBe("2026-12-01");
    // 40 on the ledger − Wed, Thu, Fri × 5 = 25 projected; 10 days × 5 = 50 → order 25 (without the projection: 10).
    expect(lines(result.orders)).toEqual([["Cake box 8in", 25]]);
  });

  test("setup day: sales to Friday, shelves counted on Sunday: no forecast comes off the counted stock for Saturday–Sunday", async () => {
    const s = await shop({ lead: 3 });
    const box = await s.add("Cake box 8in", "Boxes", "2026-12-06");
    await s.sell("Cake box 8in", "2026-10-09", "2026-12-04", () => 5);
    // The opening count on Sunday 6 Dec, as setup posts it: the shelf as counted, after Saturday's sales.
    await s.owner.query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at, note) values ($1, 40, 'adjustment', '2026-12-06T00:00:00+08:00', 'opening count')`, [box.stockItemId]);

    const [row] = await s.store.planning(OWNER).projectedStock({ today: "2026-12-06" });
    // The customer shop's band reads this number: the 40 counted, not 40 − Sat, Sun × 5 = 30.
    expect(row).toMatchObject({ onHand: 40, soldSince: 0, projected: 40 });
    const result = await s.store.planning(OWNER).reorder({ today: "2026-12-06" });
    // 10 days × 5 = 50, less the 40 counted → 10 (projecting from Saturday would order 20).
    expect(lines(result.orders)).toEqual([["Cake box 8in", 10]]);
  });

  test("a count after the last import is the starting point for that item only; another item still projects from the import", async () => {
    const s = await shop({ lead: 3 });
    const box = await s.add("Cake box 8in", "Boxes", "2026-11-01");
    const tin = await s.add("Round tin 8in", "Tools", "2026-11-01");
    await s.sell("Cake box 8in", "2026-10-09", "2026-12-04", () => 5);
    await s.sell("Round tin 8in", "2026-10-09", "2026-12-04", () => 5);
    await s.receive(box.stockItemId, 400, "2026-11-01T08:00:00+08:00");
    await s.receive(tin.stockItemId, 400, "2026-11-01T08:00:00+08:00");
    // A later count of the box on Saturday 5 Dec corrects the ledger to 100 on the shelf.
    const [{ q }] = (await s.owner.query<{ q: string }>(`select sum(quantity)::text as q from stock_movements where ingredient_id = $1`, [box.stockItemId])) as [{ q: string }];
    await s.owner.query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at, note) values ($1, $2, 'adjustment', '2026-12-05T21:00:00+08:00', 'stock count')`, [box.stockItemId, 100 - Number(q)]);

    const rows = await s.store.planning(OWNER).projectedStock({ today: "2026-12-06" });
    // Box counted Saturday: only Sunday comes off. Tin: Saturday and Sunday.
    expect(rows.map((r) => [r.product, r.projected])).toEqual([["Cake box 8in", 95], ["Round tin 8in", Number(q) - 10]]);
  });

  test("an opening count before the last import changes nothing: the days after the import still come off", async () => {
    const s = await shop({ lead: 3 });
    const box = await s.add("Cake box 8in", "Boxes", "2026-11-01");
    await s.owner.query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at, note) values ($1, 400, 'adjustment', '2026-11-01T00:00:00+08:00', 'opening count')`, [box.stockItemId]);
    await s.sell("Cake box 8in", "2026-10-09", "2026-12-04", () => 5);
    const [row] = await s.store.planning(OWNER).projectedStock({ today: "2026-12-06" });
    // 400 − 34 days × 5 on the ledger = 230; Saturday and Sunday not imported yet: 220.
    expect(row).toMatchObject({ onHand: 230, projected: 220 });
  });
});

describe("which days count", () => {
  test("weeks before the first import are unknown, not zeros: 3 weeks of 5 a day is 5 a day", async () => {
    const s = await shop();
    await s.add("Cake box 8in", "Boxes", "2026-12-06");
    await s.sell("Cake box 8in", "2026-11-15", "2026-12-05", () => 5);
    const [box] = await s.store.planning(OWNER).forecastDay("2026-12-06");
    expect(box!.forecast.demand).toBe(5);
  });

  test("days the ledger shows the item out of stock are left out of the Buy list's demand, not learnt as 0", async () => {
    const s = await shop({ lead: 3 });
    // Counted from 8 Nov with an empty shelf; 100 arrive on 22 Nov. It sells 5 a day whenever it is there.
    const box = await s.add("Cake box 8in", "Boxes", "2026-11-08");
    await s.receive(box.stockItemId, 100, "2026-11-22T07:00:00+08:00");
    await s.sell("Cake box 8in", "2026-10-11", "2026-12-05", (d) => (d >= "2026-11-08" && d < "2026-11-22" ? 0 : 5));
    // The shop was open: sugar (not reordered here) sold every day.
    await s.owner.query(`insert into products (name, category, price) values ('Caster sugar 1kg', 'Sugar', 4)`);
    await s.sell("Caster sugar 1kg", "2026-10-11", "2026-12-05", () => 20);
    const result = await s.store.planning(OWNER).reorder({ today: "2026-12-05" });
    // 10 days × 5 = 50, less 100 − 14 × 5 = 30 on the shelf → 20. Learning the 14 empty days as 0 would order 17.
    expect(lines(result.orders)).toEqual([["Cake box 8in", 20]]);
  });
});

describe("only linked products are bought", () => {
  test("500 POS products without a stock item: the list still works and orders only the linked item", async () => {
    const s = await shop({ lead: 2 });
    await s.add("Cake box 8in", "Boxes", "2026-12-06");
    const names = Array.from({ length: 500 }, (_, i) => `POS item ${i}`);
    await s.owner.query(`insert into products (name, category, price) select unnest($1::text[]), 'Other', 5`, [names]);
    let csv = HEAD;
    for (let d = "2026-10-11"; d <= "2026-12-05"; d = addDays(d, 1)) {
      csv += `B-${d},${d}T12:00:00+08:00,Cake box 8in,3,10.00\n`;
      names.forEach((n, i) => { if ((i + Number(d.slice(8))) % 5 === 0) csv += `P${i}-${d},${d}T13:00:00+08:00,${n},1,5.00\n`; });
    }
    expect((await s.store.sales(OWNER).importPosCsv(csv)).unknownProducts).toEqual([]);

    const result = await s.store.planning(OWNER).reorder({ today: "2026-12-05" });
    expect(lines(result.orders)).toEqual([["Cake box 8in", 27]]); // 9 days × 3
    // The evening's plan forecasts every product, and the old one-day suggestion skips unlinked ones.
    const plan = await s.store.planning(OWNER).forecastDay("2026-12-06");
    expect(plan).toHaveLength(501);
    const tomorrow = await s.store.orders(OWNER).suggest({
      from: "2026-12-06", to: "2026-12-06", deliverOn: "2026-12-06",
      retailDemand: plan.map((p) => ({ date: "2026-12-06", productId: p.productId, quantity: p.planned })),
    });
    expect(lines(tomorrow.orders)).toEqual([["Cake box 8in", 3]]);
  }, 60_000);
});

describe("festive uplift per category, and the season buy", () => {
  async function cnyShop() {
    const s = await shop({ lead: 3 });
    const jam = await s.add("Pineapple jam 1kg", "CNY jams", "2026-12-06");
    const flour = await s.add("Plain flour 1kg", "Flour", "2026-12-06");
    for (const p of ["Pineapple jam 1kg", "Plain flour 1kg"]) await s.sell(p, "2026-10-11", "2026-12-05", () => 5);
    await s.owner.query(`insert into festive_uplifts (festival, category, from_day, to_day, factor) values ('CNY', 'CNY jams', '2026-12-10', '2027-02-05', 1.8)`);
    return { ...s, jam, flour };
  }

  test("the CNY uplift raises only CNY categories; flour keeps factor 1", async () => {
    const s = await cnyShop();
    const result = await s.store.planning(OWNER).reorder({ today: "2026-12-05" });
    // Jam: 6–9 Dec 4 × 5, 10–15 Dec 6 × 9 = 74. Flour: 10 × 5 = 50.
    expect(lines(result.orders)).toEqual([["Pineapple jam 1kg", 74], ["Plain flour 1kg", 50]]);
    expect(result.season).toEqual({ festival: "CNY", until: "2027-02-05", categories: ["CNY jams"], factors: [1.8], open: false });
    const plan = await s.store.planning(OWNER).forecastDay("2026-12-11");
    expect(plan.map((p) => [p.product, p.planned])).toEqual([["Pineapple jam 1kg", 9], ["Plain flour 1kg", 5]]);
  });

  test("the season buy covers to CNY × the uplift, minus stock and stock on order; flour stays on its cycle", async () => {
    const s = await cnyShop();
    await s.receive(s.jam.stockItemId, 22, "2026-12-05T20:00:00+08:00");
    const [order] = await s.owner.query<{ id: number }>(
      `insert into purchase_orders (supplier_id, needed_from, deliver_on, status) values ($1, '2026-12-06', '2026-12-20', 'confirmed') returning id`, [s.supplierId],
    );
    await s.owner.query(`insert into purchase_order_lines (order_id, ingredient_id, quantity, unit_price, explanation) values ($1, $2, 100, 10, 'earlier')`, [order!.id, s.jam.stockItemId]);

    const result = await s.store.planning(OWNER).reorder({ today: "2026-12-05", season: { festival: "CNY" } });
    // 6–9 Dec 4 × 5 = 20, 10 Dec – 5 Feb 58 × 9 = 522: 542 − 22 on the shelf − 100 on order = 420.
    expect(lines(result.orders)).toEqual([["Pineapple jam 1kg", 420], ["Plain flour 1kg", 50]]);
    expect(result.orders[0]!.lines.find((l) => l.ingredient === "Pineapple jam 1kg")!.explanation).toMatch(/^CNY season buy to Fri 5 Feb with your ×1\.8 uplift, 90% sure/);
    expect(result.season?.open).toBe(true);
  });
});

describe("the sample shop's closed, stock-out and true-zero days (ticket 17's checks for ticket 08)", () => {
  const sample = generateSampleShop({ seed: DEFAULT_SEED });
  const truth = (id: TruthItem["id"]) => sample.groundTruth.items.find((t) => t.id === id)! as TruthItem & { planted: any };
  const rows = sample.receiptParts.flatMap((f) => sample.files[f]!.split("\n").slice(1).filter(Boolean)).map((r) => r.split(","));

  /** The sample's products (before any is linked to a stock item). */
  const addProducts = (db: Db) => db.as(OWNER).query(
    `insert into products (name, category, price) select * from unnest($1::text[], $2::text[], $3::numeric[]) on conflict (name) do nothing`,
    [sample.products.map((p) => p.name), sample.products.map((p) => p.category), sample.products.map((p) => p.price)],
  );
  /** The 10 products on the most receipt lines: some of them sell on every day the shop is open. */
  const count = new Map<string, number>();
  for (const r of rows) count.set(r[2]!, (count.get(r[2]!) ?? 0) + 1);
  const busiest = [...count].sort((a, b) => b[1] - a[1]).slice(0, 10).map(([p]) => p);
  /** Its receipt lines for `products` (and the busiest) between two days, through the real import. */
  async function load(db: Db, products: string[], from: string, to: string) {
    const keep = rows.filter((r) => (products.includes(r[2]!) || busiest.includes(r[2]!)) && r[1]!.slice(0, 10) >= from && r[1]!.slice(0, 10) <= to && /^\d+$/.test(r[3]!));
    await openBakery({ db, vision: mockVision({}), retail: true }).sales(OWNER).importPosCsv(HEAD + keep.map((r) => r.slice(0, 5).join(",")).join("\n"));
  }
  /** Link `product` to a new stock item whose shelf count starts on `startedOn`. */
  async function link(db: Db, product: string, startedOn: string) {
    const [item] = await db.as(OWNER).query<{ id: number }>(`insert into ingredients (name, unit, pack_size) values ($1, 'pcs', 1) returning id`, [product]);
    await db.as(OWNER).query(`update products set stock_item_id = $1, stock_started_on = $2 where name = $3`, [item!.id, startedOn, product]);
    return item!.id;
  }
  const unitsOn = (product: string, date: string) => rows.filter((r) => r[2] === product && r[1]!.startsWith(date) && /^\d+$/.test(r[3]!)).reduce((n, r) => n + Number(r[3]), 0);

  test("days.closed + days.stock-out: cake flour on Tue 24 Feb 2026 leaves out CNY day 1 (closed) and 10 Feb (out of stock)", async () => {
    const closed: string[] = truth("days.closed").planted.dates;
    const out = (truth("days.stock-out").planted.days as { product: string; date: string }[]).filter((d) => d.date.startsWith("2026-02"));
    const flour = out[0]!.product;
    expect(closed).toContain("2026-02-17");
    expect(out.map((d) => d.date)).toEqual(["2026-02-09", "2026-02-10"]);
    const db = await openDb();
    await addProducts(db);
    // Cake flour's shelf count starts on 9 Feb with nothing on it; 500 arrive on the morning of 11 Feb.
    const item = await link(db, flour, "2026-02-09");
    await db.as(OWNER).query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at, expiry_date) values ($1, 500, 'received', '2026-02-11T08:00:00+08:00', '2026-12-31')`, [item]);
    await load(db, [flour], "2025-12-01", "2026-02-23");

    const plan = await openBakery({ db, vision: mockVision({}), retail: true }).planning(OWNER).forecastDay("2026-02-24");
    const forecast = plan.find((p) => p.product === flour)!.forecast;
    const tuesdays = [1, 2, 3, 4, 5, 6, 7, 8].map((w) => addDays("2026-02-24", -7 * w)).filter((d) => d !== "2026-02-17" && d !== "2026-02-10");
    expect(forecast.reasons[0]).toMatch(/^Typical demand on the last 6 Tuesdays/);
    expect(forecast.demand).toBeCloseTo(tuesdays.reduce((n, d) => n + unitsOn(flour, d), 0) / 6, 10);
  }, 60_000);

  test("days.true-zero on history before the opening count: rose essence, 2 of the last 8 Tuesdays → 0.25", async () => {
    const t = truth("days.true-zero");
    const rose: string = t.planted.product;
    const db = await openDb();
    await addProducts(db);
    // Linked from the day after its history, with nothing on the shelf: the earlier empty days are zeros, not stock-outs.
    await link(db, rose, "2026-12-05");
    await load(db, [rose], "2026-09-01", "2026-12-04");
    const target = addDays(t.planted.lastTuesdays.at(-1), 7);
    const plan = await openBakery({ db, vision: mockVision({}), retail: true }).planning(OWNER).forecastDay(target);
    expect(plan.find((p) => p.product === rose)!.forecast.demand).toBe(t.planted.expectedPerTuesday);
  }, 60_000);
});
