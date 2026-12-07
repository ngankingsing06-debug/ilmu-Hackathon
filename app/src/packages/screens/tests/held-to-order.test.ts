// A held quote is never a dead end (build review round 2, important 1): whatever held it, the Owner checks or
// changes the price and the arrival day on the card (the reader's price is the form's starting value) and orders
// at those prices. At the shop store's seam, with a controlled reader that gives each hold's reading.
import { describe, expect, it } from "vitest";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { memoryConnections } from "../../connections/memory.js";
import type { QuoteReader, QuoteReading, ReadingHold } from "../../quote-reader/index.js";
import { openShopStore, type ShopStore } from "../shop.js";

/** Fri 4 Dec 2026, 9:02 in Malaysia; butter is needed by Thu 10 Dec. */
const NEED_BY = "2026-12-10";
let clock = new Date("2026-12-04T01:02:00Z");

type Answer = Partial<QuoteReading> | { fail: string };
const reading = (r: Partial<QuoteReading>): QuoteReading => ({
  unitPrice: null, quantity: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null, arrivesOn: null, validUntil: null, evidence: {}, missing: [], ...r,
});
/** Per reply text, what the reader gives for butter. */
function readerOf(answers: Record<string, Answer>): QuoteReader {
  return {
    async read(text) {
      const a = answers[text];
      if (!a) return { ok: false, reason: "The test reader does not know this reply" };
      return "fail" in a ? { ok: false, reason: a.fail } : { ok: true, reading: reading(a) };
    },
    readScreenshot: async () => ({ ok: false, reason: "no screenshots here" }),
  };
}
const hold = (kind: ReadingHold["kind"], reason: string, values?: Record<string, number>): ReadingHold => ({ kind, reason, words: "their words", ...(values ? { values } : {}) });

async function shopWith(answers: Record<string, Answer> | QuoteReader, setup: (db: Db, ids: { supplier: number; butter: number }) => Promise<void> = async () => undefined) {
  clock = new Date("2026-12-04T01:02:00Z");
  const db = await openDb();
  const o = db.as(OWNER);
  const [b] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ('Supplier B', '60111000002', 2) returning id`);
  const supplier = Number(b!.id);
  const [row] = await o.query<{ id: number }>(`insert into ingredients (name, unit, default_supplier_id) values ('Butter 250 g', 'pcs', $1) returning id`, [supplier]);
  const butter = Number(row!.id);
  await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 8.7, '2026-11-20')`, [supplier, butter]);
  await o.query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, 9.5)`, [butter]);
  await setup(db, { supplier, butter });
  const ports = memoryConnections();
  const store = await openShopStore({ db, now: () => clock, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner" }, messaging: ports.messaging, replyReader: "read" in answers ? (answers as QuoteReader) : readerOf(answers as Record<string, Answer>) });
  let update = 100;
  const hook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });
  const code = new URL((await store.owner().suppliers.makeLink(supplier)).link).searchParams.get("start")!;
  await store.telegram.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text: `/start ${code}`, startCode: code, from: "Ah Seng", sentAt: null, files: [] }));
  const says = async (text: string) => {
    clock = new Date(clock.getTime() + 5 * 60_000);
    await store.telegram.receive(hook({ updateId: ++update, chatId: "42", messageId: String(update), text, startCode: null, from: "Ah Seng", sentAt: null, files: [] }));
  };
  const loop = store.negotiation();
  await loop.start({ needBy: NEED_BY, lines: [{ ingredientId: butter, quantity: 24 }] });
  return { db, store, loop, says, butter };
}

const orders = (db: Db) =>
  db.as(OWNER).query<{ total: string; deliver_on: string; unit_price: string }>(
    `select o.total::text, o.deliver_on::text, l.unit_price::text from purchase_orders o join purchase_order_lines l on l.order_id = o.id order by o.id`,
  );

/**
 * What the Owner does on the held card: "Order at these prices" when it offers it; otherwise the form (each held
 * line starts from `suggested`, the day from the card), changed where `change` says, saved; then Yes, or
 * "Order at these prices" if a price rule still holds it.
 */
async function orderFromHold(loop: ReturnType<ShopStore["negotiation"]>, change: { price?: number; arrivesOn?: string } | "anyway") {
  const card = (await loop.board()).held[0]!;
  if (change === "anyway") {
    expect(card.canOrderAnyway).toBe(true);
    return loop.yes(card.id, { anyway: true });
  }
  const prices = card.lines.filter((l) => l.status !== "proposed").map((l) => ({ ingredientId: l.ingredientId, unitPrice: change.price ?? l.suggested }));
  await loop.enter(card.id, { prices, arrivesOn: change.arrivesOn ?? card.arrivesOn });
  const board = await loop.board();
  const ready = board.ready.find((c) => c.id === card.id);
  if (ready) return loop.yes(card.id);
  const held = board.held.find((c) => c.id === card.id);
  expect(held?.canOrderAnyway).toBe(true);
  return loop.yes(card.id, { anyway: true });
}

const CASES: { kind: string; replies: [string, Answer][]; setup?: (db: Db, ids: { supplier: number; butter: number }) => Promise<void>; suggested: number | null; owner: { price?: number; arrivesOn?: string } | "anyway"; ordered: { unitPrice: string; deliverOn: string } }[] = [
  { kind: "unread", replies: [["photo", { fail: "their reply has no text (a photo or a file): type the price from it" }]], suggested: null, owner: { price: 8.7, arrivesOn: "2026-12-09" }, ordered: { unitPrice: "8.70", deliverOn: "2026-12-09" } },
  { kind: "no_price", replies: [["send Wed", { arrivesOn: "2026-12-09" }]], suggested: null, owner: { price: 8.6 }, ordered: { unitPrice: "8.60", deliverOn: "2026-12-09" } },
  { kind: "no_arrival", replies: [["8.70", { unitPrice: 8.7 }]], suggested: 8.7, owner: { arrivesOn: "2026-12-08" }, ordered: { unitPrice: "8.70", deliverOn: "2026-12-08" } },
  { kind: "tiered", replies: [["tier", { unitPrice: 8.6, arrivesOn: "2026-12-09", holds: [hold("tiered", "Butter 250 g: RM 8.60 holds only for some quantities")] }]], suggested: 8.6, owner: {}, ordered: { unitPrice: "8.60", deliverOn: "2026-12-09" } },
  { kind: "pack", replies: [["pack", { unitPrice: 8.7, arrivesOn: "2026-12-09", holds: [hold("pack", "Butter 250 g: the pack in their words is 12; your list says 40 a pack")] }]], suggested: 8.7, owner: { price: 8.65 }, ordered: { unitPrice: "8.65", deliverOn: "2026-12-09" } },
  { kind: "disagree", replies: [["two readers", { unitPrice: null, arrivesOn: "2026-12-09", holds: [hold("disagree", "Butter 250 g: ILMU read RM 8.70, Stockvia's own reader RM 8.90", { model: 8.7, code: 8.9 })] }]], suggested: null, owner: { price: 8.7 }, ordered: { unitPrice: "8.70", deliverOn: "2026-12-09" } },
  { kind: "sst", replies: [["no sst", { unitPrice: 8.7, arrivesOn: "2026-12-09", holds: [hold("sst", "Butter 250 g: their reply does not say whether RM 8.70 includes SST")] }]], suggested: 8.7, owner: "anyway", ordered: { unitPrice: "8.70", deliverOn: "2026-12-09" } },
  { kind: "first_price", setup: async (db) => { await db.as(OWNER).query(`delete from supplier_prices`); }, replies: [["first", { unitPrice: 8.7, arrivesOn: "2026-12-09" }]], suggested: 8.7, owner: "anyway", ordered: { unitPrice: "8.70", deliverOn: "2026-12-09" } },
  { kind: "baseline", replies: [["cheap", { unitPrice: 5, arrivesOn: "2026-12-09" }]], suggested: 5, owner: "anyway", ordered: { unitPrice: "5.00", deliverOn: "2026-12-09" } },
  { kind: "over_limit", replies: [["dear", { unitPrice: 9.8, arrivesOn: "2026-12-09" }]], suggested: 9.8, owner: "anyway", ordered: { unitPrice: "9.80", deliverOn: "2026-12-09" } },
  { kind: "over_limit", replies: [["dear, no day", { unitPrice: 9.8 }]], suggested: 9.8, owner: { arrivesOn: "2026-12-09" }, ordered: { unitPrice: "9.80", deliverOn: "2026-12-09" } },
  { kind: "over_first_offer", replies: [["9.20 Thu", { unitPrice: 9.2, arrivesOn: "2026-12-10" }], ["9.30", { unitPrice: 9.3 }]], suggested: 9.3, owner: "anyway", ordered: { unitPrice: "9.30", deliverOn: "2026-12-10" } },
  { kind: "late", replies: [["Fri", { unitPrice: 8.7, arrivesOn: "2026-12-11" }]], suggested: 8.7, owner: { arrivesOn: "2026-12-10" }, ordered: { unitPrice: "8.70", deliverOn: "2026-12-10" } },
  { kind: "order_limit", setup: async (db) => { await db.as(OWNER).query(`update agent_settings set max_order_total = 100`); }, replies: [["ok", { unitPrice: 8.7, arrivesOn: "2026-12-09" }]], suggested: 8.7, owner: "anyway", ordered: { unitPrice: "8.70", deliverOn: "2026-12-09" } },
];

describe("every held quote can be ordered from the card", () => {
  it.each(CASES.map((c) => [`${c.kind}${c.owner === "anyway" ? " (order at these prices)" : " (check, change, then order)"}`, c] as const))("%s", async (_name, c) => {
    const { db, loop, says } = await shopWith(Object.fromEntries(c.replies), c.setup);
    for (const [text] of c.replies) await says(text);
    const card = (await loop.board()).held[0]!;
    const line = card.lines[0]!;
    const kind = card.hold?.kind === "order_limit" ? "order_limit" : line.hold?.kind;
    expect(kind).toBe(c.kind);
    // The price the reader read is kept: it is where the Owner's form starts.
    expect(line.suggested).toBe(c.suggested);
    const yes = await orderFromHold(loop, c.owner);
    expect(yes.message.status).toBe("sent");
    expect(await orders(db)).toEqual([{ total: (Number(c.ordered.unitPrice) * 24).toFixed(2), deliver_on: c.ordered.deliverOn, unit_price: c.ordered.unitPrice }]);
    expect((await loop.board()).done).toMatchObject([{ status: "ordered" }]);
  });

  it("the code reader's first reading from a Supplier: the Owner checks it on the form, then says Yes", async () => {
    const reader: QuoteReader = {
      async read() { return { ok: true, reading: { ...reading({ unitPrice: 8.7, arrivesOn: "2026-12-09" }), readBy: "code" } }; },
      readScreenshot: async () => ({ ok: false, reason: "no" }),
    };
    const { db, loop, says } = await shopWith(reader);
    await says("Butter RM8.70, hantar Rabu");
    const held = (await loop.board()).held[0]!;
    expect(held.lines[0]!.hold).toMatchObject({ kind: "first_price", values: { reader: "code" } });
    expect(held.canOrderAnyway).toBe(true);
    await orderFromHold(loop, {});
    expect(await orders(db)).toEqual([{ total: "208.80", deliver_on: "2026-12-09", unit_price: "8.70" }]);
  });
});

// Build review round 3, nit 5: the code reader's first *price* from a Supplier is held, even when their first
// message had no price in it ("ok boss, I check"), and the Owner typing a price does not count as their first
// offer for "less than their first offer".
describe("the code reader's first price from a Supplier", () => {
  const codeReader: QuoteReader = {
    async read(text) {
      if (text.includes("8.70")) return { ok: true, reading: { ...reading({ unitPrice: 8.7, arrivesOn: "2026-12-09" }), readBy: "code" } };
      return { ok: true, reading: { ...reading({}), readBy: "code" } };
    },
    readScreenshot: async () => ({ ok: false, reason: "no" }),
  };

  it("is held after a first message that had no price", async () => {
    const { loop, says } = await shopWith(codeReader);
    await says("ok boss, I check");
    await says("Butter RM8.70, hantar Rabu");
    const held = (await loop.board()).held[0]!;
    expect(held.lines[0]!.hold).toMatchObject({ kind: "first_price", values: { reader: "code" } });
  });

  it("a price the Owner types to correct a reading is not counted as saved against their first offer", async () => {
    const { loop, says } = await shopWith(codeReader);
    await says("Butter RM8.70, hantar Rabu");
    const card = (await loop.board()).held[0]!;
    // The reader misread it; the Owner types what the reply says.
    await loop.enter(card.id, { prices: [{ ingredientId: card.lines[0]!.ingredientId, unitPrice: 8.5 }], arrivesOn: "2026-12-09" });
    const after = [...(await loop.board()).ready, ...(await loop.board()).held].find((c) => c.id === card.id)!;
    expect(after.saved).toBe(0);
  });
});
