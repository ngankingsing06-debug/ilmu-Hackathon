// Ticket real-shop/09, spec "Setup day" and "Every POS product known": the sample shop set up from its own
// files: the POS history adds every product (no stock link), the items sheet links the managed ones with each
// Supplier's pack and names, the opening count goes in once, and the setup check says what the export allows.
import { describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF } from "../../db/index.js";
import { salesFor } from "../../sales/index.js";
import { DEFAULT_SEED, generateSampleShop } from "../../sample-shop/index.js";
import { stockFor } from "../../stock/index.js";
import { parseItemsSheet, parseStockSheet, parseSuppliersSheet, setupFor } from "../index.js";

const shop = generateSampleShop({ seed: DEFAULT_SEED });
/** The first 15,000 lines of the first receipt file (cut between receipts): about two months. */
const slice = (() => {
  const lines = shop.files[shop.receiptParts[0]!]!.trimEnd().split("\n");
  let end = 15_001;
  while (lines[end]?.split(",")[0] === lines[end - 1]!.split(",")[0]) end++;
  return lines.slice(0, end).join("\n") + "\n";
})();
const sliceProducts = new Set(slice.trimEnd().split("\n").slice(1).map((l) => l.split(",")[2]));

describe("setting the sample shop up from its files", () => {
  test("the POS history adds every product it sells, with no stock link; the items sheet links only the managed ones", async () => {
    const db = await openDb();
    const imported = await salesFor(db.as(OWNER), { retail: true }).importPosCsv(slice);
    expect(imported.skipped).toEqual([]);
    expect(imported.newProducts.length).toBe(sliceProducts.size);
    const setup = setupFor(db.as(OWNER));
    expect(await setup.suppliers(parseSuppliersSheet(shop.files["setup/suppliers.csv"]!))).toEqual({ added: 6, updated: 0 });
    const items = parseItemsSheet(shop.files["setup/items.csv"]!);
    expect(items.length).toBeGreaterThanOrEqual(20);
    expect(await setup.items(items, { stockStartedOn: "2026-12-05" })).toEqual({ linked: items.length, supplierItems: items.length });
    const [counts] = await db.as(OWNER).query<{ products: number; linked: number; supplierItems: number }>(
      `select (select count(*)::int from products) as products, (select count(*)::int from products where stock_item_id is not null) as linked,
              (select count(*)::int from supplier_items) as "supplierItems"`,
    );
    // Items on the sheet that the slice never sold are added too.
    expect(counts).toEqual({ products: new Set([...sliceProducts, ...items.map((i) => i.product)]).size, linked: items.length, supplierItems: items.length });
    // Each Supplier's pack and own names are kept; the sheet again changes nothing.
    const [jar] = await db.as(OWNER).query(`select si.names, si.units_per_pack as "unitsPerPack", s.name as supplier from supplier_items si
      join suppliers s on s.id = si.supplier_id join ingredients i on i.id = si.ingredient_id where i.name = 'SMP-Ceria Cookie jar 500 ml'`);
    expect(jar).toEqual({ names: ["饼干罐 500ml", "饼干罐"], unitsPerPack: 48, supplier: "SMP-Kotak Ceria Packaging" });
    expect(await setup.items(items, { stockStartedOn: "2026-12-05" })).toEqual({ linked: 0, supplierItems: items.length });
    expect(await setup.suppliers(parseSuppliersSheet(shop.files["setup/suppliers.csv"]!))).toEqual({ added: 0, updated: 6 });
  }, 120_000);

  test("the opening count goes in once, with expiry dates where the item needs them", async () => {
    const db = await openDb();
    const setup = setupFor(db.as(OWNER));
    await setup.suppliers(parseSuppliersSheet(shop.files["setup/suppliers.csv"]!));
    await setup.items(parseItemsSheet(shop.files["setup/items.csv"]!), { stockStartedOn: "2026-12-05" });
    const rows = parseStockSheet(shop.files["setup/opening-stock.csv"]!);
    expect(await setup.openingStock(rows, { day: "2026-12-05" })).toEqual({ items: rows.length });
    const onHand = await stockFor(db.as(OWNER)).onHand();
    expect(Object.keys(onHand).length).toBe(rows.length);
    for (const r of rows) expect([r.product, onHand[r.product]]).toEqual([r.product, r.quantity]);
    const butter = rows.find((r) => r.product.includes("Unsalted butter"))!;
    expect(butter.expiry).toBe("2027-01-04");
    expect((await stockFor(db.as(OWNER)).lots()).find((l) => l.ingredient === butter.product)).toMatchObject({ expiryDate: "2027-01-04", remaining: butter.quantity });
    await expect(setup.openingStock(rows.slice(0, 1), { day: "2026-12-05" })).rejects.toThrow(/already in/);
    await expect(setup.openingStock([{ product: "SMP-Not managed", quantity: 1, expiry: null }], { day: "2026-12-05" })).rejects.toThrow(/not a managed item/);
  });

  test("the setup check says what the export allows (screen 20), and writes nothing", async () => {
    const db = await openDb();
    const setup = setupFor(db.as(OWNER));
    const check = await setup.check(slice, { stockSheet: true });
    expect(check).toMatchObject({
      receiptLines: true, decimals: true, refunds: true, tradeColumn: true, memberNumber: false, noteField: false, stockCounts: "snapshot",
      productsInPos: sliceProducts.size, managed: 0, covers: { from: "2024-10-01" },
    });
    expect(check.weeksOfHistory).toBeGreaterThanOrEqual(8);
    expect(check.preview.skipped).toEqual([]);
    expect(await db.as(OWNER).query(`select 1 from products`)).toEqual([]);
    // A POS that only exports day totals: one row per product per day, no receipt numbers repeat.
    const totals = "receipt_id,sold_at,product,quantity,unit_price,member_no\nD1,2026-12-01T21:00:00+08:00,Flour,40,3.00,\nD2,2026-12-01T21:00:00+08:00,Sugar,12,2.80,\n";
    expect(await setup.check(totals)).toMatchObject({ receiptLines: false, decimals: false, refunds: false, tradeColumn: false, memberNumber: true, stockCounts: null });
  }, 120_000);

  test("only the Owner sets the shop up", async () => {
    const db = await openDb();
    await expect(setupFor(db.as(STAFF)).suppliers([])).rejects.toThrow(/Owner/);
    await expect(setupFor(db.as(STAFF)).check("x")).rejects.toThrow(/Owner/);
  });

  test("a sheet with a missing column or a bad value is refused with its line", () => {
    expect(() => parseItemsSheet("product,unit\nFlour,kg\n")).toThrow(/missing the columns pack_size, supplier, units_per_pack/);
    expect(() => parseItemsSheet("product,unit,pack_size,supplier,units_per_pack\nFlour,bag,1,A,1\n")).toThrow(/Line 2: unit "bag"/);
    expect(() => parseSuppliersSheet("supplier,whatsapp,lead_days,order_cycle_days\nA,12,1,7\n")).toThrow(/Line 2: WhatsApp/);
  });

  test("a local WhatsApp number is kept as WhatsApp writes it, 60… (review r1, I-6)", () => {
    expect(parseSuppliersSheet("supplier,whatsapp,lead_days,order_cycle_days\nA,011-1000 003,1,7\nB,+60 12 345 6789,1,7\n").map((r) => r.whatsapp)).toEqual(["60111000003", "60123456789"]);
  });

  test("a Supplier's Telegram username is an optional column, kept without @ (user 2026-12-08)", async () => {
    const sheet = "supplier,whatsapp,telegram,lead_days,order_cycle_days\nA,60111000003,@kedai_tepung,1,7\nB,60123456789,https://t.me/AhSeng88,1,7\nC,60123456780,,1,7\n";
    expect(parseSuppliersSheet(sheet).map((r) => r.telegram)).toEqual(["kedai_tepung", "AhSeng88", null]);
    // A sheet without the column still reads, and a name Telegram would not accept is refused with its line.
    expect(parseSuppliersSheet("supplier,whatsapp,lead_days,order_cycle_days\nA,60111000003,1,7\n")[0]!.telegram).toBeNull();
    expect(() => parseSuppliersSheet("supplier,whatsapp,telegram,lead_days,order_cycle_days\nA,60111000003,ab c,1,7\n")).toThrow(/Line 2: Telegram username/);

    const db = await openDb();
    const setup = setupFor(db.as(OWNER));
    await setup.suppliers(parseSuppliersSheet(sheet));
    const kept = () => db.as(OWNER).query<{ name: string; telegram: string | null }>(`select name, telegram from suppliers order by name`);
    expect(await kept()).toEqual([{ name: "A", telegram: "kedai_tepung" }, { name: "B", telegram: "AhSeng88" }, { name: "C", telegram: null }]);
    // Reading a sheet again without the column (or with it empty) keeps the username already on record.
    await setup.suppliers(parseSuppliersSheet("supplier,whatsapp,lead_days,order_cycle_days\nA,60111000003,1,7\n"));
    expect((await kept())[0]).toEqual({ name: "A", telegram: "kedai_tepung" });
  });
});
