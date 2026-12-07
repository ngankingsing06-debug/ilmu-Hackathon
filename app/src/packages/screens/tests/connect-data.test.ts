// Ticket real-shop/18 at the store seam: the Owner connects the shop's own data alone. A POS export with
// renamed columns is mapped after one question and the mapping is remembered (also for the POS computer's
// upload link); the preview's counts are what the import writes; Undo restores the state before; and the
// first real import switches from the sample data in one confirmed step, so the two never mix.
import { describe, expect, test } from "vitest";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { DEFAULT_SEED, generateSampleShop } from "../../sample-shop/index.js";
import { openShopStore } from "../shop.js";
import { renamedExport } from "./renamed-export.js";

const shop = generateSampleShop({ seed: DEFAULT_SEED });
const receipts = shop.files[shop.receiptParts[0]!]!;
const NOW = new Date("2026-12-06T21:00:00+08:00");
/** The run after a sales upload (ticket 13) logs one `planned` event each time it runs. */
const planned = async (db: Db) => (await db.as(OWNER).query(`select 1 from agent_events where kind = 'planned'`)).length;

const counts = async (db: Db) =>
  (await db.as(OWNER).query<{ receipts: number; lines: number; products: number; movements: number; imports: number }>(
    `select (select count(*)::int from sales_receipts) as receipts, (select count(*)::int from sales_lines) as lines,
            (select count(*)::int from products) as products, (select count(*)::int from stock_movements) as movements,
            (select count(*)::int from pos_imports where undone_at is null) as imports`,
  ))[0]!;

describe("the Owner connects the shop's own data", () => {
  test("renamed columns: one question, then remembered; the preview is what the import writes; Undo restores", async () => {
    const db = await openDb();
    let now = NOW;
    const store = await openShopStore({ db, now: () => now });
    const setup = store.setup();
    const file = renamedExport(receipts, { lines: 3000, own: true });

    const first = await setup.readPosFile(file);
    expect(first.guess.questions.map((q) => [q.field, q.guess, q.options.map((o) => o.value)])).toEqual([["receipt_id", "Ref", ["Ref"]]]);
    expect(first.guess.questions[0]!.options[0]!.samples).toHaveLength(3);
    expect(first.preview).toBeNull();

    const before = await counts(db);
    const { preview, format } = await setup.readPosFile(file, { receipt_id: "Ref" });
    expect(format).toMatchObject({ columns: { receipt_id: "Ref", sold_at: "Tarikh", product: "Nama Item", quantity: "Kuantiti", unit_price: "Harga Seunit", customer_type: "Jenis Pelanggan", refund_of: "Resit Asal" }, dates: "dmy" });
    expect(preview).toMatchObject({ sample: null, skipped: { rows: 0, kinds: [] } });
    expect(preview!.lines).toBeGreaterThan(2_500);
    expect(await counts(db)).toEqual(before);
    expect(await planned(db)).toBe(0);

    const done = await setup.importPosFile(file, { receipt_id: "Ref" }, { switchFromSample: false });
    // Every committed import runs the after-upload planning (not the previews before it).
    expect(await planned(db)).toBe(1);
    const { importId, undoUntil, switched, ...written } = done;
    expect(written).toEqual({ ...preview, sample: null });
    expect(undoUntil).toBe("2026-12-07T13:00:00.000Z");
    expect(switched).toBeNull();
    const after = await counts(db);
    expect([after.receipts, after.lines, after.products]).toEqual([preview!.receipts, preview!.lines, preview!.newProducts]);

    // Remembered: the next file with these columns asks nothing, and the POS computer's link reads it too.
    const next = renamedExport(receipts, { from: 3000, lines: 500, own: true });
    const again = await setup.readPosFile(next);
    expect([again.guess.questions, again.guess.remembered, again.format]).toEqual([[], true, format]);
    expect((await store.owner().today()).posFormat).toEqual(format);
    const { token } = await setup.makeLink("POS computer");
    expect(await store.upload.send(token, next)).toMatchObject({ ok: true, skipped: 0 });
    expect(await planned(db)).toBe(2);

    // Undo the wizard's import (the link's upload first: it added to the same days, not the same receipts).
    const [linkImport, wizardImport] = await setup.imports();
    await setup.undoImport(linkImport!.id);
    now = new Date("2026-12-07T20:59:00+08:00");
    expect(wizardImport!.id).toBe(importId);
    await setup.undoImport(importId!);
    expect(await counts(db)).toEqual(before);
    // An Undo plans nothing.
    expect(await planned(db)).toBe(2);
  }, 180_000);

  test("the first real import switches from the sample data in one confirmed step; the shop's settings stay", async () => {
    const db = await openDb();
    const store = await openShopStore({ db, now: () => NOW });
    const setup = store.setup();
    await store.owner().setLanguage("ms");
    // A little sample shop: its Suppliers and items, and a sample import the Owner saw on Today.
    await setup.suppliersSheet(shop.files["setup/suppliers.csv"]!);
    await setup.itemsSheet(shop.files["setup/items.csv"]!, "2026-12-05");
    await store.owner().importPos(renamedExport(receipts, { lines: 200 }), {
      columns: { receipt_id: "Ref", sold_at: "Tarikh", product: "Nama Item", quantity: "Kuantiti", unit_price: "Harga Seunit" }, dates: "dmy",
    });
    expect(await store.hasSampleData()).toBe(true);
    const own = renamedExport(receipts, { from: 1000, lines: 400, own: true });

    const { preview } = await setup.readPosFile(own);
    expect(preview!.sample).toMatchObject({ suppliers: 6, products: expect.any(Number), receipts: expect.any(Number) });
    expect(preview!.sample!.receipts).toBeGreaterThan(10);
    await expect(setup.importPosFile(own, {}, { switchFromSample: false })).rejects.toThrow(/still shows the starter data/);
    expect(await store.hasSampleData()).toBe(true);

    const done = await setup.importPosFile(own, {}, { switchFromSample: true });
    expect(done.switched).toEqual(preview!.sample);
    expect(done.lines).toBe(preview!.lines);
    expect(await store.hasSampleData()).toBe(false);
    expect(await db.as(OWNER).query(`select name from products where name like 'SMP-%' union all select name from suppliers where name like 'SMP-%'`)).toEqual([]);
    // The Owner's own settings stay; what Today remembered about the sample import is gone.
    const today = await store.owner().today();
    expect(today.posImport).toBeNull();
    expect((await db.as(OWNER).query<{ doc: { language: string } }>(`select doc from owner_memory where kind = 'settings'`))[0]!.doc.language).toBe("ms");
    const log = await db.as(OWNER).query<{ kind: string; reason: string | null }>(`select kind, reason from agent_events order by id`);
    expect(log.map((e) => e.reason)).toEqual(expect.arrayContaining([expect.stringMatching(/^Switched from the sample data/), expect.stringMatching(/^Imported the shop's own sales/)]));
  }, 180_000);

  test("the switch on its own: its preview is what it removes; afterwards there is nothing to switch", async () => {
    const db = await openDb();
    const store = await openShopStore({ db, now: () => NOW });
    const setup = store.setup();
    await setup.suppliersSheet(shop.files["setup/suppliers.csv"]!);
    const preview = await setup.sampleData();
    expect(preview).toMatchObject({ suppliers: 6 });
    expect(await setup.switchToOwnData()).toEqual(preview);
    expect(await setup.sampleData()).toBeNull();
    await expect(setup.switchToOwnData()).rejects.toThrow(/no starter data/);
  });
});
