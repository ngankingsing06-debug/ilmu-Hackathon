// Findings of the scoring review of 2026-11-29, round 4 (result/reviews/2026-11-29-backend-r4.md).
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, test } from "vitest";
import { MIGRATIONS, OWNER, STAFF } from "../../db/index.js";
import { suggestVerdict } from "../../inspection/index.js";
import { parseReading } from "../../vision/index.js";
import { smallBakery } from "./helpers.js";

const POS = "receipt_id,sold_at,product,quantity,unit_price\n";

describe("migrations ship inside the build (I1)", () => {
  test("the bundled migrations are exactly the .sql files, in order", () => {
    const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "db", "migrations");
    const files = readdirSync(dir).filter((f) => f.endsWith(".sql")).sort();
    // Stale? Run `npm run migrations:bundle`.
    expect(MIGRATIONS).toEqual(files.map((name) => ({ name, sql: readFileSync(path.join(dir, name), "utf8") })));
  });
});

describe("POS receipt numbers that restart every day (I2)", () => {
  test("receipt 0001 of 2 Dec is not a duplicate of receipt 0001 of 1 Dec", async () => {
    const { db, bakery } = await smallBakery();
    await db.as(OWNER).query(`insert into products (name, category, price) values ('Kaya roll', 'roll', 2.8)`);
    await bakery.sales(OWNER).importPosCsv(`${POS}0001,2026-12-01T09:00:00+08:00,Kaya roll,2,2.80\n`);
    const day2 = await bakery.sales(OWNER).importPosCsv(`${POS}0001,2026-12-02T09:00:00+08:00,Kaya roll,5,2.80\n`);
    expect([day2.receipts, day2.lines, day2.duplicates]).toEqual([1, 1, 0]);
    expect((await bakery.sales(OWNER).dayCounts("2026-12-02")).units).toBe(5);
    // The same file again is still a duplicate.
    expect((await bakery.sales(OWNER).importPosCsv(`${POS}0001,2026-12-02T09:00:00+08:00,Kaya roll,5,2.80\n`)).duplicates).toBe(1);
  });
});

async function butterAndCreamOrder() {
  const b = await smallBakery();
  const o = b.db.as(OWNER);
  const [butter] = await o.query<{ id: number }>(`insert into ingredients (name, unit, pack_size, default_supplier_id) values ('Butter', 'kg', 1, $1) returning id`, [b.supplierId]);
  const [order] = await o.query<{ id: number }>(
    `insert into purchase_orders (supplier_id, needed_from, deliver_on, status) values ($1, '2026-12-02', '2026-12-02', 'sent') returning id`,
    [b.supplierId],
  );
  await o.query(`insert into purchase_order_lines (order_id, ingredient_id, quantity, explanation) values ($1, $2, 5, ''), ($1, $3, 3, '')`, [
    order!.id,
    butter!.id,
    b.ingredientId.Cream,
  ]);
  return { ...b, orderId: order!.id, butterId: butter!.id };
}

describe("an order is received only when its goods come (I3, N1)", () => {
  test("a Delivery with only the cream leaves the butter order open and overdue", async () => {
    const b = await butterAndCreamOrder();
    await b.receive({ ingredient: "Cream", quantity: 3, at: "2026-12-02T08:00:00+08:00" });
    expect((await b.bakery.orders(OWNER).list()).map((o) => o.status)).toEqual(["sent"]);
    const night = await b.bakery.orders(OWNER).suggest({ from: "2026-12-03", to: "2026-12-03", deliverOn: "2026-12-03" });
    expect(night.overdue.map((o) => o.orderId)).toEqual([b.orderId]);
  });

  test("a Delivery bringing everything on the order, even a day early, marks it received", async () => {
    const b = await butterAndCreamOrder();
    const r = b.bakery.receiving(STAFF);
    const id = await r.start({ supplierId: b.supplierId, receivedAt: "2026-12-01T08:00:00+08:00" });
    for (const [ingredientId, q] of [[b.butterId, 5], [b.ingredientId.Cream!, 3]] as const) {
      const line = await r.addLine(id, { ingredientId, deliveredQuantity: q });
      await r.confirmLine(line, { rejectedQuantity: 0 });
    }
    await r.close(id);
    expect((await b.bakery.orders(OWNER).list()).map((o) => o.status)).toEqual(["received"]);
  });
});

describe("Staff never see money (I5, Q28)", () => {
  test("lost sales in RM are the Owner's", async () => {
    const { bakery } = await smallBakery();
    await expect(bakery.insights(STAFF).lostSales({ date: "2026-12-02" })).rejects.toThrow("Only the Owner sees what was lost");
  });
});

describe("a reading that contradicts itself goes to a person (I7)", () => {
  test("'fresh' with defective items counted is not accepted by default", () => {
    expect(suggestVerdict({ status: "fresh", confidence: 0.95, hiddenOrUnclear: "", countDefective: 3 })).toBe("needs_inspection");
    expect(suggestVerdict({ status: "fresh", confidence: 0.95, hiddenOrUnclear: "", countDefective: 0 })).toBe("accept_suggested");
  });

  test("more defective than visible is not a reading", () => {
    const reply = JSON.stringify({
      overall: "fresh",
      hidden_or_unclear: "",
      confidence: 0.95,
      items: [{ name: "Eggs", count_visible: 30, count_defective: 40, status: "fresh", defects: [], evidence: "" }],
    });
    expect(parseReading("condition", reply)).toBeNull();
  });
});

describe("a baker's reason for a changed number is kept (I9, Q23)", () => {
  test("confirm stores the reason next to the changed product", async () => {
    const { db, bakery } = await smallBakery();
    const [p] = await db.as(OWNER).query<{ id: number }>(`insert into products (name, category, price) values ('Kaya roll', 'roll', 2.8) returning id`);
    await bakery.bakePlan(OWNER).set("2026-12-02", [{ productId: p!.id, planned: 40 }]);
    await bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00", changes: { "Kaya roll": 30 }, reasons: { "Kaya roll": "Ran out of kaya" } });
    expect(await db.as(OWNER).query(`select actual_quantity as actual, change_reason as reason from bake_plans`)).toEqual([
      { actual: 30, reason: "Ran out of kaya" },
    ]);
  });
});

describe("stock and receiving inputs (N2, N3)", () => {
  test("Waste naming a lot that does not exist is refused", async () => {
    const { bakery, receive, ingredientId } = await smallBakery();
    await receive({ ingredient: "Cream", quantity: 3, at: "2026-12-01T08:00:00+08:00", expiry: "2026-12-05" });
    await expect(
      bakery.stock(STAFF).waste({ ingredientId: ingredientId.Cream!, quantity: 1, at: "2026-12-02T08:00:00+08:00", reason: "x", expiryDate: "2099-01-01" }),
    ).rejects.toThrow("No Cream expiring on 2099-01-01");
  });

  test("an expiry date must be a real date, not a word", async () => {
    const { bakery, supplierId, ingredientId } = await smallBakery();
    const r = bakery.receiving(STAFF);
    const id = await r.start({ supplierId, receivedAt: "2026-12-02T08:00:00+08:00" });
    const line = await r.addLine(id, { ingredientId: ingredientId.Cream!, deliveredQuantity: 3 });
    await expect(r.setExpiry(line, "tomorrow")).rejects.toThrow("is not a date like 2026-12-31");
    await expect(r.setExpiry(line, "2026-02-30")).rejects.toThrow("is not a date like 2026-12-31");
  });

  test("a delivered quantity must be above 0 and believable", async () => {
    const { bakery, supplierId, ingredientId } = await smallBakery();
    const r = bakery.receiving(STAFF);
    const id = await r.start({ supplierId, receivedAt: "2026-12-02T08:00:00+08:00" });
    await expect(r.addLine(id, { ingredientId: ingredientId.Cream!, deliveredQuantity: 0 })).rejects.toThrow("Delivered quantity must be more than 0");
    await expect(r.addLine(id, { ingredientId: ingredientId.Cream!, deliveredQuantity: 1e12 })).rejects.toThrow("Delivered quantity must be more than 0");
  });
});
