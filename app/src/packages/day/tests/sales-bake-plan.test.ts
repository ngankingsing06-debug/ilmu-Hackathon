import { describe, expect, test } from "vitest";
import { OWNER, STAFF } from "../../db/index.js";
import { smallBakery } from "./helpers.js";

const CSV = `receipt_id,sold_at,product,quantity,unit_price
R1,2026-12-02T09:15:00+08:00,Kaya roll,2,2.80
R1,2026-12-02T09:15:00+08:00,Pandan roll,1,2.50
R2,2026-12-02T11:40:00+08:00,Kaya roll,3,2.80
R3,2026-12-02T14:05:00+08:00,Kaya roll,1,2.80
R4,2026-12-02T16:30:00+08:00,Pandan roll,2,2.50
`;

/** Two products with Recipes, stock on hand, and a Bake Plan for 2 Dec: 6 kaya rolls, 5 pandan rolls. */
async function bakeryOn2Dec() {
  const b = await smallBakery();
  const o = b.db.as(OWNER);
  const products = await o.query<{ id: number; name: string }>(
    `insert into products (name, category, price) values ('Kaya roll', 'roll', 2.80), ('Pandan roll', 'roll', 2.50) returning id, name`,
  );
  const productId = Object.fromEntries(products.map((p) => [p.name, p.id])) as Record<string, number>;
  await o.query(
    `insert into recipes (product_id, ingredient_id, quantity_per_unit) values ($1, $3, 0.2), ($1, $4, 0.01), ($2, $3, 0.1)`,
    [productId["Kaya roll"], productId["Pandan roll"], b.ingredientId.Eggs, b.ingredientId.Cream],
  );
  await b.receive({ ingredient: "Eggs", quantity: 60, at: "2026-12-01T08:00:00+08:00" });
  await b.receive({ ingredient: "Cream", quantity: 2, at: "2026-12-01T08:00:00+08:00" });
  await b.bakery.bakePlan(OWNER).set("2026-12-02", [
    { productId: productId["Kaya roll"]!, planned: 6 },
    { productId: productId["Pandan roll"]!, planned: 5 },
  ]);
  return { ...b, productId };
}

describe("POS Sales Receipts (S1)", () => {
  test("a POS export is imported once: importing it again changes nothing", async () => {
    const { bakery } = await bakeryOn2Dec();
    const sales = bakery.sales(OWNER);
    expect(await sales.importPosCsv(CSV)).toMatchObject({ receipts: 4, lines: 5, duplicates: 0, changedReceipts: [], oversold: [], unknownProducts: [], skipped: [], refunds: 0, voids: 0, decimalLines: 0, tradeReceipts: 0, newProducts: [], covers: { from: "2026-12-02", to: "2026-12-02" } });
    expect(await sales.importPosCsv(CSV)).toMatchObject({ receipts: 0, lines: 0, duplicates: 4, changedReceipts: [], oversold: [], unknownProducts: [], skipped: [], refunds: 0, voids: 0, decimalLines: 0, tradeReceipts: 0, newProducts: [], covers: { from: "2026-12-02", to: "2026-12-02" } });
    expect((await sales.daySummary("2026-12-02")).units).toBe(9);
  });

  test("a product the bakery does not know is reported, not silently dropped", async () => {
    const { bakery } = await bakeryOn2Dec();
    const result = await bakery.sales(OWNER).importPosCsv(CSV + "R5,2026-12-02T17:00:00+08:00,Mystery bun,1,3.00\n");
    expect(result.unknownProducts).toEqual(["Mystery bun"]);
    expect(result.receipts).toBe(4);
  });

  test("rows the bakery cannot count (a refund, a weighed sale, a foreign date) are skipped and reported, the rest imported (B6)", async () => {
    const { bakery } = await bakeryOn2Dec();
    const odd =
      CSV +
      "X1,2026-12-02T17:00:00+08:00,Kaya roll,-1,2.80\n" +
      "X2,2026-12-02T17:05:00+08:00,Kaya roll,0.5,2.80\n" +
      "X3,30/11/2026 10:00,Kaya roll,1,2.80\n" +
      "X4,2026-12-02T17:10:00+08:00,Kaya roll,1,free\n";
    const result = await bakery.sales(OWNER).importPosCsv(odd);
    expect(result.receipts).toBe(4);
    expect(result.skipped).toEqual([
      { line: 7, reason: "quantity -1 is not a whole number above 0 (a refund?)" },
      { line: 8, reason: "quantity 0.5 is not a whole number above 0 (a refund?)" },
      { line: 9, reason: 'sold_at "30/11/2026 10:00" is not a date and time like 2026-12-02T09:15:00+08:00' },
      { line: 10, reason: 'unit_price "free" is not a price' },
    ]);
    expect((await bakery.sales(OWNER).daySummary("2026-12-02")).units).toBe(9);
  });

  test("an export whose header does not name the columns is refused, not imported as nothing (B7)", async () => {
    const { bakery } = await bakeryOn2Dec();
    await expect(bakery.sales(OWNER).importPosCsv("Receipt No,Date,Item,Qty,Price\nR1,2026-12-02,Kaya roll,1,2.80\n")).rejects.toThrow(
      "The POS export is missing the columns receipt_id, sold_at, product, quantity, unit_price",
    );
  });

  test("the day summary shows sold, revenue, produced and left per product, best seller first", async () => {
    const { bakery } = await bakeryOn2Dec();
    await bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00" });
    await bakery.sales(OWNER).importPosCsv(CSV);

    const day = await bakery.sales(OWNER).daySummary("2026-12-02");
    // Kaya: 2 + 3 + 1 = 6 × 2.80 = 16.80; Pandan: 1 + 2 = 3 × 2.50 = 7.50; total 24.30
    expect([day.units, day.revenue]).toEqual([9, 24.3]);
    expect(day.products.map((p) => [p.product, p.sold, p.revenue, p.produced, p.left])).toEqual([
      ["Kaya roll", 6, 16.8, 6, 0],
      ["Pandan roll", 3, 7.5, 5, 2],
    ]);
  });

  test("Sell-out time is the time of the sale that emptied the tray", async () => {
    const { bakery } = await bakeryOn2Dec();
    await bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00" });
    await bakery.sales(OWNER).importPosCsv(CSV);

    const day = await bakery.sales(OWNER).daySummary("2026-12-02");
    expect(day.products.map((p) => [p.product, p.soldOutAt])).toEqual([
      ["Kaya roll", "14:05"],
      ["Pandan roll", null],
    ]);
  });
});

describe("confirming the Bake Plan (S1)", () => {
  test("'done as planned' records what was planned as what was baked", async () => {
    const { bakery } = await bakeryOn2Dec();
    await bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00" });
    expect((await bakery.bakePlan(STAFF).get("2026-12-02")).map((p) => [p.product, p.planned, p.actual])).toEqual([
      ["Kaya roll", 6, 6],
      ["Pandan roll", 5, 5],
    ]);
  });

  test("the baker changes only the product that differed", async () => {
    const { bakery } = await bakeryOn2Dec();
    await bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00", changes: { "Pandan roll": 4 } });
    expect((await bakery.bakePlan(STAFF).get("2026-12-02")).map((p) => [p.product, p.actual])).toEqual([
      ["Kaya roll", 6],
      ["Pandan roll", 4],
    ]);
  });

  test("baking consumes ingredients by Recipe, once, even though the baker cannot read Recipes", async () => {
    const { bakery } = await bakeryOn2Dec();
    const plan = bakery.bakePlan(STAFF);
    await plan.confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00" });
    await plan.confirm("2026-12-02", { at: "2026-12-02T06:45:00+08:00" }); // tapped twice

    // Eggs: 60 − (6 × 0.2 + 5 × 0.1) = 60 − 1.7 = 58.3; Cream: 2 − 6 × 0.01 = 1.94
    expect(await bakery.stock(OWNER).onHand()).toEqual({ Cream: 1.94, Eggs: 58.3 });
  });

  test("a confirmed day cannot be confirmed again with different numbers", async () => {
    const { bakery } = await bakeryOn2Dec();
    const plan = bakery.bakePlan(STAFF);
    await plan.confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00" });
    await expect(plan.confirm("2026-12-02", { at: "2026-12-02T07:00:00+08:00", changes: { "Kaya roll": 9 } })).rejects.toThrow(
      /already confirmed/,
    );
  });
});

describe("production mistakes and shortages (review 2026-11-29, B10)", () => {
  test("tomorrow cannot be confirmed tonight: production is confirmed on the day it was baked", async () => {
    const { bakery } = await bakeryOn2Dec();
    await expect(bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-01T21:00:00+08:00" })).rejects.toThrow(
      /cannot be confirmed before 2026-12-02/,
    );
    // 00:30 on 2 Dec in the shop is still 1 Dec in UTC: the bakery's own calendar decides.
    await bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T00:30:00+08:00" });
  });

  test("the Owner corrects a mistyped number, with a reason; stock follows the correction", async () => {
    const { bakery, productId } = await bakeryOn2Dec();
    await bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00", changes: { "Kaya roll": 60 } });
    await bakery.bakePlan(OWNER).correct("2026-12-02", {
      productId: productId["Kaya roll"]!,
      actual: 6,
      at: "2026-12-02T12:00:00+08:00",
      reason: "typed 60 instead of 6",
    });
    const kaya = (await bakery.bakePlan(OWNER).get("2026-12-02")).find((i) => i.product === "Kaya roll");
    expect(kaya!.actual).toBe(6);
    // As if 6 were confirmed: Eggs 60 − (6 × 0.2 + 5 × 0.1) = 58.3; Cream 2 − 6 × 0.01 = 1.94
    expect(await bakery.stock(OWNER).onHand()).toEqual({ Cream: 1.94, Eggs: 58.3 });
  });

  test("only the Owner corrects production, and never without a reason", async () => {
    const { bakery, productId } = await bakeryOn2Dec();
    await bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00" });
    const fix = { productId: productId["Kaya roll"]!, actual: 5, at: "2026-12-02T12:00:00+08:00" };
    await expect(bakery.bakePlan(STAFF).correct("2026-12-02", { ...fix, reason: "miscount" })).rejects.toThrow(/permission denied/);
    await expect(bakery.bakePlan(OWNER).correct("2026-12-02", { ...fix, reason: " " })).rejects.toThrow(/reason/);
  });

  test("confirming more than the stock allows still records production, and names what ran short", async () => {
    const { bakery } = await bakeryOn2Dec();
    const outcome = await bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00", changes: { "Kaya roll": 400 } });
    // Eggs 60 − (400 × 0.2 + 5 × 0.1) < 0; Cream 2 − 400 × 0.01 < 0
    expect(outcome.shortOf).toEqual(["Cream", "Eggs"]);
    const fine = await bakeryOn2Dec();
    expect((await fine.bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00" })).shortOf).toEqual([]);
  });
});

describe("what a Sell-out cost (review 2026-11-29, B18)", () => {
  test("Kaya roll gone at 14:05 on a day that usually sells 60% by then: 4 more could have sold, RM 11.20", async () => {
    const { bakery, productId } = await bakeryOn2Dec();
    // Two earlier Wednesdays, 12 Kaya rolls baked, 10 sold (no Sell-out): 6 by 10:00, 4 at 17:00 -> 60% of the day sold by 14:05.
    let csv = "receipt_id,sold_at,product,quantity,unit_price\n";
    for (const date of ["2026-11-18", "2026-11-25"]) {
      await bakery.bakePlan(OWNER).set(date, [{ productId: productId["Kaya roll"]!, planned: 12 }]);
      await bakery.bakePlan(STAFF).confirm(date, { at: `${date}T06:30:00+08:00` });
      csv += `${date}-a,${date}T10:00:00+08:00,Kaya roll,6,2.80\n${date}-b,${date}T17:00:00+08:00,Kaya roll,4,2.80\n`;
    }
    await bakery.sales(OWNER).importPosCsv(csv + CSV.split("\n").slice(1).join("\n"));
    await bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00" });

    // 6 sold by 14:05 ÷ 0.6 = demand 10 -> 4 lost × RM 2.80 = RM 11.20. Pandan roll did not sell out.
    expect(await bakery.insights(OWNER).lostSales({ date: "2026-12-02" })).toEqual([
      { product: "Kaya roll", date: "2026-12-02", soldOutAt: "14:05", sold: 6, demand: 10, units: 4, value: 11.2 },
    ]);
  });
});
