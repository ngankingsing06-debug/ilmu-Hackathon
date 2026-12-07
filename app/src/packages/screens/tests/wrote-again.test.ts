// A Supplier who writes again after their offer was agreed is never ignored (build review round 3, important 2):
// the order waiting for the Yes is read again, a new price or words Stockvia cannot read hold it for the Owner,
// Yes never orders past a message nobody read, and a message after the order is ordered reaches the Owner.
// At the shop store's seam, with a controlled reader.
import { describe, expect, it } from "vitest";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { memoryConnections } from "../../connections/memory.js";
import type { QuoteReader, QuoteReading } from "../../quote-reader/index.js";
import { openShopStore } from "../shop.js";

let clock = new Date("2026-12-04T01:02:00Z");
const reading = (r: Partial<QuoteReading>): QuoteReading => ({
  unitPrice: null, quantity: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null, arrivesOn: null, validUntil: null, evidence: {}, missing: [], ...r,
});
/** Per reply text, what the reader gives for butter; any other text cannot be read. */
function readerOf(answers: Record<string, Partial<QuoteReading>>): QuoteReader {
  return {
    async read(text) {
      const a = Object.entries(answers).find(([k]) => text.split("\n").at(-1) === k)?.[1];
      return a ? { ok: true, reading: reading(a) } : { ok: false, reason: "Stockvia could not find a price for this item" };
    },
    readScreenshot: async () => ({ ok: false, reason: "no screenshots here" }),
  };
}

async function proposedOrder() {
  clock = new Date("2026-12-04T01:02:00Z");
  const db = await openDb();
  const o = db.as(OWNER);
  const [b] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ('Supplier B', '60111000002', 2) returning id`);
  const supplier = Number(b!.id);
  const [row] = await o.query<{ id: number }>(`insert into ingredients (name, unit, default_supplier_id) values ('Butter 250 g', 'pcs', $1) returning id`, [supplier]);
  const butter = Number(row!.id);
  await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 8.7, '2026-11-20')`, [supplier, butter]);
  await o.query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, 9.5)`, [butter]);
  const ports = memoryConnections();
  const reader = readerOf({ "8.70 Wed": { unitPrice: 8.7, arrivesOn: "2026-12-09" }, "sorry boss, 9.20": { unitPrice: 9.2 } });
  const store = await openShopStore({ db, now: () => clock, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner" }, messaging: ports.messaging, replyReader: reader });
  let update = 100;
  const hook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });
  const code = new URL((await store.owner().suppliers.makeLink(supplier)).link).searchParams.get("start")!;
  await store.telegram.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text: `/start ${code}`, startCode: code, from: "Ah Seng", sentAt: null, files: [] }));
  const says = async (text: string) => {
    clock = new Date(clock.getTime() + 5 * 60_000);
    await store.telegram.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text, startCode: null, from: "Ah Seng", sentAt: null, files: [] }));
  };
  const loop = store.negotiation();
  await loop.start({ needBy: "2026-12-10", lines: [{ ingredientId: butter, quantity: 24 }] });
  await says("8.70 Wed");
  const ready = (await loop.board()).ready;
  expect(ready).toMatchObject([{ status: "proposed", total: 208.8 }]);
  return { db, store, loop, says, supplier, card: ready[0]!.id };
}

const ordersOf = (db: Db) => db.as(OWNER).query(`select id from purchase_orders`);

describe("a Supplier who writes again after the offer was agreed", () => {
  it("a new, higher price holds the order: Yes does not order at the old one", async () => {
    const { db, loop, says, card } = await proposedOrder();
    await says("sorry boss, 9.20");
    const board = await loop.board();
    expect(board.ready).toEqual([]);
    expect(board.held[0]).toMatchObject({ id: card, lines: [{ hold: { kind: "over_first_offer" } }] });
    await expect(loop.yes(card)).rejects.toThrow(/held/);
    expect(await ordersOf(db)).toEqual([]);
  });

  it("words Stockvia cannot read (out of stock) hold the whole order for the Owner, who may still order", async () => {
    const { db, loop, says, card } = await proposedOrder();
    await says("butter habis stok");
    const held = (await loop.board()).held[0]!;
    expect(held).toMatchObject({ id: card, hold: { kind: "new_message" }, canOrderAnyway: true });
    await expect(loop.yes(card)).rejects.toThrow(/held/);
    expect(await ordersOf(db)).toEqual([]);
    // The Owner read it (it was about something else) and orders at the agreed prices.
    await loop.yes(card, { anyway: true });
    expect(await ordersOf(db)).toHaveLength(1);
  });

  it("Yes never orders past a message nobody read yet", async () => {
    const { db, loop, supplier, card } = await proposedOrder();
    // Their message is kept but not read yet (the webhook's reading has not run).
    await db.as(OWNER).query(`insert into supplier_messages (supplier_id, direction, channel, status, body, at, sent_by) values ($1, 'in', 'whatsapp', 'received', 'boss, butter habis', now(), 'supplier')`, [supplier]);
    await expect(loop.yes(card)).rejects.toThrow(/wrote again/);
    expect(await ordersOf(db)).toEqual([]);
    expect((await loop.board()).held[0]).toMatchObject({ id: card, hold: { kind: "new_message" } });
  });

  it("a message after the order is ordered reaches the Owner's bell", async () => {
    const { store, loop, says, card } = await proposedOrder();
    await loop.yes(card);
    const before = await store.owner().workspace.bell();
    expect(before.filter((a) => a.kind === "supplier")).toEqual([]);
    await says("tak dapat hantar Rabu");
    const bell = await store.owner().workspace.bell();
    expect(bell.filter((a) => a.kind === "supplier")).toMatchObject([{ subject: "Supplier B", href: expect.stringMatching(/^\/owner\/suppliers\/\d+$/) }]);
  });
});
