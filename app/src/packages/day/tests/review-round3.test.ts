// Findings of the scoring review of 2026-11-29, round 3 (result/reviews/2026-11-29-backend-r3.md).
import { describe, expect, test } from "vitest";
import { OWNER, STAFF } from "../../db/index.js";
import { smallBakery } from "./helpers.js";

const POS = "receipt_id,sold_at,product,quantity,unit_price\n";

describe("Waste comes out of the lot that went bad (I1)", () => {
  test("throwing away 2 l of expired cream takes the expired lot, not the fresh one", async () => {
    const { bakery, receive, ingredientId } = await smallBakery();
    await receive({ ingredient: "Cream", quantity: 2, at: "2026-11-25T08:00:00+08:00", expiry: "2026-12-01" });
    await receive({ ingredient: "Cream", quantity: 5, at: "2026-11-30T08:00:00+08:00", expiry: "2026-12-10" });
    await bakery.stock(STAFF).waste({ ingredientId: ingredientId.Cream!, quantity: 2, at: "2026-12-02T09:00:00+08:00", reason: "Expired" });

    const stock = bakery.stock(OWNER);
    expect(await stock.useFirst({ today: "2026-12-02", withinDays: 3 })).toEqual([]);
    expect(await stock.usableOn("2026-12-03")).toEqual({ Cream: 5 });
  });

  test("Waste can name its lot by expiry date (a fresh lot dropped on the floor)", async () => {
    const { bakery, receive, ingredientId } = await smallBakery();
    await receive({ ingredient: "Cream", quantity: 3, at: "2026-11-30T08:00:00+08:00", expiry: "2026-12-04" });
    await receive({ ingredient: "Cream", quantity: 5, at: "2026-12-01T08:00:00+08:00", expiry: "2026-12-10" });
    await bakery.stock(STAFF).waste({
      ingredientId: ingredientId.Cream!, quantity: 1, at: "2026-12-02T09:00:00+08:00", reason: "Spilled", expiryDate: "2026-12-10",
    });
    expect((await bakery.stock(OWNER).lots()).map((l) => [l.expiryDate, l.remaining])).toEqual([
      ["2026-12-04", 3],
      ["2026-12-10", 4],
    ]);
  });

  test("a Waste quantity that is not a number is refused as such (N3)", async () => {
    const { bakery, receive, ingredientId } = await smallBakery();
    await receive({ ingredient: "Cream", quantity: 3, at: "2026-11-30T08:00:00+08:00" });
    await expect(
      bakery.stock(STAFF).waste({ ingredientId: ingredientId.Cream!, quantity: Number.NaN, at: "2026-12-02T09:00:00+08:00", reason: "x" }),
    ).rejects.toThrow("Waste quantity must be more than 0");
  });
});

async function creamPuffBakery() {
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

describe("an order's life after the Owner's OK (I2)", () => {
  test("a sent order gets no second message; the Delivery that brings it marks it received", async () => {
    const b = await creamPuffBakery();
    const orders = b.bakery.orders(OWNER);
    const [order] = (await orders.suggest({ from: "2026-12-03", to: "2026-12-05", deliverOn: "2026-12-03" })).orders;
    await orders.confirm(order!.id, { at: "2026-12-02T21:00:00+08:00" });
    expect((await b.bakery.agent(OWNER).orderMessages()).map((m) => m.orderId)).toEqual([order!.id]);

    await orders.markSent(order!.id, { at: "2026-12-02T21:05:00+08:00" });
    expect(await b.bakery.agent(OWNER).orderMessages()).toEqual([]);
    expect(await b.bakery.agent(OWNER).negotiationMessages({ today: "2026-12-02" })).toEqual([]);

    await b.receive({ ingredient: "Cream", quantity: 30, at: "2026-12-03T08:00:00+08:00" });
    expect((await orders.list()).map((o) => o.status)).toEqual(["received"]);
  });

  test("a confirmed order is not drafted again after its delivery day", async () => {
    const b = await creamPuffBakery();
    const orders = b.bakery.orders(OWNER);
    const [order] = (await orders.suggest({ from: "2026-12-03", to: "2026-12-05", deliverOn: "2026-12-03" })).orders;
    await orders.confirm(order!.id, { at: "2026-12-02T21:00:00+08:00" });
    expect(await b.bakery.agent(OWNER).orderMessages({ today: "2026-12-04" })).toEqual([]);
  });

  test("an order past its delivery day that never came is reported as overdue, not counted as stock", async () => {
    const b = await creamPuffBakery();
    const orders = b.bakery.orders(OWNER);
    const [order] = (await orders.suggest({ from: "2026-12-03", to: "2026-12-05", deliverOn: "2026-12-02" })).orders;
    await orders.confirm(order!.id, { at: "2026-12-01T21:00:00+08:00" });
    await orders.markSent(order!.id, { at: "2026-12-01T21:05:00+08:00" });

    const night = await orders.suggest({ from: "2026-12-03", to: "2026-12-05", deliverOn: "2026-12-03" });
    expect(night.overdue).toEqual([{ orderId: order!.id, supplier: "Ladang Telur", deliverOn: "2026-12-02" }]);
    expect(night.orders.flatMap((o) => o.lines).map((l) => [l.ingredient, l.quantity])).toEqual([["Cream", 30]]);

    await orders.cancel(order!.id);
    expect((await orders.suggest({ from: "2026-12-03", to: "2026-12-05", deliverOn: "2026-12-03" })).overdue).toEqual([]);
  });

  test("planned days still to bake take stock first even when no day was ever confirmed (N6)", async () => {
    const b = await creamPuffBakery();
    await b.receive({ ingredient: "Cream", quantity: 20, at: "2026-12-02T08:00:00+08:00" });
    // 3 Dec (10 l) is still to bake: of the 20 l, 10 are left for 4–5 Dec, which need 20.
    const { orders } = await b.bakery.orders(OWNER).suggest({ from: "2026-12-04", to: "2026-12-05", deliverOn: "2026-12-04" });
    expect(orders.flatMap((o) => o.lines).map((l) => [l.ingredient, l.quantity])).toEqual([["Cream", 10]]);
  });
});

describe("POS import (I3, I4)", () => {
  async function shop() {
    const b = await smallBakery();
    await b.db.as(OWNER).query(`insert into products (name, category, price) values ('Kaya roll', 'roll', 2.8)`);
    return b;
  }

  // The reviewer suggested skipping such a receipt whole. A real POS also sells things the bakery
  // never plans (drinks), so that would drop the bread on every receipt with a coffee. Instead a
  // later import adds the lines of products the receipt does not have yet.
  test("a product added after its first import is not lost: importing the file again adds its lines", async () => {
    const { db, bakery } = await shop();
    const csv = `${POS}R7,2026-12-02T09:00:00+08:00,Kaya roll,1,2.80\nR7,2026-12-02T09:00:00+08:00,Pandan roll,2,3.00\n`;
    const first = await bakery.sales(OWNER).importPosCsv(csv);
    expect([first.receipts, first.lines, first.unknownProducts]).toEqual([1, 1, ["Pandan roll"]]);

    await db.as(OWNER).query(`insert into products (name, category, price) values ('Pandan roll', 'roll', 3)`);
    const again = await bakery.sales(OWNER).importPosCsv(csv);
    expect([again.receipts, again.lines, again.duplicates]).toEqual([0, 1, 1]);
    expect((await bakery.sales(OWNER).receipts({ from: "2026-12-02", to: "2026-12-02" })).map((r) => r.lines)).toEqual([
      [
        { product: "Kaya roll", quantity: 1 },
        { product: "Pandan roll", quantity: 2 },
      ],
    ]);
    // A third import adds nothing.
    expect((await bakery.sales(OWNER).importPosCsv(csv)).lines).toBe(0);
  });

  test("a date that does not exist or a huge quantity skips that row; the rest of the export comes in", async () => {
    const { bakery } = await shop();
    const result = await bakery.sales(OWNER).importPosCsv(
      `${POS}R2,2026-02-30T09:00:00+08:00,Kaya roll,1,2.80\nR3,2026-12-02T09:00:00+08:00,Kaya roll,2,2.80\nR4,2026-12-02T09:05:00+08:00,Kaya roll,3000000000,2.80\n`,
    );
    expect([result.receipts, result.lines]).toEqual([1, 1]);
    expect(result.skipped.map((s) => s.line)).toEqual([2, 4]);
    expect(result.skipped[0]!.reason).toContain("2026-02-30");
  });
});

describe("goods counted in pieces (N1)", () => {
  test("half an egg cannot be rejected", async () => {
    const { bakery, supplierId, ingredientId } = await smallBakery();
    const r = bakery.receiving(STAFF);
    const id = await r.start({ supplierId, receivedAt: "2026-12-02T08:00:00+08:00" });
    const line = await r.addLine(id, { ingredientId: ingredientId.Eggs!, deliveredQuantity: 300 });
    await expect(r.confirmLine(line, { rejectedQuantity: 2.5 })).rejects.toThrow("Eggs are counted in whole pcs");
  });
});
