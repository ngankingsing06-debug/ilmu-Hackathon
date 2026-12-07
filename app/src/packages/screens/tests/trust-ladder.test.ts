// The trust ladder in the real shop (ticket real-shop/19, ADR-0014, design 44–47 and 53), at the shop store's seam:
// the in-memory messaging port, scripted Suppliers on Telegram, a controlled quote reader.
import { describe, expect, it } from "vitest";
import { agentEventsFor } from "../../agent-events/index.js";
import { memoryConnections } from "../../connections/memory.js";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { parseQuoteReading, type QuoteReader } from "../../quote-reader/index.js";
import { receivingFor } from "../../receiving/index.js";
import { trustLadderFor } from "../../trust-ladder/index.js";
import { openShopStore } from "../shop.js";

/** Fri 4 Dec 2026, 9:02 in Malaysia; goods needed Thu 10 Dec. */
const START = Date.parse("2026-12-04T01:02:00Z");
let clock = new Date(START);
const at = (hours: number) => { clock = new Date(START + hours * 3_600_000); };
const NEED_BY = "2026-12-10";
const f = (value: unknown, evidence: string) => ({ value, evidence });

/** Their price at their last price: accepted at once (no counter-offer). */
const OK = "Butter 8.70, dark choc 17.30. Can send Thu.";
const CHEAPER = "Butter 8.50, dark choc 17.00. Can send Thu.";
const COUNTER = "Butter RM9.20, choc RM17.60. Can send Thu.";
const AGREE = "Butter 8.90 last. Choc 17.30 ok.";
const HIGH = "Butter 12.00, dark choc 17.30. Can send Thu.";
const ANSWERS: Record<string, Record<string, object>> = {
  [OK]: { "Butter 250 g": { unitPrice: f(8.7, "Butter 8.70"), arrivesOn: f(NEED_BY, "Can send Thu") }, "Dark chocolate 500 g": { unitPrice: f(17.3, "dark choc 17.30"), arrivesOn: f(NEED_BY, "Can send Thu") } },
  [CHEAPER]: { "Butter 250 g": { unitPrice: f(8.5, "Butter 8.50"), arrivesOn: f(NEED_BY, "Can send Thu") }, "Dark chocolate 500 g": { unitPrice: f(17, "dark choc 17.00"), arrivesOn: f(NEED_BY, "Can send Thu") } },
  [COUNTER]: { "Butter 250 g": { unitPrice: f(9.2, "Butter RM9.20"), arrivesOn: f(NEED_BY, "Can send Thu") }, "Dark chocolate 500 g": { unitPrice: f(17.6, "choc RM17.60"), arrivesOn: f(NEED_BY, "Can send Thu") } },
  [AGREE]: { "Butter 250 g": { unitPrice: f(8.9, "Butter 8.90") }, "Dark chocolate 500 g": { unitPrice: f(17.3, "Choc 17.30") } },
  [HIGH]: { "Butter 250 g": { unitPrice: f(12, "Butter 12.00"), arrivesOn: f(NEED_BY, "Can send Thu") }, "Dark chocolate 500 g": { unitPrice: f(17.3, "dark choc 17.30"), arrivesOn: f(NEED_BY, "Can send Thu") } },
};
const READER: QuoteReader = {
  async read(text, context) {
    const answer = ANSWERS[text]?.[context.item];
    if (!answer) return { ok: false, reason: "The test reader does not know this reply" };
    const reading = parseQuoteReading(JSON.stringify(answer), { text, today: context.today });
    return reading ? { ok: true, reading } : { ok: false, reason: "not JSON" };
  },
  readScreenshot: async () => ({ ok: false, reason: "no screenshots here" }),
};

async function shopWith(options: { twoSuppliers?: boolean; maxOrderTotal?: number | null } = {}) {
  at(0);
  const db = await openDb();
  const o = db.as(OWNER);
  const supplier = async (name: string, phone: string) => Number((await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ($1, $2, 2) returning id`, [name, phone]))[0]!.id);
  const b = await supplier("Supplier B", "60111000002");
  const a = options.twoSuppliers ? await supplier("Supplier A", "60111000001") : null;
  const item = async (name: string, last: number, limit: number) => {
    const [row] = await o.query<{ id: number }>(`insert into ingredients (name, unit, default_supplier_id) values ($1, 'pcs', $2) returning id`, [name, b]);
    for (const s of [b, a].filter((x): x is number => x !== null)) {
      await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, $3, '2026-11-20')`, [s, row!.id, last]);
    }
    await o.query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, $2)`, [row!.id, limit]);
    return Number(row!.id);
  };
  const butter = await item("Butter 250 g", 8.7, 9.5);
  const choc = await item("Dark chocolate 500 g", 17.3, 18);
  if (options.maxOrderTotal !== null) await o.query(`update agent_settings set max_order_total = $1 where id = 1`, [options.maxOrderTotal ?? 600]);
  const ports = memoryConnections();
  const store = await openShopStore({ db, now: () => clock, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner" }, messaging: ports.messaging, replyReader: READER });
  let update = 100;
  const hook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });
  const chats = new Map<number, string>();
  const bind = async (supplierId: number, chatId: string) => {
    const code = new URL((await store.owner().suppliers.makeLink(supplierId)).link).searchParams.get("start")!;
    await store.telegram.receive(hook({ updateId: ++update, chatId, messageId: String(update), text: `/start ${code}`, startCode: code, from: "Ah Seng", sentAt: null, files: [] }));
    chats.set(supplierId, chatId);
  };
  await bind(b, "42");
  if (a !== null) await bind(a, "43");
  const says = async (supplierId: number, text: string, minutes = 5) => {
    clock = new Date(clock.getTime() + minutes * 60_000);
    return store.telegram.receive(hook({ updateId: ++update, chatId: chats.get(supplierId)!, messageId: String(update), text, startCode: null, from: "Ah Seng", sentAt: null, files: [] }));
  };
  const sent = () => ports.calls.filter((c) => c.method === "send").map((c) => c.args[1] as string);
  const loop = store.negotiation();
  const ask = () => loop.start({ needBy: NEED_BY, lines: [{ ingredientId: butter, quantity: 24 }, { ingredientId: choc, quantity: 8 }] });
  const ladder = () => trustLadderFor(o, { now: () => clock.toISOString() });
  /** The Owner's track record with a Supplier, as earlier weeks left it. */
  const earned = async (supplierId: number, readings: number, allow = true) => {
    for (let i = 0; i < readings; i++) await ladder().confirmed(supplierId, { reason: "an earlier week", by: "person" });
    if (allow) await loop.allowSupplier(supplierId);
  };
  const standing = async (supplierId: number) => (await loop.trust()).suppliers.find((s) => s.supplierId === supplierId)!;
  return { db, store, loop, ports, a, b, butter, choc, says, sent, ask, earned, standing };
}

const orders = (db: Db) => db.as(OWNER).query<{ supplier_id: number; status: string; total: string; placed_by: string }>(`select supplier_id, status, total::text, placed_by from purchase_orders order by id`);
const kinds = async (db: Db) => (await agentEventsFor(db.as(OWNER)).list({ from: "2026-12-01T00:00:00Z", to: "2026-12-31T00:00:00Z" })).map((e) => e.kind);

describe("what counts on the ladder", () => {
  it("a Yes to a reading unchanged counts; asking a better price or saying No changes nothing", async () => {
    const { loop, b, says, ask, standing } = await shopWith();
    await ask();
    await says(b, COUNTER);
    // The agent asked a better price: nothing counted.
    expect((await standing(b)).inARow).toBe(0);
    await says(b, AGREE, 25);
    await loop.yes((await loop.board()).ready[0]!.id);
    expect((await standing(b)).inARow).toBe(1);

    at(30);
    await ask();
    await says(b, OK);
    await loop.no((await loop.board()).ready[0]!.id);
    expect((await standing(b)).inARow).toBe(1);
  });

  it("a held reading confirmed unchanged counts; a different price is 'read wrong' and resets to 0", async () => {
    const { loop, b, butter, choc, says, ask, standing, earned } = await shopWith();
    await earned(b, 3, false);
    await ask();
    await says(b, HIGH);
    const held = (await loop.board()).held[0]!;
    expect(held.hold).toMatchObject({ kind: "items" });
    // The Owner checks the held reading and types the same prices: one more right.
    await loop.enter(held.id, { prices: [{ ingredientId: butter, unitPrice: 12 }, { ingredientId: choc, unitPrice: 17.3 }], arrivesOn: NEED_BY });
    expect((await standing(b)).inARow).toBe(4);
    // Saying Yes to the same reading afterwards counts nothing more: one reply is one reading.
    await loop.yes((await loop.board()).held[0]!.id, { anyway: true });
    expect((await standing(b)).inARow).toBe(4);

    at(30);
    await ask();
    await says(b, HIGH);
    await loop.enter((await loop.board()).held[0]!.id, { prices: [{ ingredientId: butter, unitPrice: 9.2 }], arrivesOn: NEED_BY });
    expect(await standing(b)).toMatchObject({ inARow: 0, lastReset: { reason: "Butter 250 g read wrong: RM 9.20, Stockvia read RM 12.00" } });
  });
});

describe("an allowed Supplier's offer is ordered without the Yes", () => {
  it("within the cap, once the round closes: ordered, sent, logged and in the shift report", async () => {
    const { db, store, loop, b, says, sent, ask, earned, standing } = await shopWith();
    await earned(b, 5);
    expect(await standing(b)).toMatchObject({ allowed: true, nextYesCheckIn: 5 });
    await ask();
    await says(b, OK);
    expect(await orders(db)).toEqual([{ supplier_id: b, status: "sent", total: "347.20", placed_by: "agent" }]);
    expect(sent().at(-1)).toContain("- Butter 250 g: 24 pcs × RM 8.70");
    expect((await loop.board()).done[0]).toMatchObject({ status: "ordered", order: { placedBy: "agent", message: "sent" } });
    expect(await kinds(db)).toContain("auto_ordered");
    expect(await standing(b)).toMatchObject({ nextYesCheckIn: 4 });
    expect((await loop.trust()).week).toMatchObject({ spent: 347.2, cap: 1500, orders: 1 });
    const shift = await store.owner().shift();
    expect(shift.orderedAlone).toMatchObject({ count: 1, total: 347.2, items: [{ supplier: "Supplier B", amount: 347.2, reason: "The only reply of the round, within your limits" }] });
    expect(shift.week.yesTapsSaved).toBe(1);
  });

  it("above the limit for one order it waits for the Yes", async () => {
    const { db, loop, b, says, ask, earned } = await shopWith({ maxOrderTotal: 300 });
    await earned(b, 5);
    await ask();
    await says(b, OK);
    expect(await orders(db)).toEqual([]);
    expect((await loop.board()).held[0]).toMatchObject({ hold: { kind: "order_limit" }, canOrderAnyway: true });
  });

  it("over the week's total for all Suppliers it is held with 'Yes, order anyway'", async () => {
    const { db, loop, b, says, ask, earned } = await shopWith();
    await earned(b, 5);
    await loop.setWeeklyCap(300);
    await ask();
    await says(b, OK);
    expect(await orders(db)).toEqual([]);
    const held = (await loop.board()).held[0]!;
    expect(held).toMatchObject({ hold: { kind: "weekly_limit", reason: "Stockvia's orders this week would come to RM 347.20, over your weekly total of RM 300.00" }, canOrderAnyway: true });
    await loop.yes(held.id, { anyway: true });
    expect(await orders(db)).toMatchObject([{ status: "sent", placed_by: "owner" }]);
  });

  it("one held line holds the whole order", async () => {
    const { db, loop, b, says, ask, earned } = await shopWith();
    await earned(b, 5);
    await ask();
    await says(b, HIGH);
    expect(await orders(db)).toEqual([]);
    expect((await loop.board()).held).toHaveLength(1);
  });

  it("the stop switch stops it: an order agreed while off waits for the Owner's Yes, also once it is on again", async () => {
    const { db, loop, b, says, ask, earned } = await shopWith();
    await earned(b, 5);
    await ask();
    await loop.setAutomaticSending(false);
    await says(b, OK);
    expect(await orders(db)).toEqual([]);
    expect((await loop.board()).ready).toHaveLength(1);
    // On again (user decision, review r2 item 8): what was agreed while Stockvia was stopped is never placed by
    // itself, not by the switch and not by the next hourly run. It is held for the Owner's Yes, with the reason.
    await loop.setAutomaticSending(true);
    expect(await orders(db)).toEqual([]);
    at(1);
    await loop.chase();
    expect(await orders(db)).toEqual([]);
    const held = (await loop.board()).held[0]!;
    expect(held).toMatchObject({ hold: { kind: "agreed_while_stopped", reason: "Agreed while Stockvia was stopped: it waits for your Yes" }, canOrderAnyway: true });
    await loop.yes(held.id, { anyway: true });
    expect(await orders(db)).toMatchObject([{ status: "sent", placed_by: "owner" }]);
  });

  it("an order agreed after the switch is on again is placed by itself, as before", async () => {
    const { db, loop, b, says, ask, earned } = await shopWith();
    await earned(b, 5);
    await loop.setAutomaticSending(false);
    await loop.setAutomaticSending(true);
    await ask();
    await says(b, OK);
    expect(await orders(db)).toMatchObject([{ supplier_id: b, status: "sent", placed_by: "agent" }]);
  });

  it("every 5th order asks the Yes; the Owner's Yes starts the count again", async () => {
    const { db, loop, b, says, ask, earned, standing } = await shopWith();
    await earned(b, 5);
    for (let round = 0; round < 4; round++) {
      at(round * 24);
      await ask();
      await says(b, OK);
    }
    expect((await orders(db)).map((x) => x.placed_by)).toEqual(["agent", "agent", "agent", "agent"]);
    expect((await standing(b)).nextYesCheckIn).toBe(1);
    at(4 * 24);
    await ask();
    await says(b, OK);
    const held = (await loop.board()).held[0]!;
    expect(held.hold).toMatchObject({ kind: "yes_check" });
    await loop.yes(held.id, { anyway: true });
    expect(await standing(b)).toMatchObject({ nextYesCheckIn: 5 });
  });

  it("only the round's best offer, only after the round closes (all replied, or 12 shop hours)", async () => {
    const { db, loop, a, b, says, ask, earned } = await shopWith({ twoSuppliers: true });
    await earned(b, 5);
    await ask();
    await says(b, OK);
    // A has not replied yet: the round is open.
    expect(await orders(db)).toEqual([]);
    // 12 hours later it is 21:07, after shop hours: still nothing.
    at(12.1);
    await loop.chase();
    expect(await orders(db)).toEqual([]);
    // Sat 9:30 the hourly run places B's order: the round closed with B's the only offer.
    at(24.5);
    await loop.chase();
    expect(await orders(db)).toMatchObject([{ supplier_id: b, placed_by: "agent" }]);

  });

  it("a cheaper offer from another Supplier in the round: the allowed one is not the best and waits for the Owner", async () => {
    const { db, loop, a, b, says, ask, earned } = await shopWith({ twoSuppliers: true });
    await earned(b, 5);
    await ask();
    await says(a!, CHEAPER);
    await says(b, OK);
    // B is asked to match A's price (a counter-offer); nothing is ordered without comparing.
    expect(await orders(db)).toEqual([]);
    const board = await loop.board();
    expect(board.ready.map((r) => r.supplier)).toEqual(["Supplier A"]);
    expect(board.waiting.map((r) => [r.supplier, r.status])).toEqual([["Supplier B", "countered"]]);
    // B comes down to A's price: equal is not beaten, but the round's other offer is still A's (A not allowed): B goes.
    await says(b, CHEAPER);
    expect(await orders(db)).toMatchObject([{ supplier_id: b, placed_by: "agent", total: "340.00" }]);
  });

  it("Stop keeps the count; 'Read wrong' on an auto order puts the Supplier back to 0 with a message ready", async () => {
    const { db, loop, b, says, ask, earned, standing } = await shopWith();
    await earned(b, 6);
    await ask();
    await says(b, OK);
    const done = (await loop.board()).done[0]!;
    expect(done.order!.placedBy).toBe("agent");
    const wrong = await loop.readWrong(done.id);
    expect(wrong.text).toContain("we noted a price of yours wrongly");
    expect(await standing(b)).toMatchObject({ inARow: 0, allowed: false });
    const cancel = await loop.cancelOrder(done.id);
    expect(cancel.text).toContain("please cancel it");
    expect(await orders(db)).toMatchObject([{ status: "cancelled" }]);

    await earned(b, 5);
    await loop.stopSupplier(b);
    expect(await standing(b)).toMatchObject({ inARow: 5, allowed: false, canAllow: true });
  });
});

/** A delivery received in full against the order, the note's price per unit as receiving read it (none: not read). */
async function receivedWith(db: Db, supplierId: number, orderId: number, items: number[], note: Record<number, number>) {
  const quantities = await db.as(OWNER).query<{ ingredient_id: number; quantity: string }>(`select ingredient_id, quantity from purchase_order_lines where order_id = $1`, [orderId]);
  const receiving = receivingFor(db.as(OWNER), { read: async () => ({ ok: false, reason: "no photo" }) } as never);
  const delivery = await receiving.start({ supplierId, receivedAt: clock.toISOString(), purchaseOrderId: orderId });
  for (const id of items) {
    const line = await receiving.addLine(delivery, { ingredientId: id, deliveredQuantity: Number(quantities.find((q) => Number(q.ingredient_id) === id)!.quantity) });
    if (note[id] !== undefined) await db.as(OWNER).query(`update delivery_lines set unit_price = $2 where id = $1`, [line, note[id]]);
    await receiving.setExpiry(line, "2027-01-10");
    await receiving.confirmLine(line, { rejectedQuantity: 0 });
  }
  await receiving.close(delivery);
}

describe("the delivery check of an order placed without the Yes (screen 53)", () => {
  async function autoOrdered() {
    const s = await shopWith();
    await s.earned(s.b, 5);
    await s.ask();
    await s.says(s.b, OK);
    const orderId = (await s.loop.board()).done[0]!.order!.id;
    /** Booked in by Staff at receiving, with the delivery note's prices read from its photo (`note`), then closed. */
    const bookedIn = (note: Record<number, number> = {}) => receivedWith(s.db, s.b, orderId, [s.butter, s.choc], note);
    return { ...s, orderId, bookedIn };
  }

  it("D = W ≠ R pre-selects 'Stockvia read it wrong': back to 0, the shop pays what they wrote", async () => {
    const { db, loop, b, butter, choc, orderId, standing, bookedIn } = await autoOrdered();
    await bookedIn({ [butter]: 8.9, [choc]: 17.3 });
    const check = await loop.deliveryCheck(orderId);
    expect(check).toMatchObject({ supplier: "Supplier B", placedBy: "agent", checked: false, refusal: null });
    expect(check.words.map((w) => w.text)).toEqual([OK]);
    // D is the delivery note's price recorded at booking-in, not what was ordered (review r1, I-3).
    expect(check.lines.find((l) => l.ingredientId === butter)).toMatchObject({ delivered: 8.9, ordered: 8.7 });
    const after = await loop.checkDelivery(orderId, { lines: [{ ingredientId: butter, delivered: 8.9, written: 8.9 }] });
    expect(after.lines.find((l) => l.ingredientId === butter)).toMatchObject({ verdict: "read_wrong", delivered: 8.9, written: 8.9, ordered: 8.7 });
    expect(after.message?.text).toContain("we noted a price of yours wrongly");
    expect(await standing(b)).toMatchObject({ inARow: 0, allowed: false, lastCheck: { verdict: "read_wrong" } });
    expect((await orders(db))[0]!.total).toBe("352.00");
    await expect(loop.checkDelivery(orderId, { lines: [] })).rejects.toThrow("checked already");
    // Opened again (the page after Confirm): the message is still there to send (review r1, I-1).
    expect((await loop.deliveryCheck(orderId)).message?.text).toContain("we noted a price of yours wrongly");
  });

  it("R = W ≠ D pre-selects 'they changed it or sent less': the count is kept", async () => {
    const { loop, b, butter, choc, orderId, standing, bookedIn } = await autoOrdered();
    await bookedIn({ [butter]: 8.9, [choc]: 17.3 });
    const after = await loop.checkDelivery(orderId, { lines: [{ ingredientId: butter, delivered: 8.9, written: 8.7 }] });
    expect(after.lines.find((l) => l.ingredientId === butter)!.verdict).toBe("changed");
    expect(after.message?.text).toMatch(/please invoice Butter 250 g at RM ?8\.70/);
    expect(await standing(b)).toMatchObject({ inARow: 5, allowed: true, lastCheck: { verdict: "changed" } });
    expect((await loop.deliveryCheck(orderId)).message?.text).toMatch(/please invoice Butter 250 g at RM ?8\.70/);
  });

  it("D = R counts one more", async () => {
    const { loop, b, butter, choc, orderId, standing, bookedIn } = await autoOrdered();
    await bookedIn({ [butter]: 8.7, [choc]: 17.3 });
    const after = await loop.checkDelivery(orderId, { lines: [] });
    expect(after.lines.map((l) => l.verdict)).toEqual(["matched", "matched"]);
    expect(await standing(b)).toMatchObject({ inARow: 6, lastCheck: { verdict: "matched" } });
  });

  it("without the note's price the Owner types it: R is never taken for D (review r1, I-3)", async () => {
    const { loop, orderId, bookedIn } = await autoOrdered();
    await bookedIn();
    const check = await loop.deliveryCheck(orderId);
    expect(check.lines.map((l) => [l.delivered, l.verdict])).toEqual([[null, null], [null, null]]);
    await expect(loop.checkDelivery(orderId, { lines: [] })).rejects.toThrow(/delivery note's price/);
  });

  it("nothing to check before booking in, or on a cancelled order (review r1, I-2)", async () => {
    const { loop, b, orderId, standing } = await autoOrdered();
    expect((await loop.deliveryCheck(orderId)).refusal).toBe("Book this delivery in first, then check it");
    await expect(loop.checkDelivery(orderId, { lines: [] })).rejects.toThrow("Book this delivery in first");
    await loop.cancelOrder((await loop.board()).done[0]!.id);
    expect((await loop.deliveryCheck(orderId)).refusal).toBe("This order is cancelled: there is nothing to check");
    await expect(loop.checkDelivery(orderId, { lines: [] })).rejects.toThrow("cancelled");
    expect((await standing(b)).inARow).toBe(5);
  });

  it("an order the Owner said Yes to: a matching delivery adds nothing more, the Yes counted it (review r1, I-2)", async () => {
    const s = await shopWith();
    await s.ask();
    await s.says(s.b, OK);
    await s.loop.yes((await s.loop.board()).ready[0]!.id);
    expect((await s.standing(s.b)).inARow).toBe(1);
    const orderId = (await s.loop.board()).done[0]!.order!.id;
    await receivedWith(s.db, s.b, orderId, [s.butter, s.choc], { [s.butter]: 8.7, [s.choc]: 17.3 });
    const after = await s.loop.checkDelivery(orderId, { lines: [] });
    expect(after.lines.map((l) => l.verdict)).toEqual(["matched", "matched"]);
    expect(await s.standing(s.b)).toMatchObject({ inARow: 1, lastCheck: { verdict: "matched" } });
  });
});

describe("review r1 fixes around the auto order", () => {
  it("an auto order cancelled does not count toward the 5th-order Yes (N-9)", async () => {
    const { loop, b, says, ask, earned, standing } = await shopWith();
    await earned(b, 5);
    await ask();
    await says(b, OK);
    expect((await standing(b)).nextYesCheckIn).toBe(4);
    await loop.cancelOrder((await loop.board()).done[0]!.id);
    expect((await standing(b)).nextYesCheckIn).toBe(5);
  });

  it("an order whose waiting message is cancelled is no order: its part of the round is not left 'ordered' (N-9)", async () => {
    const { db, loop, b, says, ask } = await shopWith();
    await ask();
    await says(b, OK);
    await loop.setAutomaticSending(false);
    await loop.yes((await loop.board()).ready[0]!.id);
    const [waiting] = await loop.waiting();
    await loop.setAutomaticSending(true);
    await loop.cancelWaiting(waiting!.id);
    expect(await orders(db)).toMatchObject([{ status: "cancelled" }]);
    const rows = await db.as(OWNER).query<{ status: string }>(`select status from round_suppliers`);
    expect(rows.map((r) => r.status)).toEqual(["declined"]);
  });

  it("a Supplier bound on Telegram while the bot is not connected cannot be allowed (N-4)", async () => {
    const { db, b, earned } = await shopWith();
    await earned(b, 5, false);
    const offline = trustLadderFor(db.as(OWNER), { now: () => clock.toISOString(), telegram: false });
    expect(await offline.standing(b)).toMatchObject({ channel: "manual", canAllow: false });
    await expect(offline.allow(b)).rejects.toThrow("messages you send yourself");
  });
});

describe("review r2 fixes", () => {
  async function autoOrdered() {
    const s = await shopWith();
    await s.earned(s.b, 5);
    await s.ask();
    await s.says(s.b, OK);
    const orderId = (await s.loop.board()).done[0]!.order!.id;
    return { ...s, orderId };
  }

  it("W: when the reader finds nothing it is the reading the order was placed on; the Owner may type it (item 4)", async () => {
    const { loop, b, butter, choc, orderId, db, standing } = await autoOrdered();
    await receivedWith(db, b, orderId, [butter, choc], { [butter]: 8.9, [choc]: 17.3 });
    const check = await loop.deliveryCheck(orderId);
    // The test reader knows no delivery-check wording, so W falls back to the round's reading (R here): changed.
    expect(check.lines.find((l) => l.ingredientId === butter)).toMatchObject({ written: 8.7, delivered: 8.9, verdict: "changed" });
    // The Owner reads their words and types what they wrote: D = W ≠ R, read wrong.
    const after = await loop.checkDelivery(orderId, { lines: [{ ingredientId: butter, delivered: "8.90", written: "8.90", verdict: "read_wrong" }] });
    expect(after.lines.find((l) => l.ingredientId === butter)).toMatchObject({ written: 8.9, verdict: "read_wrong" });
    expect((await standing(b)).inARow).toBe(0);
  });

  it("'read wrong' is refused when the note matches the order, or without a price they wrote that the note matches (item 11)", async () => {
    const { loop, b, butter, choc, orderId, db, standing } = await autoOrdered();
    await receivedWith(db, b, orderId, [butter, choc], { [butter]: 8.7, [choc]: 17.3 });
    await expect(loop.checkDelivery(orderId, { lines: [{ ingredientId: butter, delivered: 8.7, verdict: "read_wrong" }] })).rejects.toThrow(/matches the order/);
    await expect(loop.checkDelivery(orderId, { lines: [{ ingredientId: butter, delivered: 9.1, written: 8.7, verdict: "read_wrong" }] })).rejects.toThrow(/what they wrote/);
    expect((await standing(b)).inARow).toBe(5);
  });

  it("two confirms at once: the second says it is checked already, never a database error (item 10)", async () => {
    const { loop, b, butter, choc, orderId, db } = await autoOrdered();
    await receivedWith(db, b, orderId, [butter, choc], { [butter]: 8.7, [choc]: 17.3 });
    const results = await Promise.allSettled([loop.checkDelivery(orderId, { lines: [] }), loop.checkDelivery(orderId, { lines: [] })]);
    const refused = results.filter((r): r is PromiseRejectedResult => r.status === "rejected");
    expect(refused.map((r) => (r.reason as Error).message)).toEqual(["This delivery is checked already"]);
  });

  it("the last check is dated by the delivery, not the day it was checked (item 12)", async () => {
    const { loop, b, butter, choc, orderId, db, standing } = await autoOrdered();
    await receivedWith(db, b, orderId, [butter, choc], { [butter]: 8.7, [choc]: 17.3 });
    const received = clock.toISOString();
    at(72);
    await loop.checkDelivery(orderId, { lines: [] });
    expect((await standing(b)).lastCheck).toEqual({ at: received, verdict: "matched" });
  });

  it("a line with no ordered price is left out of the check, never a database error (item 15a)", async () => {
    const { loop, b, butter, choc, orderId, db } = await autoOrdered();
    await receivedWith(db, b, orderId, [butter, choc], { [butter]: 8.7, [choc]: 17.3 });
    await db.as(OWNER).query(`update purchase_order_lines set unit_price = null where order_id = $1 and ingredient_id = $2`, [orderId, choc]);
    expect((await loop.deliveryCheck(orderId)).lines.map((l) => l.ingredientId)).toEqual([butter]);
    expect((await loop.checkDelivery(orderId, { lines: [] })).lines.map((l) => l.verdict)).toEqual(["matched"]);
  });

  it("one candidate that fails does not stop the others: the run goes on and logs it (item 7)", async () => {
    const { db, loop, a, b, says, ask, earned } = await shopWith({ twoSuppliers: true });
    await earned(a!, 5);
    await earned(b, 5);
    await ask();
    // A's order is agreed; the round stays open for B's reply.
    await says(a!, OK);
    expect(await orders(db)).toEqual([]);
    // A wrote again after its order was agreed: placing A's order stops to read it first (an error for A only).
    await db.as(OWNER).query(`insert into supplier_messages (supplier_id, direction, channel, status, body, at, sent_by) values ($1, 'in', 'whatsapp', 'received', 'one more thing', $2, 'supplier')`, [a, clock.toISOString()]);
    // B's reply closes the round: the same run decides A (fails) and still places B.
    await says(b, OK);
    expect((await orders(db)).map((x) => [x.supplier_id, x.placed_by])).toEqual([[b, "agent"]]);
    const [failed] = await db.as(OWNER).query<{ reason: string }>(`select reason from agent_events where kind = 'held' and reason like 'Could not order from Supplier A by itself:%'`);
    expect(failed?.reason).toContain("wrote again");
    await expect(loop.autoOrder()).resolves.toBeDefined();
  });
});

