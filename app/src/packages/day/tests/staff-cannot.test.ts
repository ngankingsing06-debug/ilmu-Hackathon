import { describe, expect, test } from "vitest";
import { OWNER, STAFF } from "../../db/index.js";
import { smallBakery } from "./helpers.js";

/**
 * Permission holes found by the code review of 2026-11-28, each reproduced here first.
 * Staff may receive goods and confirm production; they may not learn Recipes or prices,
 * and may not write stock, Returns or production behind the app's back.
 */
async function bakeryWithConfirmedDay() {
  const b = await smallBakery();
  const o = b.db.as(OWNER);
  const [p] = await o.query<{ id: number }>(`insert into products (name, category, price) values ('Kaya roll', 'roll', 2.8) returning id`);
  await o.query(`insert into recipes (product_id, ingredient_id, quantity_per_unit) values ($1, $2, 0.2)`, [p!.id, b.ingredientId.Eggs]);
  await b.receive({ ingredient: "Eggs", quantity: 60, at: "2026-12-01T08:00:00+08:00" });
  await b.bakery.bakePlan(OWNER).set("2026-12-02", [{ productId: p!.id, planned: 10 }]);
  await b.bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00" });
  return { ...b, productId: p!.id };
}

describe("what Staff cannot do (review findings 1–5)", () => {
  test("Staff cannot read the stock ledger, where consumption would give away the Recipe", async () => {
    const { db, bakery } = await bakeryWithConfirmedDay();
    await expect(db.as(STAFF).query(`select quantity from stock_movements`)).rejects.toThrow(/permission denied/);
    await expect(bakery.stock(STAFF).onHand()).rejects.toThrow(/permission denied/);
  });

  test("Staff cannot read purchase or revenue data or approve a valid draft order", async () => {
    const { db, bakery, supplierId } = await smallBakery();
    const owner = db.as(OWNER);
    const staff = db.as(STAFF);
    const [draft] = await owner.query<{ id: number }>(
      "insert into purchase_orders (supplier_id, needed_from, deliver_on) values ($1, '2026-12-03', '2026-12-03') returning id",
      [supplierId],
    );
    await expect(staff.query("select total from purchase_orders")).rejects.toThrow(/permission denied/);
    await expect(staff.query("select sum(quantity * unit_price) from sales_lines")).rejects.toThrow(/permission denied/);
    await expect(bakery.orders(STAFF).confirm(draft!.id, { at: "2026-12-02T20:00:00+08:00" })).rejects.toThrow(/Only the Owner/i);
    expect(await owner.query("select status from purchase_orders where id = $1", [draft!.id])).toEqual([{ status: "draft" }]);
  });

  test("Staff cannot write production or run consumption directly", async () => {
    const { db } = await bakeryWithConfirmedDay();
    const staff = db.as(STAFF);
    await expect(staff.query(`update bake_plans set actual_quantity = 999`)).rejects.toThrow(/permission denied/);
    await expect(staff.query(`select consume_for_production('2026-12-03', now())`)).rejects.toThrow(/permission denied/);
  });

  test("confirmed production cannot be changed afterwards, not even by the Owner", async () => {
    const { db, bakery } = await bakeryWithConfirmedDay();
    await expect(db.as(OWNER).query(`update bake_plans set actual_quantity = 999`)).rejects.toThrow(/already confirmed/);
    await expect(bakery.bakePlan(OWNER).set("2026-12-02", [])).rejects.toThrow(/already confirmed/);
    // 10 kaya rolls × 0.2 egg = 2 eggs used: 60 − 2 = 58, unchanged
    expect((await bakery.stock(OWNER).onHand()).Eggs).toBe(58);
  });

  test("a temporary table cannot impersonate the Bake Plan for the consumption function", async () => {
    const { db } = await bakeryWithConfirmedDay();
    await expect(db.as(STAFF).query(`create temp table bake_plans (bake_date date)`)).rejects.toThrow(/permission denied/);
  });

  test("a Session cannot step out of its role", async () => {
    const { db } = await bakeryWithConfirmedDay();
    await expect(db.as(STAFF).query(`reset role`)).rejects.toThrow(/not allowed/);
    await expect(db.as(STAFF).query(`set local role rotipilot_owner`)).rejects.toThrow(/not allowed/);
    await expect(db.as(STAFF).query(`SET SESSION AUTHORIZATION DEFAULT`)).rejects.toThrow(/not allowed/);
  });

  test("set_config cannot change the role either, however the name is spelled (review B11)", async () => {
    const { db } = await bakeryWithConfirmedDay();
    const readRecipesAfter = (escape: string) =>
      db.as(STAFF).transaction(async (s) => {
        await s.query(escape);
        return s.query(`select count(*) as n from recipes`);
      });
    await expect(readRecipesAfter(`select set_config('role', 'rotipilot_owner', true)`)).rejects.toThrow(/not allowed/);
    // No pattern can list every spelling, so the Session also checks who it is after each statement.
    await expect(readRecipesAfter(`select set_config('ro' || 'le', 'rotipilot_owner', true)`)).rejects.toThrow(/not allowed/);
    // A single query is checked too (since 2026-12-07 the check is sent with its commit, not after it).
    await expect(db.as(STAFF).query(`select set_config('ro' || 'le', 'rotipilot_owner', true)`)).rejects.toThrow(/not allowed/);
  });

  test("Staff cannot write Returns or stock rows directly", async () => {
    const { db, ingredientId } = await bakeryWithConfirmedDay();
    const staff = db.as(STAFF);
    await expect(
      staff.query(`insert into supplier_returns (delivery_line_id, quantity, reason, status) values (1, 500, 'x', 'credited')`),
    ).rejects.toThrow(/permission denied/);
    await expect(
      staff.query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at) values ($1, 100, 'received', now())`, [ingredientId.Eggs]),
    ).rejects.toThrow(/permission denied/);
  });

  test("a closed Delivery cannot be reopened or changed, by anyone", async () => {
    const { db, bakery, receive, ingredientId } = await smallBakery();
    const { deliveryId, lineId } = await receive({ ingredient: "Eggs", quantity: 30, at: "2026-12-01T08:00:00+08:00" });
    await expect(db.as(STAFF).query(`update deliveries set status = 'open' where id = $1`, [deliveryId])).rejects.toThrow(
      /permission denied|already closed/,
    );
    await expect(db.as(OWNER).query(`update deliveries set status = 'open' where id = $1`, [deliveryId])).rejects.toThrow(/already closed/);
    await expect(db.as(OWNER).query(`update delivery_lines set accepted_quantity = 300 where id = $1`, [lineId])).rejects.toThrow(
      /already closed/,
    );
    await expect(bakery.receiving(STAFF).addLine(deliveryId, { ingredientId: ingredientId.Eggs!, deliveredQuantity: 5 })).rejects.toThrow(
      /already closed/,
    );
  });

  test("Staff still record Waste, through the app", async () => {
    const { bakery, ingredientId } = await bakeryWithConfirmedDay();
    await bakery.stock(STAFF).waste({ ingredientId: ingredientId.Eggs!, quantity: 3, at: "2026-12-02T20:00:00+08:00", reason: "dropped tray" });
    expect((await bakery.stock(OWNER).onHand()).Eggs).toBe(55); // 58 − 3
  });
});
