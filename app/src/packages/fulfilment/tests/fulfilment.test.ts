// An order from the Owner's Yes to paid (ticket real-shop/07), at the fulfilment seam: the in-memory ports
// record every Lalamove and Billplz call, the stand-ins give the honest manual steps, and the receiving ledger
// is the real one (close_delivery). No real service is called.
import { describe, expect, it } from "vitest";
import { agentEventsFor } from "../../agent-events/index.js";
import { connectionsFromEnv } from "../../connections/index.js";
import { memoryConnections, type MemoryScript } from "../../connections/memory.js";
import { openDb, OWNER, STAFF, type Db } from "../../db/index.js";
import { ordersFor } from "../../purchasing/orders.js";
import { receivingFor } from "../../receiving/index.js";
import { stopSwitchFor } from "../../stop-switch/index.js";
import { fulfilmentFor, type Fulfilment, type FulfilmentOptions } from "../index.js";

const NOW = "2026-12-08T10:00:00+08:00";
const TODAY = "2026-12-08";
const BANK_KEY = "a-test-key-that-is-long-enough-for-aes-256";
const SHOP = { name: "Bakeware Corner", address: "12 Jalan SS2/24, Petaling Jaya", phone: "+60128884321", lat: 3.1179, lng: 101.6215 };
const hook = (body: object, secret = "memory-secret") => ({ headers: new Headers({ "x-memory-secret": secret }), rawBody: JSON.stringify(body) });

async function shop(options: { ports?: "memory" | "stand-in"; payoutsOn?: boolean; script?: MemoryScript; bankKey?: string | null } = {}) {
  const db = await openDb();
  const o = db.as(OWNER);
  const supplier = async (name: string, delivers: boolean, address: string | null = null) =>
    Number((await o.query<{ id: number }>(
      `insert into suppliers (name, whatsapp, delivers, pickup_address, pickup_lat, pickup_lng) values ($1, '60111000002', $2, $3, $4, $5) returning id`,
      [name, delivers, address, address ? 3.05 : null, address ? 101.58 : null],
    ))[0]!.id);
  const b = await supplier("Supplier B", false, "Lot 5, Jalan Kilang, Shah Alam");
  const a = await supplier("Supplier A", true);
  const item = async (name: string, unit: string, needsExpiry: boolean, shelfDays: number | null) => {
    const [row] = await o.query<{ id: number }>(
      `insert into ingredients (name, unit, needs_expiry, usual_shelf_days) values ($1, $2, $3, $4) returning id`,
      [name, unit, needsExpiry, shelfDays],
    );
    // Linked to a POS product: the retail expiry rule applies (migration 0016, changed in 0026).
    await o.query(`insert into products (name, price, stock_item_id, stock_started_on) values ($1, 10, $2, '2026-11-01')`, [name, row!.id]);
    return Number(row!.id);
  };
  const butter = await item("Butter 250 g", "pcs", true, 40);
  const choc = await item("Dark chocolate 500 g", "pcs", true, null);
  const mould = await item("8in round tin", "pcs", false, null);
  const memory = memoryConnections(options.script);
  const ports = options.ports === "stand-in" ? connectionsFromEnv({}) : memory;
  const fOptions: FulfilmentOptions = {
    transport: ports.transport, payout: ports.payout, geocoder: ports.geocoder,
    payoutsOn: options.payoutsOn ?? false, bankKey: options.bankKey === undefined ? BANK_KEY : options.bankKey,
    shop: SHOP, now: () => NOW, today: () => TODAY,
  };
  const f: Fulfilment = fulfilmentFor(o, fOptions);
  const place = async (supplierId: number, lines: [number, number, number][]) => {
    const id = await ordersFor(o).place({
      supplierId, neededFrom: "2026-12-10", deliverOn: "2026-12-10", at: "2026-12-04T10:12:00+08:00",
      lines: lines.map(([ingredientId, quantity, unitPrice]) => ({ ingredientId, quantity, unitPrice, explanation: "agreed" })),
    });
    await ordersFor(o).markSent(id, { at: "2026-12-04T10:12:00+08:00" });
    return id;
  };
  return { db, o, f, memory, b, a, butter, choc, mould, place };
}

const calls = (memory: ReturnType<typeof memoryConnections>, method: string) => memory.calls.filter((c) => c.method === method);
const events = (db: Db) => agentEventsFor(db.as(OWNER)).list({ from: "2026-12-01T00:00:00Z", to: "2027-01-01T00:00:00Z" });
const received = (db: Db) => db.as(OWNER).query<{ item: string; quantity: number; expiry: string | null }>(
  `select i.name as item, m.quantity, m.expiry_date::text as expiry from stock_movements m join ingredients i on i.id = m.ingredient_id where m.kind = 'received' order by i.name`,
);

describe("transport after the Owner's Yes", () => {
  it("a Supplier who delivers gets no booking; another gets one through the port, once", async () => {
    const { db, f, memory, a, b, butter, mould, place } = await shop();
    const fromA = await place(a, [[mould, 12, 14.9]]);
    const fromB = await place(b, [[butter, 24, 8.9]]);

    expect(await f.afterOrder(fromA)).toMatchObject({ status: "not_needed" });
    expect(calls(memory, "quote")).toHaveLength(0);

    expect(await f.afterOrder(fromB)).toMatchObject({ status: "booked", byHand: false, price: 20 });
    const [quote] = calls(memory, "quote");
    expect(quote!.args[0]).toMatchObject({
      pickup: { address: "Lot 5, Jalan Kilang, Shah Alam", lat: 3.05, lng: 101.58 },
      dropoff: { address: SHOP.address, lat: SHOP.lat, lng: SHOP.lng },
      scheduleAt: "2026-12-10T02:00:00.000Z",
    });
    expect(calls(memory, "book")[0]!.args[0]).toMatchObject({ sender: { name: "Supplier B", phone: "+60111000002" }, recipient: { name: SHOP.name, phone: SHOP.phone } });

    // Yes tapped twice, or the page retried: still one booking.
    await f.afterOrder(fromB);
    expect(calls(memory, "book")).toHaveLength(1);
    const kinds = (await events(db)).filter((e) => e.kind === "booked").map((e) => [e.subject.orderId, e.counts.trips]);
    expect(kinds).toEqual([[fromA, 0], [fromB, 1]]);
  });

  it("two Yes taps at once still book one trip", async () => {
    const { f, memory, b, butter, place } = await shop();
    const id = await place(b, [[butter, 24, 8.9]]);
    await Promise.all([f.afterOrder(id), f.afterOrder(id)]);
    expect(calls(memory, "book")).toHaveLength(1);
    expect((await f.journey(id)).transport!.status).toBe("booked");
  });

  it("the stand-in tells the Owner to book in the Lalamove app, then records Booked", async () => {
    const { f, b, butter, place } = await shop({ ports: "stand-in" });
    const id = await place(b, [[butter, 24, 8.9]]);
    expect(await f.afterOrder(id)).toMatchObject({
      status: "to_book",
      instructions: `Book a Lalamove in your app: pickup Lot 5, Jalan Kilang, Shah Alam, drop ${SHOP.address}, then tap Booked.`,
    });
    await f.bookedByHand(id);
    expect((await f.journey(id)).transport).toMatchObject({ status: "booked", byHand: true });
    await expect(f.bookedByHand(id)).rejects.toThrow("Already booked");
  });

  it("Lalamove refusing a booking hands it to the Owner with the reason", async () => {
    const { db, f, b, butter, place } = await shop({ script: { book: { kind: "failed", reason: "Lalamove: insufficient wallet balance" } } });
    const id = await place(b, [[butter, 24, 8.9]]);
    expect(await f.afterOrder(id)).toMatchObject({ status: "to_book", reason: "Lalamove: insufficient wallet balance" });
    expect((await events(db)).map((e) => e.reason)).toContain("Transport not booked: Lalamove: insufficient wallet balance");
  });

  it("status webhooks are verified, kept once, and never move a trip backwards", async () => {
    const { db, f, b, butter, place } = await shop();
    const id = await place(b, [[butter, 24, 8.9]]);
    await f.afterOrder(id);
    const event = (eventId: string, status: string) => hook({ eventId, eventType: "ORDER_STATUS_CHANGED", orderId: "o1", status, data: {} });

    expect(await f.transportHook({ ...event("e1", "PICKED_UP"), headers: new Headers() })).toMatchObject({ ok: false });
    expect((await f.journey(id)).transport!.status).toBe("booked");

    expect(await f.transportHook(event("e1", "PICKED_UP"))).toEqual({ ok: true, duplicate: false, outcome: "picked_up" });
    expect(await f.transportHook(event("e1", "PICKED_UP"))).toEqual({ ok: true, duplicate: true, outcome: "duplicate" });
    expect(await f.transportHook(event("e2", "COMPLETED"))).toMatchObject({ outcome: "delivered" });
    expect(await f.transportHook(event("e3", "ON_GOING"))).toMatchObject({ outcome: "kept" });
    expect((await f.journey(id)).transport!.status).toBe("delivered");
    expect((await events(db)).filter((e) => e.kind === "tracked")).toHaveLength(2);
  });

  it("with the stop switch off nothing is booked; on again, the waiting booking goes", async () => {
    const { db, f, memory, b, butter, place } = await shop();
    await stopSwitchFor(db.as(OWNER)).set(false, NOW);
    const id = await place(b, [[butter, 24, 8.9]]);
    expect(await f.afterOrder(id)).toMatchObject({ status: "waiting" });
    expect(await f.resume()).toEqual({ booked: 0, paid: 0 });
    expect(calls(memory, "quote")).toHaveLength(0);
    await stopSwitchFor(db.as(OWNER)).set(true, NOW);
    expect(await f.resume()).toEqual({ booked: 1, paid: 0 });
    expect((await f.journey(id)).transport).toMatchObject({ status: "booked" });
  });
});

describe("booking in: Arrived as ordered / Differences", () => {
  it("moulds book in with no date; butter takes its pre-filled date; twice changes nothing", async () => {
    const { db, f, a, butter, mould, place } = await shop({ ports: "stand-in" });
    const id = await place(a, [[butter, 24, 8.9], [mould, 12, 14.9]]);
    const before = await f.journey(id);
    expect(before.lines.map((l) => [l.item, l.needsExpiry, l.expiryDefault])).toEqual([["Butter 250 g", true, "2027-01-17"], ["8in round tin", false, null]]);

    const first = await f.bookIn(id);
    expect(first.again).toBe(false);
    expect(await received(db)).toEqual([
      { item: "8in round tin", quantity: 12, expiry: null },
      { item: "Butter 250 g", quantity: 24, expiry: "2027-01-17" },
    ]);
    const again = await f.bookIn(id);
    expect(again).toMatchObject({ again: true, deliveryId: first.deliveryId });
    expect(await received(db)).toHaveLength(2);
    expect((await f.journey(id)).status).toBe("received");
  });

  it("a perishable with no usual shelf life needs its date; a typed date wins", async () => {
    const { db, f, a, choc, place } = await shop({ ports: "stand-in" });
    const id = await place(a, [[choc, 8, 17.3]]);
    await expect(f.bookIn(id)).rejects.toThrow("Enter the use-by date for Dark chocolate 500 g");
    await expect(f.bookIn(id, { expiry: { [choc]: "2026-12-01" } })).rejects.toThrow("that date is before today");
    expect(await received(db)).toEqual([]);
    await f.bookIn(id, { expiry: { [choc]: "2027-06-30" } });
    expect(await received(db)).toEqual([{ item: "Dark chocolate 500 g", quantity: 8, expiry: "2027-06-30" }]);
  });
});

describe("payment after signed receipt", () => {
  it("the amount is accepted × agreed price; differences reduce it; paying twice is refused", async () => {
    const { db, f, b, butter, choc, place } = await shop({ ports: "stand-in" });
    const id = await place(b, [[butter, 24, 8.9], [choc, 8, 17.3]]);
    await expect(f.pay(id)).rejects.toThrow("Not signed for yet");
    await expect(f.markPaid(id)).rejects.toThrow("Not signed for yet");

    const booked = await f.bookIn(id, { lines: [{ ingredientId: butter, arrived: 24, rejected: 0 }, { ingredientId: choc, arrived: 8, rejected: 1 }], expiry: { [choc]: "2027-03-01" } });
    // 24 × 8.90 + 7 × 17.30, not the RM 352.00 ordered.
    expect(booked.due).toBe(334.7);
    expect(booked.payment).toMatchObject({
      status: "due", method: "bank_app", amount: 334.7,
      instructions: `Pay RM 334.70 to Supplier B in your bank app (reference PO-${String(id).padStart(4, "0")}), then tap Paid.`,
    });
    const returns = await db.as(OWNER).query<{ quantity: number }>(`select quantity from supplier_returns`);
    expect(returns).toEqual([{ quantity: 1 }]);

    await f.markPaid(id, { bankReference: "MBB 88213" });
    const journey = await f.journey(id);
    expect(journey.payment).toMatchObject({ status: "paid", bankReference: "MBB 88213" });
    expect(journey.steps.map((s) => [s.step, s.at !== null])).toEqual([["yes", true], ["sent", true], ["transport", false], ["arrives", false], ["signed", true], ["paid", true]]);
    await expect(f.markPaid(id)).rejects.toThrow("Already paid: paying twice is refused");
    const paid = (await events(db)).filter((e) => e.kind === "paid");
    expect(paid.map((e) => [e.actor, e.counts.amount])).toEqual([["owner", 334.7]]);
    expect((await events(db)).map((e) => e.kind)).toContain("arrived");
  });

  it("with Billplz on: bank details only once payouts are on, kept encrypted; paid once, by the verified callback", async () => {
    const off = await shop({ ports: "memory", payoutsOn: false });
    await expect(off.f.setBankAccount(off.b, { bankCode: "MBBEMYKL", accountNumber: "5140 1234 5678", accountName: "Supplier B Sdn Bhd" })).rejects.toThrow("only once Billplz payouts are connected");

    const { db, f, memory, b, butter, choc, place } = await shop({ ports: "memory", payoutsOn: true });
    const id = await place(b, [[butter, 24, 8.9], [choc, 8, 17.3]]);
    await f.setBankAccount(b, { bankCode: "MBBEMYKL", accountNumber: "5140 1234 5678", accountName: "Supplier B Sdn Bhd" });
    const [stored] = await db.as(OWNER).query<{ account_ciphertext: string; account_last4: string }>(`select account_ciphertext, account_last4 from supplier_bank_accounts`);
    expect(stored!.account_ciphertext).not.toContain("514012345678");
    expect(stored!.account_last4).toBe("5678");

    const booked = await f.bookIn(id, { lines: [{ ingredientId: choc, arrived: 7, rejected: 0 }], expiry: { [choc]: "2027-03-01" } });
    expect(booked.payment).toMatchObject({ status: "submitted", method: "billplz", amount: 334.7 });
    expect(calls(memory, "pay").map((c) => c.args[0])).toEqual([expect.objectContaining({
      supplier: "Supplier B", bankCode: "MBBEMYKL", accountNumber: "514012345678", accountName: "Supplier B Sdn Bhd", amount: 334.7,
    })]);
    await expect(f.markPaid(id)).rejects.toThrow("Billplz is paying this order");
    expect((await f.pay(id)).status).toBe("submitted");
    expect(calls(memory, "pay")).toHaveLength(1);

    const callback = { id: "po1", status: "completed", amount: 334.7, reference: `PO-${String(id).padStart(4, "0")}` };
    expect(await f.payoutHook(hook(callback, "forged"))).toMatchObject({ ok: false });
    expect((await f.journey(id)).payment!.status).toBe("submitted");
    expect(await f.payoutHook(hook(callback))).toEqual({ ok: true, duplicate: false, outcome: "paid" });
    expect(await f.payoutHook(hook(callback))).toEqual({ ok: true, duplicate: true, outcome: "duplicate" });
    expect((await f.journey(id)).payment!.status).toBe("paid");
    await expect(f.markPaid(id)).rejects.toThrow("Already paid");
    expect((await events(db)).filter((e) => e.kind === "paid").map((e) => e.actor)).toEqual(["agent"]);
  });

  it("two payments started at once reach Billplz once", async () => {
    const { db, f, memory, b, butter, place } = await shop({ ports: "memory", payoutsOn: true });
    const id = await place(b, [[butter, 10, 8.9]]);
    await f.setBankAccount(b, { bankCode: "MBBEMYKL", accountNumber: "514012345678", accountName: "Supplier B" });
    // Signed for by Staff, so nothing has started the payment yet.
    const staff = receivingFor(db.as(STAFF), { read: async () => ({ ok: false, reason: "none" }) });
    const deliveryId = await staff.start({ supplierId: b, receivedAt: NOW, purchaseOrderId: id });
    const line = await staff.addLine(deliveryId, { ingredientId: butter, deliveredQuantity: 10 });
    await staff.setExpiry(line, "2027-01-17");
    await staff.confirmLine(line, { rejectedQuantity: 0 });
    await staff.close(deliveryId);
    await Promise.all([f.pay(id), f.pay(id), f.afterReceipts()]);
    expect(calls(memory, "pay")).toHaveLength(1);
  });

  it("a callback for another amount is not taken as paid", async () => {
    const { f, b, butter, place } = await shop({ ports: "memory", payoutsOn: true });
    const id = await place(b, [[butter, 10, 8.9]]);
    await f.setBankAccount(b, { bankCode: "MBBEMYKL", accountNumber: "514012345678", accountName: "Supplier B" });
    await f.bookIn(id);
    expect(await f.payoutHook(hook({ id: "po1", status: "completed", amount: 8.9, reference: "x" }))).toMatchObject({ outcome: "amount differs" });
    expect((await f.journey(id)).payment).toMatchObject({ status: "due", reason: "Billplz paid RM 8.90, not RM 89.00" });
  });

  it("without bank details, or with the stop switch off, Billplz is not called", async () => {
    const { db, f, memory, b, butter, place } = await shop({ ports: "memory", payoutsOn: true });
    const noBank = await place(b, [[butter, 10, 8.9]]);
    expect((await f.bookIn(noBank)).payment).toMatchObject({ status: "due", reason: "Supplier B's bank details are not saved" });

    // Saving the details pays the one that waited for them (review r2 I-6).
    await f.setBankAccount(b, { bankCode: "MBBEMYKL", accountNumber: "514012345678", accountName: "Supplier B" });
    expect(calls(memory, "pay").map((c) => (c.args[0] as { amount: number }).amount)).toEqual([89]);
    await stopSwitchFor(db.as(OWNER)).set(false, NOW);
    const paused = await place(b, [[butter, 5, 8.9]]);
    expect((await f.bookIn(paused)).payment).toMatchObject({ status: "waiting" });
    expect(calls(memory, "pay")).toHaveLength(1);
    await stopSwitchFor(db.as(OWNER)).set(true, NOW);
    expect(await f.resume()).toEqual({ booked: 0, paid: 1 });
    expect(calls(memory, "pay").map((c) => (c.args[0] as { amount: number }).amount)).toEqual([89, 44.5]);
  });

  it("money in the Owner's steps has thousands separators: 'Pay RM 5,340.00' (review r2 nit)", async () => {
    const { f, b, butter, place } = await shop({ ports: "stand-in" });
    const id = await place(b, [[butter, 600, 8.9]]);
    expect((await f.bookIn(id)).payment!.instructions).toBe(`Pay RM 5,340.00 to Supplier B in your bank app (reference PO-${String(id).padStart(4, "0")}), then tap Paid.`);
  });

  it("saving the bank details pays what waited for them: the old reason goes, Billplz is asked once (review r2 I-6)", async () => {
    const { db, f, memory, b, a, butter, mould, place } = await shop({ ports: "memory", payoutsOn: true });
    const id = await place(b, [[butter, 10, 8.9]]);
    expect((await f.bookIn(id)).payment).toMatchObject({ status: "due", method: "bank_app", reason: "Supplier B's bank details are not saved" });
    // Another Supplier's payment, and one the Owner already paid by hand, stay as they are.
    const other = await place(a, [[mould, 2, 14.9]]);
    await f.bookIn(other);
    const paidByHand = await place(b, [[butter, 2, 8.9]]);
    await f.bookIn(paidByHand);
    await f.markPaid(paidByHand, { bankReference: "MBB 1" });

    await f.setBankAccount(b, { bankCode: "MBBEMYKL", accountNumber: "514012345678", accountName: "Supplier B" });
    expect((await f.journey(id)).payment).toMatchObject({ status: "submitted", method: "billplz", reason: null });
    expect(calls(memory, "pay").map((c) => (c.args[0] as { amount: number }).amount)).toEqual([89]);
    expect((await f.journey(other)).payment).toMatchObject({ status: "due", reason: "Supplier A's bank details are not saved" });
    expect((await f.journey(paidByHand)).payment).toMatchObject({ status: "paid" });
    // Saving again (a corrected account) asks nobody twice.
    await f.setBankAccount(b, { bankCode: "MBBEMYKL", accountNumber: "514012345679", accountName: "Supplier B" });
    expect(calls(memory, "pay")).toHaveLength(1);
    expect((await events(db)).some((e) => e.reason?.includes("Payment by hand"))).toBe(true);
  });

  it("an order Staff signed for is paid after their receipt", async () => {
    const { db, f, a, mould, place } = await shop({ ports: "stand-in" });
    const id = await place(a, [[mould, 12, 14.9]]);
    expect(await f.expectedBy(TODAY)).toEqual([]);
    expect(await f.expectedBy("2026-12-10")).toEqual([{ orderId: id, supplier: "Supplier A", items: [{ ingredient: "8in round tin", ordered: 12, needsExpiry: false }], done: false }]);
    // Staff receive it as their screens do (receiving with the order's id), then close.
    const staff = receivingFor(db.as(STAFF), { read: async () => ({ ok: false, reason: "none" }) });
    const deliveryId = await staff.start({ supplierId: a, receivedAt: NOW, purchaseOrderId: id });
    const line = await staff.addLine(deliveryId, { ingredientId: mould, deliveredQuantity: 12 });
    await staff.confirmLine(line, { rejectedQuantity: 0 });
    await expect(f.bookIn(id)).rejects.toThrow("Staff are receiving this delivery now");
    await staff.close(deliveryId);
    expect(await f.afterReceipts()).toBe(1);
    expect((await f.journey(id)).payment).toMatchObject({ status: "due", amount: 178.8 });
    expect(await f.afterReceipts()).toBe(0);
    expect(await f.expectedBy("2026-12-10")).toEqual([]);
  });

  describe("over-delivery never pays more than ordered", () => {
    const stockOf = async (db: Db, item: number) =>
      Number((await db.as(OWNER).query<{ q: string }>(`select coalesce(sum(quantity), 0)::text as q from stock_movements where ingredient_id = $1`, [item]))[0]!.q);

    it("Owner booking-in: the extra is held, not paid or stocked, until the Owner keeps it at the agreed price", async () => {
      const { db, f, b, butter, place } = await shop({ ports: "stand-in" });
      const id = await place(b, [[butter, 24, 8.9]]);
      const booked = await f.bookIn(id, { lines: [{ ingredientId: butter, arrived: 30, rejected: 0 }] });
      // 24 × 8.90, never 30 × 8.90; and no payment yet: the 6 extra wait for the Owner's tap.
      expect(booked.due).toBe(213.6);
      expect(booked.payment).toBeNull();
      expect(await stockOf(db, butter)).toBe(24);
      expect(await f.afterReceipts()).toBe(0);
      await expect(f.pay(id)).rejects.toThrow("more than ordered");
      expect((await f.journey(id)).lines[0]).toMatchObject({ arrived: 30, accepted: 24, extraHeld: 6 });

      const kept = await f.decideExtra(id, butter, "keep");
      expect(kept.payment).toMatchObject({ status: "due", amount: 267 });
      expect(await stockOf(db, butter)).toBe(30);
      expect((await f.journey(id)).lines[0]).toMatchObject({ accepted: 30, extraHeld: 0 });
      await expect(f.decideExtra(id, butter, "keep")).rejects.toThrow("Nothing extra");
    });

    it("sending the extra back pays only what was ordered and drafts a return", async () => {
      const { db, f, b, butter, place } = await shop({ ports: "stand-in" });
      const id = await place(b, [[butter, 24, 8.9]]);
      await f.bookIn(id, { lines: [{ ingredientId: butter, arrived: 30, rejected: 0 }] });
      const back = await f.decideExtra(id, butter, "return");
      expect(back.payment).toMatchObject({ status: "due", amount: 213.6 });
      expect(await stockOf(db, butter)).toBe(24);
      expect(await db.as(OWNER).query(`select quantity::float as quantity from supplier_returns`)).toEqual([{ quantity: 6 }]);
    });

    it("more than 1.5 × the order is refused as a typing error, on the Owner's and Staff's screens", async () => {
      const { db, f, b, butter, place } = await shop({ ports: "stand-in" });
      const id = await place(b, [[butter, 360, 3.32]]);
      await expect(f.bookIn(id, { lines: [{ ingredientId: butter, arrived: 99_999, rejected: 0 }] })).rejects.toThrow(/99999 arrived but 360 were ordered.*typing error/);
      await expect(f.bookIn(id, { lines: [{ ingredientId: butter, arrived: 541, rejected: 0 }] })).rejects.toThrow("typing error");
      expect(await stockOf(db, butter)).toBe(0);

      const staff = receivingFor(db.as(STAFF), { read: async () => ({ ok: false, reason: "none" }) });
      const deliveryId = await staff.start({ supplierId: b, receivedAt: NOW, purchaseOrderId: id });
      const line = await staff.addLine(deliveryId, { ingredientId: butter, deliveredQuantity: 99_999 });
      await staff.setExpiry(line, "2027-01-17");
      await expect(staff.confirmLine(line, { rejectedQuantity: 0 })).rejects.toThrow("typing error");
      // Exactly 1.5 × is still a delivery (the Owner decides on the 180 extra).
      await staff.confirmLine(line, { rejectedQuantity: 0, deliveredQuantity: 540 });
      await staff.close(deliveryId);
      expect(await stockOf(db, butter)).toBe(360);
    });

    it("with Billplz connected and automatic sending on, Staff's over-delivery is never paid out until the Owner decides", async () => {
      const { db, f, memory, b, butter, place } = await shop({ ports: "memory", payoutsOn: true });
      const id = await place(b, [[butter, 360, 3.32]]);
      await f.setBankAccount(b, { bankCode: "MBBEMYKL", accountNumber: "514012345678", accountName: "Supplier B" });
      const staff = receivingFor(db.as(STAFF), { read: async () => ({ ok: false, reason: "none" }) });
      const deliveryId = await staff.start({ supplierId: b, receivedAt: NOW, purchaseOrderId: id });
      const line = await staff.addLine(deliveryId, { ingredientId: butter, deliveredQuantity: 400 });
      await staff.setExpiry(line, "2027-01-17");
      await staff.confirmLine(line, { rejectedQuantity: 0 });
      await staff.close(deliveryId);
      expect(await f.afterReceipts()).toBe(0);
      expect(await f.resume()).toEqual({ booked: 0, paid: 0 });
      expect(calls(memory, "pay")).toHaveLength(0);
      expect(await stockOf(db, butter)).toBe(360);

      const back = await f.decideExtra(id, butter, "return");
      expect(back.payment).toMatchObject({ status: "submitted", amount: 1195.2 });
      expect(calls(memory, "pay").map((c) => (c.args[0] as { amount: number }).amount)).toEqual([1195.2]);
    });

    it("an item Staff received that was not on the order is held too, and keeping it adds nothing to pay", async () => {
      const { db, f, a, butter, mould, place } = await shop({ ports: "stand-in" });
      const id = await place(a, [[butter, 10, 8.9]]);
      const staff = receivingFor(db.as(STAFF), { read: async () => ({ ok: false, reason: "none" }) });
      const deliveryId = await staff.start({ supplierId: a, receivedAt: NOW, purchaseOrderId: id });
      const b1 = await staff.addLine(deliveryId, { ingredientId: butter, deliveredQuantity: 10 });
      await staff.setExpiry(b1, "2027-01-17");
      await staff.confirmLine(b1, { rejectedQuantity: 0 });
      const m1 = await staff.addLine(deliveryId, { ingredientId: mould, deliveredQuantity: 5 });
      await staff.confirmLine(m1, { rejectedQuantity: 0 });
      await staff.close(deliveryId);
      expect(await f.afterReceipts()).toBe(0);
      expect(await stockOf(db, mould)).toBe(0);
      expect((await f.journey(id)).lines.map((l) => [l.item, l.ordered, l.accepted, l.extraHeld])).toEqual([["Butter 250 g", 10, 10, 0], ["8in round tin", 0, 0, 5]]);
      expect((await f.decideExtra(id, mould, "keep")).payment).toMatchObject({ amount: 89 });
      expect(await stockOf(db, mould)).toBe(5);
    });

    it("an Owner's over-delivery with Billplz on is not paid out before the tap", async () => {
      const { f, memory, b, butter, place } = await shop({ ports: "memory", payoutsOn: true });
      const id = await place(b, [[butter, 10, 8.9]]);
      await f.setBankAccount(b, { bankCode: "MBBEMYKL", accountNumber: "514012345678", accountName: "Supplier B" });
      expect((await f.bookIn(id, { lines: [{ ingredientId: butter, arrived: 12, rejected: 0 }] })).payment).toBeNull();
      expect(calls(memory, "pay")).toHaveLength(0);
      await f.decideExtra(id, butter, "keep");
      expect(calls(memory, "pay").map((c) => (c.args[0] as { amount: number }).amount)).toEqual([106.8]);
    });
  });

  it("Staff cannot read transport, payments or bank details", async () => {
    const { db } = await shop();
    for (const table of ["order_transport", "supplier_payments", "supplier_bank_accounts", "transport_events", "payout_events"]) {
      await expect(db.as(STAFF).query(`select * from ${table}`)).rejects.toThrow(/permission denied/);
    }
    expect(() => fulfilmentFor(db.as(STAFF), {} as FulfilmentOptions)).toThrow("Only the Owner");
  });
});
