// Ticket real-shop/18: switching from the sample shop to the shop's own data is one step that removes every
// SMP- row and everything made from it (sales, products, Suppliers, prices, orders, the agent's log lines
// about them) and nothing else; its preview writes nothing. Real and sample data never mix: the shop's own
// file is refused while sample data is there.
import { describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF, type Db } from "../../db/index.js";
import { salesFor } from "../../sales/index.js";
import { DEFAULT_SEED, generateSampleShop } from "../../sample-shop/index.js";
import { loadSampleShop } from "../../sample-shop/load.js";
import { openShopStore } from "../../screens/shop.js";
import { sampleDataFor } from "../index.js";

const shop = generateSampleShop({ seed: DEFAULT_SEED });
const NOW = new Date("2026-12-06T21:00:00+08:00");

/** Every row of every table the Owner can read, as JSON, in a stable order. */
async function snapshot(db: Db): Promise<Record<string, string[]>> {
  const owner = db.as(OWNER);
  const tables = await owner.query<{ name: string }>(
    `select c.relname as name from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and has_table_privilege(c.oid, 'select') order by 1`,
  );
  const out: Record<string, string[]> = {};
  for (const { name } of tables) {
    // Bookkeeping, not shop data: the migrations run, and the reports cache's change log (0037), which must
    // record the removal so the Owner's reports refresh.
    if (name === "schema_migrations" || name === "report_input_changes") continue;
    const rows = await owner.query<{ row: string }>(`select to_jsonb(t)::text as row from ${name} t`);
    out[name] = rows.map((r) => r.row).sort();
  }
  return out;
}

const changedTables = (a: Record<string, string[]>, b: Record<string, string[]>) =>
  Object.keys({ ...a, ...b }).filter((t) => JSON.stringify(a[t] ?? []) !== JSON.stringify(b[t] ?? [])).sort();

describe("switching from sample data to the shop's own", () => {
  test("removes every SMP- row and what was made from it, and nothing else; the preview counts it and writes nothing", async () => {
    const db = await openDb();
    const store = await openShopStore({ db, now: () => NOW });
    // The shop's own state before any sample data: an upload link (and its log line).
    await store.setup().makeLink("POS computer");
    const before = await snapshot(db);

    // The sample shop: sales history, Suppliers, items with packs, the opening count, a chat's prices.
    await loadSampleShop(db, shop, { parts: 1 });
    const setup = store.setup();
    await setup.suppliersSheet(shop.files["setup/suppliers.csv"]!);
    await setup.itemsSheet(shop.files["setup/items.csv"]!, "2026-12-05");
    await setup.openingStock(shop.files["setup/opening-stock.csv"]!, "2026-12-05");
    const dairy = (await setup.chatSuppliers()).find((s) => s.name === "SMP-Sejuk Dairy Supplies")!;
    const chat = "WhatsApp Chat with SMP-Sejuk Dairy Supplies.txt";
    await setup.importChat({ supplierId: dairy.id, fileName: chat, bytes: new TextEncoder().encode(shop.files[`chats/${chat}`]!) });
    const loaded = await snapshot(db);
    expect(changedTables(before, loaded)).toEqual(expect.arrayContaining(["agent_events", "chat_imports", "price_history", "products", "sales_lines", "sales_receipts", "stock_movements", "supplier_items", "suppliers"]));

    const sample = sampleDataFor(db.as(OWNER));
    expect(await sample.present()).toBe(true);
    const preview = await sample.preview();
    expect(await snapshot(db)).toEqual(loaded);
    expect(preview.products).toBe(Number((await db.as(OWNER).query<{ n: number }>(`select count(*)::int as n from products`))[0]!.n));
    expect(preview.receipts).toBeGreaterThan(10_000);
    expect(preview.suppliers).toBe(6);
    expect(preview.prices).toBeGreaterThan(0);
    expect(preview.events).toBe(1);

    const removed = await sample.remove();
    expect(removed).toEqual(preview);
    expect(await snapshot(db)).toEqual(before);
    expect(await sample.present()).toBe(false);
  }, 240_000);

  test("next to the shop's own rows in the same tables, only the sample rows go", async () => {
    const db = await openDb();
    const owner = db.as(OWNER);
    await salesFor(owner, { retail: true }).importPosCsv(
      "receipt_id,sold_at,product,quantity,unit_price\nR1,2026-12-05T10:00:00+08:00,Tepung 1kg,2,3.50\nR2,2026-12-05T11:00:00+08:00,Gula 1kg,1,4.20\n",
    );
    await owner.query(`insert into suppliers (name, whatsapp, lead_days, order_cycle_days) values ('Kedai Borong Ah Seng', '60123456789', 2, 7)`);
    const before = await snapshot(db);
    // Sample rows that slipped in beside them (written directly: the import itself refuses to mix).
    await owner.query(`insert into products (name, price) values ('SMP-Glaze', 6)`);
    await owner.query(`insert into suppliers (name, whatsapp, lead_days, order_cycle_days) values ('SMP-Sejuk Dairy Supplies', '60111111111', 1, 7)`);
    const [receipt] = await owner.query<{ id: number }>(`insert into sales_receipts (pos_receipt_id, sold_at) values ('SMP-R1', '2026-12-05T12:00:00+08:00') returning id`);
    await owner.query(`insert into sales_lines (receipt_id, product_id, quantity, unit_price) select $1, id, 1, 6 from products where name = 'SMP-Glaze'`, [receipt!.id]);
    expect(await sampleDataFor(owner).remove()).toMatchObject({ products: 1, receipts: 1, lines: 1, suppliers: 1 });
    expect(await snapshot(db)).toEqual(before);
  }, 120_000);

  test("the shop's own file is refused while sample data is there; the preview still works; Staff cannot switch", async () => {
    const db = await openDb();
    const owner = db.as(OWNER);
    await owner.query(`insert into products (name, price) values ('SMP-Glaze', 6)`);
    const sales = salesFor(owner, { retail: true });
    const own = "receipt_id,sold_at,product,quantity,unit_price\nR1,2026-12-05T10:00:00+08:00,Tepung 1kg,2,3.50\n";
    expect((await sales.importPosCsv(own, {}, { dryRun: true })).lines).toBe(1);
    await expect(sales.importPosCsv(own)).rejects.toThrow(/still shows the starter data/);
    const mixed = `${own}R2,2026-12-05T11:00:00+08:00,SMP-Glaze,1,6.00\n`;
    await expect(sales.importPosCsv(mixed)).rejects.toThrow(/mixes starter rows/);
    await expect(sampleDataFor(db.as(STAFF)).remove()).rejects.toThrow(/permission denied|Only the Owner/);
    // The names the screens show without SMP- (app/sample-display.ts): only sample ones, none after the switch.
    await owner.query(`insert into suppliers (name, whatsapp, lead_days, order_cycle_days) values ('SMP-Sejuk Dairy Supplies', '60111111111', 1, 7)`);
    expect((await sampleDataFor(owner).names()).sort()).toEqual(["SMP-Glaze", "SMP-Sejuk Dairy Supplies"]);
    await sampleDataFor(owner).remove();
    expect(await sampleDataFor(owner).names()).toEqual([]);
    expect((await sales.importPosCsv(own)).lines).toBe(1);
    // And the sample shop is refused once the shop's own data is in.
    await expect(sales.importPosCsv("receipt_id,sold_at,product,quantity,unit_price\nSMP-1,2026-12-05T10:00:00+08:00,SMP-Glaze,1,6.00\n")).rejects.toThrow(/already has its own data/);
  }, 120_000);
});
