// Ticket real-shop/09 at the store seam: the POS computer uploads through its link with no session, the
// Owner sees each import with Undo for 24 hours and undoes it, a revoked link is refused, the setup sheets and
// a Supplier chat go in, and every step is in the agent's log. Survives a restart (durable store).
import { describe, expect, test } from "vitest";
import { openDb, OWNER } from "../../db/index.js";
import { DEFAULT_SEED, generateSampleShop } from "../../sample-shop/index.js";
import { openShopStore } from "../shop.js";

const shop = generateSampleShop({ seed: DEFAULT_SEED });
const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";
const CSV = `${HEAD}R1,2026-12-06T10:00:00+08:00,SMP-Glaze,0.5,6.00\nR2,2026-12-06T11:00:00+08:00,SMP-Glaze,-1,6.00\n`;

describe("setup and imports in the shop store", () => {
  test("upload through the link, see it on the Owner's list, undo it within 24 hours, then the link is switched off", async () => {
    const db = await openDb();
    let now = new Date("2026-12-06T21:00:00+08:00");
    const open = () => openShopStore({ db, now: () => now });
    const store = await open();
    const { id, token } = await store.setup().makeLink("POS computer");
    expect(await store.upload.check(token)).toBe(true);
    expect(await store.upload.send(token, CSV)).toEqual({ ok: true, lines: 2, newReceipts: 2, salesTo: "2026-12-06", refunds: 1, newProducts: 1, skipped: 0 });

    // After a restart, the Owner sees it with Undo.
    const again = await open();
    const [listed] = await again.setup().imports();
    expect(listed).toMatchObject({ source: "upload_link", lines: 2, refunds: 1, newProducts: 1, canUndo: true });
    now = new Date("2026-12-07T20:59:00+08:00");
    expect(await again.setup().undoImport(listed!.id)).toEqual({ receipts: 2, lines: 2, products: 1 });
    expect((await again.setup().imports())[0]).toMatchObject({ canUndo: false, undoneAt: expect.any(String) });
    expect(await db.as(OWNER).query(`select 1 from sales_receipts`)).toEqual([]);

    await again.setup().revokeLink(id);
    expect(await again.upload.send(token, CSV)).toEqual({ ok: false, reason: expect.stringMatching(/does not work/) });
    const events = await again.owner().shift();
    expect(events).toBeDefined();
    const log = await db.as(OWNER).query<{ kind: string; actor: string; reason: string | null }>(`select kind, actor, reason from agent_events order by id`);
    // The upload is followed by the after-upload planning run (ticket 13, called since ticket 18).
    expect(log.map((e) => [e.kind, e.actor])).toEqual([["owner_tap", "owner"], ["imported", "agent"], ["planned", "agent"], ["owner_tap", "owner"], ["owner_tap", "owner"], ["seen", "owner"]]);
  });

  test("an import is undoable for 24 hours only", async () => {
    const db = await openDb();
    let now = new Date("2026-12-06T21:00:00+08:00");
    const store = await openShopStore({ db, now: () => now });
    const { token } = await store.setup().makeLink("POS");
    await store.upload.send(token, CSV);
    now = new Date("2026-12-07T21:00:01+08:00");
    const [listed] = await store.setup().imports();
    expect(listed!.canUndo).toBe(false);
    await expect(store.setup().undoImport(listed!.id)).rejects.toThrow(/24 hours/);
  });

  test("the setup sheets and a Supplier chat go in; the chat's prices become baselines and the file is not kept", async () => {
    const db = await openDb();
    const store = await openShopStore({ db, now: () => new Date("2026-12-06T21:00:00+08:00") });
    const setup = store.setup();
    expect(await setup.suppliersSheet(shop.files["setup/suppliers.csv"]!)).toEqual({ added: 6, updated: 0 });
    const items = await setup.itemsSheet(shop.files["setup/items.csv"]!, "2026-12-05");
    expect(items.linked).toBeGreaterThanOrEqual(20);
    expect((await setup.openingStock(shop.files["setup/opening-stock.csv"]!, "2026-12-05")).items).toBe(items.linked);
    const dairy = (await setup.chatSuppliers()).find((s) => s.name === "SMP-Sejuk Dairy Supplies")!;
    expect(dairy).toMatchObject({ items: 3, lastImport: null });
    const file = "chats/WhatsApp Chat with SMP-Sejuk Dairy Supplies.txt";
    const input = { supplierId: dairy.id, fileName: "WhatsApp Chat with SMP-Sejuk Dairy Supplies.txt", bytes: new TextEncoder().encode(shop.files[file]!) };
    const preview = await setup.previewChat(input);
    expect([preview.messages, preview.prices, preview.matched, preview.held]).toEqual([7, 5, 5, 0]);
    expect(await db.as(OWNER).query(`select 1 from price_history`)).toEqual([]);
    const done = await setup.importChat(input);
    expect([done.prices, done.baselines, done.fileDeletedAt]).toEqual([5, 3, "2026-12-06T13:00:00.000Z"]);
    const [event] = await db.as(OWNER).query<{ kind: string; reason: string }>(`select kind, reason from agent_events where kind = 'imported'`);
    expect(event).toEqual({ kind: "imported", reason: "Chat export from SMP-Sejuk Dairy Supplies read; the file was deleted" });
    expect((await setup.chatSuppliers()).find((s) => s.id === dairy.id)!.lastImport).toBe("2026-12-06T13:00:00.000Z");
  });

  test("the setup check reads a POS export and writes nothing", async () => {
    const db = await openDb();
    const store = await openShopStore({ db, now: () => new Date("2026-12-06T21:00:00+08:00") });
    const check = await store.setup().check(CSV);
    expect(check).toMatchObject({ receiptLines: false, decimals: true, refunds: true, productsInPos: 1, managed: 0 });
    expect(await db.as(OWNER).query(`select 1 from products`)).toEqual([]);
  });
});
