// Ticket real-shop/09 (spec "Decimal sales quantities", "Every POS product known", "Upload-only device link"):
// the retail POS import takes weighed lines, refunds and voids without hiding their receipts, adds every POS
// product to the catalogue, marks trade receipts, previews exactly what it will write, and can be undone
// for 24 hours.
import { describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { openBakery } from "../index.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";

async function shop() {
  const db = await openDb();
  const store = openBakery({ db, vision: mockVision({}), retail: true });
  const [supplier] = await db.as(OWNER).query<{ id: number }>(
    `insert into suppliers (name, whatsapp, return_window_hours, lead_days) values ('Mak Teh', '60123456789', 24, 2) returning id`,
  );
  const jam = await store.catalog(OWNER).addProduct({
    name: "Pineapple jam (per kg)", unit: "kg", packSize: 5, sellingPrice: 18, supplierId: supplier!.id, safetyStock: 2, stockStartedOn: "2026-11-01",
  });
  const r = store.receiving(STAFF);
  const id = await r.start({ supplierId: supplier!.id, receivedAt: "2026-11-30T08:00:00+08:00" });
  const line = await r.addLine(id, { ingredientId: jam.stockItemId, deliveredQuantity: 10 });
  await r.setExpiry(line, "2027-01-31");
  await r.confirmLine(line, { rejectedQuantity: 0 });
  await r.close(id);
  await db.as(OWNER).query(`insert into products (name, category, price) values ('Tart mould', 'Tools', 7.9)`);
  return { db, store, jam };
}

describe("weighed lines, refunds and voids", () => {
  test("a 0.5 kg line and a refund line import without hiding their receipts; the refund goes back to stock", async () => {
    const { store } = await shop();
    const csv = `${HEAD}R1,2026-12-01T10:00:00+08:00,Pineapple jam (per kg),0.5,18.00\nR1,2026-12-01T10:00:00+08:00,Tart mould,1,7.90\n` +
      `R2,2026-12-02T11:00:00+08:00,Pineapple jam (per kg),-1.25,18.00\nR2,2026-12-02T11:00:00+08:00,Tart mould,2,7.90\n`;
    const result = await store.sales(OWNER).importPosCsv(csv);
    expect(result).toMatchObject({ receipts: 2, lines: 4, skipped: [], refunds: 1, voids: 0, decimalLines: 2 });
    expect(await store.stock(OWNER).onHand()).toEqual({ "Pineapple jam (per kg)": 10.75 });
    const sales = store.sales(OWNER);
    expect((await sales.receipts({ from: "2026-12-01", to: "2026-12-02" })).map((r) => [r.id, r.lines])).toEqual([
      ["R1", [{ product: "Pineapple jam (per kg)", quantity: 0.5 }, { product: "Tart mould", quantity: 1 }]],
      ["R2", [{ product: "Tart mould", quantity: 2 }]],
    ]);
    expect((await sales.dayCounts("2026-12-01")).units).toBe(1.5);
  });

  test("a refund naming its receipt (refund_of) is taken off that receipt's basket; a void cancels its line", async () => {
    const { store } = await shop();
    const head = "receipt_id,sold_at,product,quantity,unit_price,refund_of\n";
    const csv = `${head}R1,2026-12-01T10:00:00+08:00,Pineapple jam (per kg),2,18.00,\nR1,2026-12-01T10:00:00+08:00,Tart mould,1,7.90,\n` +
      `R1,2026-12-01T10:00:00+08:00,Tart mould,-1,7.90,\nR1,2026-12-01T10:00:00+08:00,Tart mould,1,7.90,\n` +
      `R9,2026-12-03T09:00:00+08:00,Pineapple jam (per kg),-2,18.00,R1\n`;
    const result = await store.sales(OWNER).importPosCsv(csv);
    expect(result).toMatchObject({ receipts: 2, lines: 3, refunds: 1, voids: 1, skipped: [] });
    expect((await store.sales(OWNER).receipts({ from: "2026-12-01", to: "2026-12-03" })).map((r) => [r.id, r.lines])).toEqual([
      ["R1", [{ product: "Tart mould", quantity: 1 }]],
    ]);
    // Sold 2, given back 2.
    expect(await store.stock(OWNER).onHand()).toEqual({ "Pineapple jam (per kg)": 10 });
  });

  test("exponents, zero and more than 3 decimals are still refused, and hold their receipt back", async () => {
    const { store } = await shop();
    const csv = `${HEAD}R1,2026-12-01T10:00:00+08:00,Tart mould,1e3,7.90\nR2,2026-12-01T10:00:00+08:00,Tart mould,0,7.90\n` +
      `R3,2026-12-01T10:00:00+08:00,Tart mould,0.1234,7.90\nR3,2026-12-01T10:00:00+08:00,Pineapple jam (per kg),1,18.00\nR4,2026-12-01T10:00:00+08:00,Tart mould,2,7.90\n`;
    const result = await store.sales(OWNER).importPosCsv(csv);
    expect(result.receipts).toBe(1);
    expect(result.skipped.map((s) => s.line)).toEqual([2, 3, 4, 5]);
    expect(result.skipped[0]!.reason).toMatch(/1e3 is not a number/);
    expect(result.skipped[1]!.reason).toMatch(/is 0/);
    expect(result.skipped[2]!.reason).toMatch(/more than 3 decimals/);
  });
});

describe("every POS product is known; trade receipts are kept apart", () => {
  test("a product the shop has not seen is added to the catalogue without a stock link, once", async () => {
    const { store, db } = await shop();
    const csv = `${HEAD}R1,2026-12-01T10:00:00+08:00,Tart mould,1,7.90\nR1,2026-12-01T10:00:00+08:00,Rose essence 30 ml,1,4.50\n`;
    const first = await store.sales(OWNER).importPosCsv(csv);
    expect([first.lines, first.newProducts, first.unknownProducts]).toEqual([2, ["Rose essence 30 ml"], []]);
    const again = await store.sales(OWNER).importPosCsv(`${HEAD}R2,2026-12-02T10:00:00+08:00,Rose essence 30 ml,2,4.50\n`);
    expect(again.newProducts).toEqual([]);
    expect(await db.as(OWNER).query(`select name, price, stock_item_id as "stockItemId" from products where name like 'Rose%'`)).toEqual([
      { name: "Rose essence 30 ml", price: 4.5, stockItemId: null },
    ]);
  });

  test("a receipt marked trade by the POS, and one with more than 15 products, are trade receipts", async () => {
    const { store } = await shop();
    const lines = Array.from({ length: 16 }, (_, i) => `T2,2026-12-01T11:00:00+08:00,Item ${i},1,1.00,`).join("\n");
    const csv = `receipt_id,sold_at,product,quantity,unit_price,customer_type\nT1,2026-12-01T10:00:00+08:00,Tart mould,24,7.10,trade\n` +
      `${lines}\nH1,2026-12-01T12:00:00+08:00,Tart mould,1,7.90,\n`;
    const result = await store.sales(OWNER).importPosCsv(csv);
    expect(result.tradeReceipts).toBe(2);
    const view = await store.sales(OWNER).receipts({ from: "2026-12-01", to: "2026-12-01" });
    expect(view.map((r) => [r.id, r.trade])).toEqual([["T1", true], ["T2", true], ["H1", false]]);
  });
});

describe("preview, Undo and the list of imports", () => {
  const CSV = `${HEAD}R1,2026-12-01T10:00:00+08:00,Pineapple jam (per kg),0.5,18.00\nR1,2026-12-01T10:00:00+08:00,Glaze,1,6.00\n` +
    `R2,2026-12-02T10:00:00+08:00,Pineapple jam (per kg),-1,18.00\n`;

  test("the preview's counts are exactly what the import then writes, and the preview writes nothing", async () => {
    const { store, db } = await shop();
    const count = async () => (await db.as(OWNER).query<{ n: number }>(
      `select (select count(*) from sales_lines) + (select count(*) from products) + (select count(*) from stock_movements) + (select count(*) from pos_imports) as n`,
    ))[0]!.n;
    const before = await count();
    const preview = await store.sales(OWNER).importPosCsv(CSV, {}, { dryRun: true });
    expect(await count()).toBe(before);
    const done = await store.sales(OWNER).importPosCsv(CSV);
    expect({ ...preview, importId: done.importId }).toEqual(done);
    expect(done.importId).toEqual(expect.any(Number));
  });

  test("Undo restores the previous state within 24 hours: receipts, stock, added products, covered days", async () => {
    const { store, db } = await shop();
    const sales = store.sales(OWNER);
    await sales.importPosCsv(`${HEAD}R0,2026-11-30T10:00:00+08:00,Tart mould,1,7.90\n`, {}, { at: "2026-11-30T20:00:00+08:00" });
    const snapshot = async () => ({
      receipts: await db.as(OWNER).query(`select pos_receipt_id from sales_receipts order by 1`),
      products: await db.as(OWNER).query(`select name from products order by 1`),
      stock: await store.stock(OWNER).onHand(),
      coveredUntil: await sales.coveredUntil(),
    });
    const before = await snapshot();
    const done = await sales.importPosCsv(CSV, {}, { at: "2026-12-02T21:00:00+08:00", source: "upload_link" });
    expect((await snapshot()).coveredUntil).toBe("2026-12-02");
    const listed = await sales.imports("2026-12-02T00:00:00+08:00");
    expect(listed).toEqual([expect.objectContaining({ id: done.importId, source: "upload_link", receipts: 2, lines: 3, refunds: 1, newProducts: 1, undoUntil: "2026-12-03T13:00:00.000Z", undoneAt: null })]);

    expect(await sales.undoImport(done.importId!, "2026-12-03T20:59:00+08:00")).toEqual({ receipts: 2, lines: 3, products: 1 });
    expect(await snapshot()).toEqual(before);
    expect((await sales.imports("2026-12-02T00:00:00+08:00"))[0]).toMatchObject({ undoUntil: null, undoneAt: "2026-12-03T12:59:00.000Z" });
    await expect(sales.undoImport(done.importId!, "2026-12-03T21:00:00+08:00")).rejects.toThrow(/already undone/);
  });

  test("Undo is refused after 24 hours, and to Staff", async () => {
    const { store } = await shop();
    const done = await store.sales(OWNER).importPosCsv(CSV, {}, { at: "2026-12-02T21:00:00+08:00" });
    await expect(store.sales(OWNER).undoImport(done.importId!, "2026-12-03T21:00:01+08:00")).rejects.toThrow(/24 hours/);
    await expect(store.sales(STAFF).undoImport(done.importId!, "2026-12-02T22:00:00+08:00")).rejects.toThrow(/Owner/);
    expect((await store.sales(OWNER).receipts({ from: "2026-12-01", to: "2026-12-02" })).length).toBe(1);
  });
});
