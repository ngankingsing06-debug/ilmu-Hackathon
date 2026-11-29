// The Owner's decisions of 2026-11-29 (result/grilling-log.md Q27–Q29).
import { describe, expect, test } from "vitest";
import { OWNER, STAFF } from "../../db/index.js";
import { smallBakery } from "./helpers.js";

describe("Staff see what to use first by date, never by quantity (Q27)", () => {
  test("expiringSoon works for Staff and has no quantity in it", async () => {
    const { bakery, receive, ingredientId } = await smallBakery();
    await receive({ ingredient: "Cream", quantity: 3, at: "2026-12-01T08:00:00+08:00", expiry: "2026-12-03" });
    await receive({ ingredient: "Cream", quantity: 2, at: "2026-12-01T09:00:00+08:00", expiry: "2026-12-03" });
    await receive({ ingredient: "Strawberries", quantity: 2, at: "2026-12-01T08:00:00+08:00", expiry: "2026-12-20" });

    expect(await bakery.stock(STAFF).expiringSoon({ today: "2026-12-02", withinDays: 3 })).toEqual([
      { ingredientId: ingredientId.Cream, ingredient: "Cream", unit: "l", expiryDate: "2026-12-03", daysLeft: 1 },
    ]);
  });

  test("a lot that is used up is no longer listed", async () => {
    const { bakery, receive, ingredientId } = await smallBakery();
    await receive({ ingredient: "Cream", quantity: 3, at: "2026-12-01T08:00:00+08:00", expiry: "2026-12-03" });
    await bakery.stock(STAFF).waste({ ingredientId: ingredientId.Cream!, quantity: 3, at: "2026-12-02T08:00:00+08:00", reason: "Expired" });
    expect(await bakery.stock(STAFF).expiringSoon({ today: "2026-12-02", withinDays: 3 })).toEqual([]);
  });
});

async function kayaShop() {
  const b = await smallBakery();
  const [p] = await b.db.as(OWNER).query<{ id: number }>(`insert into products (name, category, price) values ('Kaya roll', 'roll', 2.8) returning id`);
  await b.bakery.sales(OWNER).importPosCsv(
    "receipt_id,sold_at,product,quantity,unit_price\nR1,2026-12-02T09:00:00+08:00,Kaya roll,30,2.80\nR2,2026-12-02T11:00:00+08:00,Kaya roll,10,2.80\n",
  );
  return { ...b, kayaId: p!.id };
}

describe("Staff see units, not money (Q28)", () => {
  test("Staff get sold, left and the Sell-out time for a day, without revenue", async () => {
    const { bakery, kayaId } = await kayaShop();
    await bakery.bakePlan(OWNER).set("2026-12-02", [{ productId: kayaId, planned: 40 }]);
    await bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00" });
    expect(await bakery.sales(STAFF).dayCounts("2026-12-02")).toEqual({
      date: "2026-12-02",
      units: 40,
      products: [{ product: "Kaya roll", sold: 40, produced: 40, left: 0, soldOutAt: "11:00" }],
    });
  });

  test("Staff cannot read sale prices or the day's revenue", async () => {
    const { db, bakery } = await kayaShop();
    await expect(db.as(STAFF).query(`select unit_price from sales_lines`)).rejects.toThrow(/permission denied/);
    await expect(bakery.sales(STAFF).daySummary("2026-12-02")).rejects.toThrow("Only the Owner sees revenue");
  });
});

describe("the usual daily amount stands in for production before RotiPilot (Q29)", () => {
  test("days with sales but no Bake Plan use the Owner's usual amount, marked as an estimate", async () => {
    const { bakery, kayaId } = await kayaShop();
    await bakery.bakePlan(OWNER).setUsual([{ productId: kayaId, usualDaily: 40 }]);
    const [day] = await bakery.sales(OWNER).history({ from: "2026-12-02", to: "2026-12-02" });
    expect([day!.produced, day!.producedIsEstimate]).toEqual([40, true]);
    expect((await bakery.sales(OWNER).daySummary("2026-12-02")).products[0]!.soldOutAt).toBe("11:00");
  });

  test("a confirmed day uses what was really baked", async () => {
    const { bakery, kayaId } = await kayaShop();
    await bakery.bakePlan(OWNER).setUsual([{ productId: kayaId, usualDaily: 40 }]);
    await bakery.bakePlan(OWNER).set("2026-12-02", [{ productId: kayaId, planned: 50 }]);
    await bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00" });
    const [day] = await bakery.sales(OWNER).history({ from: "2026-12-02", to: "2026-12-02" });
    expect([day!.produced, day!.producedIsEstimate]).toEqual([50, false]);
  });

  test("after the first Bake Plan a day without one is not estimated: nothing was baked for it", async () => {
    const { bakery, kayaId } = await kayaShop();
    await bakery.bakePlan(OWNER).setUsual([{ productId: kayaId, usualDaily: 40 }]);
    await bakery.bakePlan(OWNER).set("2026-12-01", [{ productId: kayaId, planned: 50 }]);
    const [day] = await bakery.sales(OWNER).history({ from: "2026-12-02", to: "2026-12-02" });
    expect([day!.produced, day!.producedIsEstimate]).toEqual([null, false]);
  });

  test("the Bake Plan says when its evidence is estimated", async () => {
    const { bakery, kayaId } = await kayaShop();
    await bakery.bakePlan(OWNER).setUsual([{ productId: kayaId, usualDaily: 40 }]);
    const [kaya] = await bakery.planning(OWNER).planBakeDay("2026-12-09");
    expect(kaya!.forecast.reasons.join(" ")).toContain("estimated from the usual 40 a day");
  });

  test("only the Owner sets the usual amount", async () => {
    const { bakery, kayaId } = await kayaShop();
    await expect(bakery.bakePlan(STAFF).setUsual([{ productId: kayaId, usualDaily: 40 }])).rejects.toThrow(/permission denied/);
  });
});
