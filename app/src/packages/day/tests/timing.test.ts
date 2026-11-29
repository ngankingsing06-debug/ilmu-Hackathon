import { describe, expect, test } from "vitest";
import { OWNER, STAFF } from "../../db/index.js";
import { smallBakery } from "./helpers.js";

/** Stock, ordering and clock mistakes found by the code review of 2026-11-28 (findings 6–9). */

describe("lots follow time (finding 8)", () => {
  test("cream used before a lot arrived is not taken from that lot", async () => {
    const { bakery, receive, ingredientId } = await smallBakery();
    await receive({ ingredient: "Cream", quantity: 10, at: "2026-12-01T08:00:00+08:00", expiry: "2026-12-20" }); // lot A
    await bakery.stock(OWNER).record({ ingredientId: ingredientId.Cream!, quantity: -10, kind: "consumed", occurredAt: "2026-12-02T10:00:00+08:00" });
    await receive({ ingredient: "Cream", quantity: 10, at: "2026-12-03T08:00:00+08:00", expiry: "2026-12-05" }); // lot B

    const stock = bakery.stock(OWNER);
    // Lot A was used up on 2 Dec. Lot B (10 l) is all that is left, and it is gone after 5 Dec.
    expect(await stock.usableOn("2026-12-06")).toEqual({});
    expect((await stock.useFirst({ today: "2026-12-03", withinDays: 3 })).map((l) => [l.remaining, l.expiryDate])).toEqual([[10, "2026-12-05"]]);
  });
});

async function bakeryMakingCreamPuffs() {
  const b = await smallBakery();
  const o = b.db.as(OWNER);
  await o.query(`update ingredients set default_supplier_id = $1, buffer_quantity = 0 where name = 'Cream'`, [b.supplierId]);
  await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 12.5, '2026-11-25')`, [
    b.supplierId,
    b.ingredientId.Cream,
  ]);
  const [p] = await o.query<{ id: number }>(`insert into products (name, category, price) values ('Cream puff', 'pastry', 3) returning id`);
  await o.query(`insert into recipes (product_id, ingredient_id, quantity_per_unit) values ($1, $2, 1)`, [p!.id, b.ingredientId.Cream]);
  for (const day of ["2026-12-03", "2026-12-04", "2026-12-05"]) await b.bakery.bakePlan(OWNER).set(day, [{ productId: p!.id, planned: 10 }]);
  return b;
}

const creamOrdered = async (b: Awaited<ReturnType<typeof smallBakery>>) =>
  (await b.bakery.orders(OWNER).suggest({ from: "2026-12-03", to: "2026-12-05", deliverOn: "2026-12-03" })).orders
    .flatMap((o) => o.lines)
    .find((l) => l.ingredient === "Cream")?.quantity ?? 0;

describe("purchase suggestions over several days (findings 6–7)", () => {
  test("stock that expires part-way through the range only counts for the days before it expires", async () => {
    const b = await bakeryMakingCreamPuffs();
    await b.receive({ ingredient: "Cream", quantity: 30, at: "2026-12-02T08:00:00+08:00", expiry: "2026-12-03" });
    // Need 10 l a day on 3, 4, 5 Dec. The 30 l lot serves 3 Dec only (expires that day): 30 − 10 = 20 l to order.
    expect(await creamOrdered(b)).toBe(20);
  });

  test("a confirmed order arriving within the range is on the way; one due before the range is not", async () => {
    const b = await bakeryMakingCreamPuffs();
    const orders = b.bakery.orders(OWNER);
    const { orders: early } = await orders.suggest({ from: "2026-12-01", to: "2026-12-01", deliverOn: "2026-12-01" });
    // nothing is baked on 1 Dec, so no order for it
    expect(early).toEqual([]);

    expect(await creamOrdered(b)).toBe(30);
    const [draft] = await orders.list({ status: "draft" });
    await orders.confirm(draft!.id, { at: "2026-12-02T21:00:00+08:00" });
    expect(await creamOrdered(b)).toBe(0); // the confirmed 30 l arrive on 3 Dec

    // An order confirmed for 1 Dec has arrived by 3 Dec (it is in stock, or it never came): not "on the way".
    await b.db.as(OWNER).query(`update purchase_orders set deliver_on = '2026-12-01' where id = $1`, [draft!.id]);
    expect(await creamOrdered(b)).toBe(30);
  });
});

describe("the bakery's clock (finding 9)", () => {
  test("a POS time without an offset is Malaysia time", async () => {
    const { bakery, db } = await smallBakery();
    await db.as(OWNER).query(`insert into products (name, category, price) values ('Kaya roll', 'roll', 2.8)`);
    await bakery.sales(OWNER).importPosCsv("receipt_id,sold_at,product,quantity,unit_price\nR1,2026-12-02T19:30:00,Kaya roll,1,2.80\n");
    const history = await bakery.sales(OWNER).history({ from: "2026-12-01", to: "2026-12-03" });
    expect(history.map((d) => [d.date, d.sales])).toEqual([["2026-12-02", [{ minute: 19 * 60 + 30, quantity: 1 }]]]);
  });

  test("a delivery time without an offset is Malaysia time", async () => {
    const { bakery, supplierId } = await smallBakery();
    const r = bakery.receiving(STAFF);
    const id = await r.start({ supplierId, receivedAt: "2026-12-02T08:00:00" });
    expect((await r.get(id)).receivedAt.toISOString()).toBe("2026-12-02T00:00:00.000Z"); // 08:00 in Kuala Lumpur = 00:00 UTC
  });
});

describe("Returns (spec US11)", () => {
  test("a Return can end as refunded", async () => {
    const { bakery, receive } = await smallBakery();
    await receive({ ingredient: "Eggs", quantity: 30, rejected: 2, at: "2026-12-02T08:00:00+08:00" });
    const returns = bakery.returns(OWNER);
    const [draft] = await returns.list();
    await returns.request(draft!.id, { at: "2026-12-02T09:00:00+08:00", remedy: "refund" });
    await returns.updateStatus(draft!.id, "refunded");
    expect((await returns.list())[0]!.status).toBe("refunded");
  });
});
