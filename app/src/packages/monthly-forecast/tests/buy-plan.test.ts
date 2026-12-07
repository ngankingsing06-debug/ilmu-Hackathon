// Monthly forecast and buy plan (result/demand-forecast/README.md): the forecast is saved, the buy plan is read
// against the stock ledger as it is at read time.
import { describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF } from "../../db/index.js";
import { buyPlan, retireForecastRun, saveForecastRun, type ForecastLine } from "../index.js";
import { parseForecastLines } from "../csv.js";

/** A shop with one stocked item from one Supplier (carton of 12) and one item with no stock or Supplier set up. */
async function shop() {
  const db = await openDb();
  const o = db.as(OWNER);
  const [s] = await o.query<{ id: number }>(
    `insert into suppliers (name, whatsapp, lead_days, order_cycle_days) values ('Kilang Tepung', '60100000101', 2, 7) returning id`,
  );
  const [i] = await o.query<{ id: number }>(
    `insert into ingredients (name, unit, pack_size, default_supplier_id) values ('Cake flour 1 kg', 'pcs', 12, $1) returning id`,
    [s!.id],
  );
  await o.query(`insert into supplier_items (supplier_id, ingredient_id, names, code, units_per_pack, pack_label)
                 values ($1, $2, array['tepung kek'], 'SMP-0001', 12, 'carton 12 × 1 kg')`, [s!.id, i!.id]);
  await o.query(`insert into products (name, category, price, stock_item_id, stock_started_on)
                 values ('Cake flour 1 kg', 'Flour', 5.4, $1, '2026-11-01'), ('Piping bags 100 pcs', 'Tools', 12, null, null)`, [i!.id]);
  await o.query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at, expiry_date)
                 values ($1, 30, 'received', '2026-12-01T09:00:00+08:00', '2027-06-01')`, [i!.id]);
  return { db, ingredientId: i!.id };
}

const line = (over: Partial<ForecastLine>): ForecastLine => ({
  product: "Cake flour 1 kg", month: "2027-01", p50: 100, retailP50: 20, safetyStock: 15, orderUpTo: 40,
  serviceLevel: 0.95, why: "expect 100", ...over,
});
const run = (lines: ForecastLine[], asOf = "2026-12-04") => ({
  asOf, source: "result/demand-forecast/pipeline.py", method: { weights: {} }, backtest: { wape: 0.24 }, lines,
});

/** No sales imported and planning on the 1st: nothing sells before the month starts. */
const ON_THE_1ST = { today: "2027-01-01" };

describe("buy plan", () => {
  test("buys the forecast plus safety stock, less what is on the shelf, in whole cartons", async () => {
    const { db } = await shop();
    await saveForecastRun(db.as(OWNER), run([line({}), line({ product: "Piping bags 100 pcs", p50: 10, retailP50: 10, safetyStock: 2, orderUpTo: 5 })]));

    const plan = await buyPlan(db.as(OWNER), "2027-01", ON_THE_1ST);
    // 100 + 15 - 30 on hand = 85 units -> 8 cartons of 12 = 96.
    expect(plan.find((l) => l.product === "Cake flour 1 kg")).toMatchObject({
      supplier: "Kilang Tepung", onHand: 30, buyUnits: 85, unitsPerPack: 12, packLabel: "carton 12 × 1 kg", packs: 8, orderUnits: 96,
      leadDays: 2, cycleDays: 7,
    });
    // No stock or Supplier set up: nothing to subtract, bought by the unit, and the plan says so.
    expect(plan.find((l) => l.product === "Piping bags 100 pcs")).toMatchObject({
      supplier: null, onHand: null, buyUnits: 12, unitsPerPack: 1, packs: 12, orderUnits: 12,
    });
  });

  test("each line costs its packs at the newest price a Supplier gave; no price, no cost", async () => {
    const { db, ingredientId } = await shop();
    const o = db.as(OWNER);
    const [{ id }] = await o.query<{ id: number }>(`select id from suppliers limit 1`) as [{ id: number }];
    await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 4.10, '2026-10-01'), ($1, $2, 4.25, '2026-11-20')`, [id, ingredientId]);
    await saveForecastRun(o, run([line({}), line({ product: "Piping bags 100 pcs", p50: 10, retailP50: 10, safetyStock: 2, orderUpTo: 5 })]));
    const plan = await buyPlan(o, "2027-01", ON_THE_1ST);
    // 8 cartons x 12 = 96 units at RM 4.25 (the newer price, not the older 4.10).
    expect(plan.find((l) => l.product === "Cake flour 1 kg")).toMatchObject({ unitCost: 4.25, cost: 408 });
    expect(plan.find((l) => l.product === "Piping bags 100 pcs")).toMatchObject({ unitCost: null, cost: null });
  });

  test("stock sold after the forecast was saved is counted when the plan is read", async () => {
    const { db, ingredientId } = await shop();
    await saveForecastRun(db.as(OWNER), run([line({})]));
    await db.as(OWNER).query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at) values ($1, -18, 'adjustment', now())`, [ingredientId]);
    // 100 + 15 - 12 = 103 -> 9 cartons.
    expect((await buyPlan(db.as(OWNER), "2027-01", ON_THE_1ST))[0]).toMatchObject({ onHand: 12, buyUnits: 103, packs: 9 });
  });

  test("enough on the shelf: nothing to buy", async () => {
    const { db } = await shop();
    await saveForecastRun(db.as(OWNER), run([line({ p50: 10, retailP50: 5, safetyStock: 5 })]));
    expect((await buyPlan(db.as(OWNER), "2027-01", ON_THE_1ST))[0]).toMatchObject({ buyUnits: 0, packs: 0, orderUnits: 0 });
  });

  test("the newest forecast for the month is used", async () => {
    const { db } = await shop();
    await saveForecastRun(db.as(OWNER), run([line({ p50: 100 })]));
    await saveForecastRun(db.as(OWNER), run([line({ p50: 200 })]));
    const plan = await buyPlan(db.as(OWNER), "2027-01", ON_THE_1ST);
    expect(plan).toHaveLength(1);
    expect(plan[0]).toMatchObject({ p50: 200, buyUnits: 185 });
  });

  test("the newest forecast is the one with the latest sales, not the one saved last", async () => {
    const { db } = await shop();
    await saveForecastRun(db.as(OWNER), run([line({ p50: 200 })], "2026-12-04"));
    await saveForecastRun(db.as(OWNER), run([line({ p50: 100 })], "2026-11-30"));
    expect((await buyPlan(db.as(OWNER), "2027-01", ON_THE_1ST))[0]).toMatchObject({ p50: 200 });
  });

  test("a newer run that covers only some products does not hide the others", async () => {
    const { db } = await shop();
    await saveForecastRun(db.as(OWNER), run([line({}), line({ product: "Piping bags 100 pcs", p50: 10, retailP50: 10, safetyStock: 2, orderUpTo: 5 })], "2026-12-03"));
    await saveForecastRun(db.as(OWNER), run([line({ p50: 200 })], "2026-12-04"));
    const plan = await buyPlan(db.as(OWNER), "2027-01", ON_THE_1ST);
    expect(plan.map((l) => [l.product, l.p50])).toEqual([["Cake flour 1 kg", 200], ["Piping bags 100 pcs", 10]]);
  });

  test("a month that has started is refused: the daily Buy list orders for it", async () => {
    const { db } = await shop();
    await saveForecastRun(db.as(OWNER), run([line({ month: "2026-12", p50: 310, retailP50: 100 })]));
    await expect(buyPlan(db.as(OWNER), "2026-12", { today: "2026-12-07" })).rejects.toThrow(/2026-12 has started/);
  });

  test("a started month is refused by the calendar too, when the sales imports stopped before it (review r3 E1)", async () => {
    const { db } = await shop();
    await saveForecastRun(db.as(OWNER), run([line({})]));
    await db.as(OWNER).query(`insert into sales_receipts (pos_receipt_id, sold_at) values ('R1', '2026-12-04T18:00:00+08:00')`);
    await expect(buyPlan(db.as(OWNER), "2027-01", { today: "2027-01-10" })).rejects.toThrow(/2027-01 has started \(today 2027-01-10/);
    // On the 1st itself the month can still be planned.
    expect(await buyPlan(db.as(OWNER), "2027-01", ON_THE_1ST)).toHaveLength(1);
  });

  test("a month with no forecast has an empty plan", async () => {
    const { db } = await shop();
    await saveForecastRun(db.as(OWNER), run([line({})]));
    expect(await buyPlan(db.as(OWNER), "2027-02", ON_THE_1ST)).toEqual([]);
  });
});

describe("stock expected on the 1st", () => {
  test("a fast seller's stock today is mostly sold before the month starts", async () => {
    const { db, ingredientId } = await shop();
    await db.as(OWNER).query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at, expiry_date)
                              values ($1, 270, 'received', '2026-12-04T09:00:00+08:00', '2027-06-01')`, [ingredientId]);
    // Sales are imported up to 4 Dec: 5-31 Dec is 27 days of a December that sells 310 (10 a day).
    await db.as(OWNER).query(`insert into sales_receipts (pos_receipt_id, sold_at) values ('R1', '2026-12-04T18:00:00+08:00')`);
    await saveForecastRun(db.as(OWNER), run([line({ month: "2026-12", p50: 310, retailP50: 100 }), line({})]));

    const [jan] = await buyPlan(db.as(OWNER), "2027-01", { today: "2026-12-07" });
    // 300 on hand - 270 selling before + 0 ordered = 30 on the 1st; 100 + 15 - 30 = 85 -> 8 cartons.
    expect(jan).toMatchObject({ onHand: 300, sellsBefore: 270, shortBefore: 0, incoming: 0, opening: 30, buyUnits: 85, packs: 8 });
  });

  test("a month between now and then with no forecast sells at the target month's rate", async () => {
    const { db } = await shop();
    await saveForecastRun(db.as(OWNER), run([line({ p50: 31, retailP50: 1 })]));
    // No sales imported; from 22 Dec: 10 days of December at January's 1 a day.
    expect((await buyPlan(db.as(OWNER), "2027-01", { today: "2026-12-22" }))[0]).toMatchObject({ sellsBefore: 10, opening: 20 });
  });

  test("confirmed and sent orders count as stock; drafts, cancelled and received orders do not", async () => {
    const { db, ingredientId } = await shop();
    const o = db.as(OWNER);
    const [s] = await o.query<{ id: number }>(`select id from suppliers`);
    for (const [status, deliverOn, qty] of [["confirmed", "2026-12-20", 24], ["sent", "2027-01-10", 12], ["draft", "2026-12-20", 100],
      ["cancelled", "2026-12-20", 100], ["received", "2026-12-02", 100], ["sent", "2027-02-03", 100]] as const) {
      const [order] = await o.query<{ id: number }>(
        `insert into purchase_orders (supplier_id, needed_from, deliver_on, status) values ($1, $2, $2, $3) returning id`,
        [s!.id, deliverOn, status],
      );
      await o.query(`insert into purchase_order_lines (order_id, ingredient_id, quantity, explanation) values ($1, $2, $3, 'test')`,
        [order!.id, ingredientId, qty]);
    }
    await saveForecastRun(o, run([line({})]));
    // 30 on hand + 24 + 12 = 66 on the 1st; 100 + 15 - 66 = 49 -> 5 cartons. The February order is too late.
    expect((await buyPlan(o, "2027-01", ON_THE_1ST))[0]).toMatchObject({ incoming: 36, opening: 66, buyUnits: 49, packs: 5 });
  });

  test("selling more than is on hand does not make the opening stock negative", async () => {
    const { db } = await shop();
    await saveForecastRun(db.as(OWNER), run([line({ month: "2026-12", p50: 310, retailP50: 100 }), line({})]));
    // 30 on hand, 250 sell before the 1st (25 days at 10): 220 must still be bought for December, and the plan says so.
    expect((await buyPlan(db.as(OWNER), "2027-01", { today: "2026-12-07" }))[0]).toMatchObject({ sellsBefore: 250, shortBefore: 220, opening: 0, buyUnits: 115, packs: 10 });
  });

  test("a need under a quarter of a pack buys no pack and says so", async () => {
    const { db } = await shop();
    await saveForecastRun(db.as(OWNER), run([line({ p50: 1, retailP50: 1, safetyStock: 1 })]));
    // 2 units needed, 30 on hand: nothing to buy. With the shelf empty, 2 of a carton of 12 is a small need.
    expect((await buyPlan(db.as(OWNER), "2027-01", ON_THE_1ST))[0]).toMatchObject({ buyUnits: 0, packs: 0, smallNeed: false });
    await db.as(OWNER).query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at) select id, -30, 'adjustment', now() from ingredients`);
    expect((await buyPlan(db.as(OWNER), "2027-01", ON_THE_1ST))[0]).toMatchObject({ buyUnits: 2, packs: 0, orderUnits: 0, smallNeed: true });
    // 3 is a quarter of 12: one carton.
    await saveForecastRun(db.as(OWNER), run([line({ p50: 2, retailP50: 1, safetyStock: 1 })], "2026-12-05"));
    expect((await buyPlan(db.as(OWNER), "2027-01", ON_THE_1ST))[0]).toMatchObject({ buyUnits: 3, packs: 1, smallNeed: false });
  });
});

describe("reading the pipeline's file", () => {
  const head = "product,month,p50,retail_p50,safety_stock,order_up_to,service_level,why";
  test("reads quoted fields and numbers", () => {
    expect(parseForecastLines(`${head}\r\n"Flour, 1 kg",2027-01,100.5,20,1.5e1,40,0.95,"expect 100 ""high"""\r\n`)).toEqual([
      { product: "Flour, 1 kg", month: "2027-01", p50: 100.5, retailP50: 20, safetyStock: 15, orderUpTo: 40, serviceLevel: 0.95, why: 'expect 100 "high"' },
    ]);
  });
  test("an empty or non-numeric number is an error, never 0", () => {
    expect(() => parseForecastLines(`${head}\nFlour,2027-01,,20,15,40,0.95,x\n`)).toThrow(/line 2 \(Flour\): p50 must be a number, got ""/);
    expect(() => parseForecastLines(`${head}\nFlour,2027-01,100,20,NaN,40,0.95,x\n`)).toThrow(/safety_stock must be a number/);
    expect(() => parseForecastLines(`${head}\nFlour,2027-01,100,20,15,40\n`)).toThrow(/6 fields, the header has 8/);
  });
  test("a missing column or an empty file is an error", () => {
    expect(() => parseForecastLines("product,month,p50\nFlour,2027-01,1\n")).toThrow(/no column retail_p50/);
    expect(() => parseForecastLines("")).toThrow(/empty/);
    expect(() => parseForecastLines(`${head}\n`)).toThrow(/no lines/);
  });
});

describe("saving a forecast", () => {
  test("products the shop does not have are reported, not saved, when the Owner allows it", async () => {
    const { db } = await shop();
    const saved = await saveForecastRun(db.as(OWNER), run([line({}), line({ product: "Ghost item" })]), { allowUnknown: true });
    expect(saved).toMatchObject({ lines: 1, unknownProducts: ["Ghost item"] });
  });

  test("a file that is mostly not this shop's products saves nothing; one with none of them never saves an empty run", async () => {
    const { db } = await shop();
    await expect(saveForecastRun(db.as(OWNER), run([line({}), line({ product: "Ghost item" })]))).rejects.toThrow(/1 of 2 products are not in this shop/);
    await expect(saveForecastRun(db.as(OWNER), run([line({ product: "Ghost item" })]), { allowUnknown: true })).rejects.toThrow(/none of the 1 products/);
    expect(await db.as(OWNER).query(`select id from forecast_runs`)).toEqual([]);
  });

  test("a forecast from the future, the same product twice, or an absurd number is refused in one sentence", async () => {
    const { db } = await shop();
    await expect(saveForecastRun(db.as(OWNER), run([line({})], "2027-03-01"), { today: "2026-12-07" })).rejects.toThrow(/after today/);
    await expect(saveForecastRun(db.as(OWNER), run([line({}), line({ p50: 5, retailP50: 5 })]))).rejects.toThrow(/appears twice for 2027-01/);
    await expect(saveForecastRun(db.as(OWNER), run([line({ p50: 99999999999999 })]))).rejects.toThrow(/p50 is .* more than/);
    expect(await db.as(OWNER).query(`select id from forecast_runs`)).toEqual([]);
  });

  test("a retired run no longer counts", async () => {
    const { db } = await shop();
    await saveForecastRun(db.as(OWNER), run([line({ p50: 100 })], "2026-12-03"));
    const wrong = await saveForecastRun(db.as(OWNER), run([line({ p50: 900 })], "2026-12-04"));
    expect(await retireForecastRun(db.as(OWNER), wrong.runId)).toEqual({ lines: 1 });
    expect((await buyPlan(db.as(OWNER), "2027-01", ON_THE_1ST))[0]).toMatchObject({ p50: 100 });
    await expect(retireForecastRun(db.as(OWNER), wrong.runId)).rejects.toThrow(/no forecast run/);
  });

  test("a bad line saves nothing of the run", async () => {
    const { db } = await shop();
    await expect(saveForecastRun(db.as(OWNER), run([line({}), line({ product: "Piping bags 100 pcs", p50: -1 })])))
      .rejects.toThrow(/p50/);
    await expect(saveForecastRun(db.as(OWNER), run([line({ month: "2027-1" })]))).rejects.toThrow(/month/);
    expect(await db.as(OWNER).query(`select id from forecast_runs`)).toEqual([]);
  });

  test("Staff can neither read nor write forecasts (Owner only, like prices)", async () => {
    const { db } = await shop();
    await saveForecastRun(db.as(OWNER), run([line({})]));
    await expect(db.as(STAFF).query(`select * from forecast_lines`)).rejects.toThrow(/permission denied/);
    await expect(buyPlan(db.as(STAFF), "2027-01", ON_THE_1ST)).rejects.toThrow(/permission denied/);
    await expect(saveForecastRun(db.as(STAFF), run([line({})]))).rejects.toThrow(/permission denied/);
  });
});
