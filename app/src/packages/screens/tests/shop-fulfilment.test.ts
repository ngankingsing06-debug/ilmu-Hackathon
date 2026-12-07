// One order in the real shop from the Owner's Yes to paid (ticket real-shop/07), at the shop store's seam: the
// in-memory ports answer for Telegram, Lalamove and Billplz; the stand-ins give the manual steps. No real
// service is called.
import { describe, expect, it } from "vitest";
import { agentEventsFor } from "../../agent-events/index.js";
import { connectionsFromEnv } from "../../connections/index.js";
import { memoryConnections } from "../../connections/memory.js";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { ordersFor } from "../../purchasing/orders.js";
import { parseQuoteReading, type QuoteReader } from "../../quote-reader/index.js";
import { openShopStore } from "../shop.js";

let clock = new Date("2026-12-04T01:02:00Z"); // Fri 4 Dec, 9:02 in Malaysia
const REPLY = "Butter 8.90, tins 14.90. Can send Thu.";
const field = (value: unknown, evidence: string) => ({ value, evidence });
const READER: QuoteReader = {
  async read(text, context) {
    const answers: Record<string, object> = {
      "Butter 250 g": { unitPrice: field(8.9, "Butter 8.90"), arrivesOn: field("2026-12-10", "Can send Thu") },
      "8in round tin": { unitPrice: field(14.9, "tins 14.90"), arrivesOn: field("2026-12-10", "Can send Thu") },
    };
    const answer = text === REPLY ? answers[context.item] : undefined;
    if (!answer) return { ok: false, reason: "unknown reply" };
    return { ok: true, reading: parseQuoteReading(JSON.stringify(answer), { text, today: context.today })! };
  },
  readScreenshot: async () => ({ ok: false, reason: "none" }),
};
const ENV = {
  STOCKVIA_SHOP_NAME: "Bakeware Corner", STOCKVIA_SHOP_ADDRESS: "12 Jalan SS2/24, Petaling Jaya", STOCKVIA_SHOP_PHONE: "+60128884321",
  STOCKVIA_SHOP_LAT: "3.1179", STOCKVIA_SHOP_LNG: "101.6215",
};
const hook = (body: object) => ({ headers: new Headers({ "x-memory-secret": "memory-secret" }), rawBody: JSON.stringify(body) });

async function seed(db: Db) {
  const o = db.as(OWNER);
  const [s] = await o.query<{ id: number }>(
    `insert into suppliers (name, whatsapp, lead_days, delivers, pickup_address, pickup_lat, pickup_lng)
     values ('Supplier B', '60111000002', 2, false, 'Lot 5, Jalan Kilang, Shah Alam', 3.05, 101.58) returning id`,
  );
  const supplier = Number(s!.id);
  const item = async (name: string, needsExpiry: boolean, shelfDays: number | null, last: number, limit: number) => {
    const [row] = await o.query<{ id: number }>(
      `insert into ingredients (name, unit, default_supplier_id, needs_expiry, usual_shelf_days) values ($1, 'pcs', $2, $3, $4) returning id`,
      [name, supplier, needsExpiry, shelfDays],
    );
    await o.query(`insert into products (name, price, stock_item_id, stock_started_on) values ($1, 12, $2, '2026-11-01')`, [name, row!.id]);
    await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, $3, '2026-11-20')`, [supplier, row!.id, last]);
    await o.query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, $2)`, [row!.id, limit]);
    return Number(row!.id);
  };
  return { supplier, butter: await item("Butter 250 g", true, 40, 8.9, 9.5), tin: await item("8in round tin", false, null, 14.9, 15.5) };
}

describe("an order in the real shop, from Yes to paid", () => {
  it("Yes books Lalamove, Arrived as ordered signs for it, and the Owner's Paid closes it (Billplz not connected)", async () => {
    clock = new Date("2026-12-04T01:02:00Z");
    const db = await openDb();
    const { supplier, butter, tin } = await seed(db);
    const ports = memoryConnections();
    const store = await openShopStore({
      db, now: () => clock, env: ENV, messaging: ports.messaging, transport: ports.transport, payout: connectionsFromEnv({}).payout,
      geocoder: ports.geocoder, payoutsOn: false, replyReader: READER,
    });
    // The Supplier taps the shop's Telegram link, is asked, and answers within the limits.
    const code = new URL((await store.owner().suppliers.makeLink(supplier)).link).searchParams.get("start")!;
    await store.telegram.receive(hook({ updateId: 1, chatId: "42", messageId: "1", text: `/start ${code}`, startCode: code, from: "Ah Seng", sentAt: null, files: [] }));
    const loop = store.negotiation();
    await loop.start({ needBy: "2026-12-10", lines: [{ ingredientId: butter, quantity: 24 }, { ingredientId: tin, quantity: 12 }] });
    clock = new Date("2026-12-04T01:40:00Z");
    await store.telegram.receive(hook({ updateId: 2, chatId: "42", messageId: "2", text: REPLY, startCode: null, from: "Ah Seng", sentAt: null, files: [] }));
    const [ready] = (await loop.board()).ready;
    expect(ready).toMatchObject({ supplier: "Supplier B", total: 392.4 });

    // Yes: the order goes out, and Lalamove is booked from the Supplier to the shop.
    clock = new Date("2026-12-04T02:12:00Z");
    const yes = await loop.yes(ready!.id);
    expect(yes.transport).toMatchObject({ status: "booked", byHand: false, price: 20 });
    expect(ports.calls.filter((c) => c.method === "book")).toHaveLength(1);
    const orderId = yes.orderId;
    const f = store.fulfilment();
    expect((await f.journeys()).map((j) => [j.orderId, j.stage])).toEqual([[orderId, "on_its_way"]]);

    // Lalamove says delivered (a verified, repeated webhook changes it once).
    const delivered = hook({ eventId: "e1", eventType: "ORDER_STATUS_CHANGED", orderId: "o1", status: "COMPLETED", data: {} });
    expect(await store.hooks.lalamove(delivered)).toMatchObject({ ok: true, duplicate: false, outcome: "delivered" });
    expect(await store.hooks.lalamove(delivered)).toMatchObject({ ok: true, duplicate: true });

    // Thursday: the goods are expected; Staff see them too, without prices.
    clock = new Date("2026-12-10T03:20:00Z");
    const forStaff = await store.staff("Aina").receiving.today();
    expect(forStaff).toEqual([expect.objectContaining({ key: `order-${orderId}`, supplier: "Supplier B", state: "not_started" })]);
    expect(JSON.stringify(forStaff)).not.toMatch(/8\.9|14\.9/);

    const journey = await f.journey(orderId);
    expect(journey.lines.map((l) => [l.item, l.needsExpiry, l.expiryDefault]).sort()).toEqual([["8in round tin", false, null], ["Butter 250 g", true, "2027-01-19"]]);
    const booked = await f.arrivedAsOrdered(orderId, { [butter]: "" });
    expect(booked).toMatchObject({ due: 392.4, again: false, payment: { status: "due", method: "bank_app", amount: 392.4 } });
    expect(booked.payment!.instructions).toContain("Pay RM 392.40 to Supplier B in your bank app");
    expect(await f.arrivedAsOrdered(orderId, {})).toMatchObject({ again: true });
    expect(await store.staff("Aina").receiving.today()).toEqual([expect.objectContaining({ state: "done" })]);
    await expect(store.staff("Aina").receiving.open(`order-${orderId}`)).rejects.toThrow("already booked in");

    await f.markPaid(orderId, "MBB 88213");
    await expect(f.markPaid(orderId)).rejects.toThrow("Already paid");
    const done = await f.journey(orderId);
    expect(done.steps.every((s) => s.step === "arrives" || s.at !== null)).toBe(true);
    expect(done.payment).toMatchObject({ status: "paid", bankReference: "MBB 88213" });

    const kinds = (await agentEventsFor(db.as(OWNER)).list({ from: "2026-12-01T00:00:00Z", to: "2027-01-01T00:00:00Z" })).map((e) => `${e.kind}:${e.actor}`);
    for (const step of ["owner_tap:owner", "booked:agent", "tracked:agent", "arrived:owner", "held:agent", "paid:owner"]) expect(kinds).toContain(step);
    await store.close();
  });

  it("Staff receive an expected order without a date for moulds; payment is then due for what they accepted", async () => {
    clock = new Date("2026-12-10T03:20:00Z");
    const db = await openDb();
    const { supplier, butter, tin } = await seed(db);
    const o = db.as(OWNER);
    const orderId = await ordersFor(o).place({
      supplierId: supplier, neededFrom: "2026-12-10", deliverOn: "2026-12-10", at: "2026-12-04T10:12:00+08:00",
      lines: [{ ingredientId: tin, quantity: 12, unitPrice: 14.9, explanation: "agreed" }, { ingredientId: butter, quantity: 24, unitPrice: 8.9, explanation: "agreed" }],
    });
    const store = await openShopStore({ db, now: () => clock, env: ENV });
    const key = `order-${orderId}`;
    const aina = () => store.staff("Aina").receiving;
    const lines = (await aina().skipInvoice(key)).lines;
    const tinLine = lines.find((l) => l.ingredient === "8in round tin")!;
    const butterLine = lines.find((l) => l.ingredient === "Butter 250 g")!;
    await aina().chooseArrived(key, tinLine.id, 12);
    await aina().decide(key, tinLine.id, 2);
    await aina().chooseArrived(key, butterLine.id, 24);
    await aina().decide(key, butterLine.id, 0);
    await expect(aina().close(key, { [tinLine.id]: "later" })).rejects.toThrow("Enter the expiry date for Butter 250 g");
    await aina().setExpiry(key, butterLine.id, "2027-01-19");
    await aina().close(key, { [tinLine.id]: "later" });

    // 10 × 14.90 + 24 × 8.90: the 2 tins turned away are not paid for.
    const journey = await store.fulfilment().journey(orderId);
    expect(journey.status).toBe("received");
    expect(journey.payment).toMatchObject({ status: "due", amount: 362.6 });
    expect(journey.lines.find((l) => l.item === "8in round tin")).toMatchObject({ arrived: 12, accepted: 10, rejected: 2, expiryDate: null });
    await store.close();
  });

  it("a count over 1.5 × the order is refused at the count, before Staff can accept it (review r2 nit)", async () => {
    clock = new Date("2026-12-10T03:20:00Z");
    const db = await openDb();
    const { supplier, butter } = await seed(db);
    const orderId = await ordersFor(db.as(OWNER)).place({
      supplierId: supplier, neededFrom: "2026-12-10", deliverOn: "2026-12-10", at: "2026-12-04T10:12:00+08:00",
      lines: [{ ingredientId: butter, quantity: 24, unitPrice: 8.9, explanation: "agreed" }],
    });
    const store = await openShopStore({ db, now: () => clock, env: ENV });
    const key = `order-${orderId}`;
    const aina = () => store.staff("Aina").receiving;
    const butterLine = (await aina().skipInvoice(key)).lines.find((l) => l.ingredient === "Butter 250 g")!;
    await expect(aina().chooseArrived(key, butterLine.id, 37)).rejects.toThrow("Butter 250 g: 37 arrived but 24 were ordered. More than 1.5 × the order is a typing error: count again");
    expect((await aina().open(key)).lines.find((l) => l.id === butterLine.id)!.arrived).toBeNull();
    await expect(aina().addItem(key, { ingredient: "Butter 250 g", quantity: 40 })).rejects.toThrow("typing error");
    // 1.5 × is still taken: the extra is held for the Owner on closing.
    expect((await aina().chooseArrived(key, butterLine.id, 36)).lines.find((l) => l.id === butterLine.id)!.arrived).toBe(36);
    await store.close();
  });

  it("with automatic sending off, Yes books nothing; on again, the trip is booked", async () => {
    clock = new Date("2026-12-04T01:02:00Z");
    const db = await openDb();
    const { supplier, butter, tin } = await seed(db);
    const ports = memoryConnections();
    const store = await openShopStore({ db, now: () => clock, env: ENV, messaging: ports.messaging, transport: ports.transport, payout: ports.payout, payoutsOn: true, replyReader: READER });
    const code = new URL((await store.owner().suppliers.makeLink(supplier)).link).searchParams.get("start")!;
    await store.telegram.receive(hook({ updateId: 1, chatId: "42", messageId: "1", text: `/start ${code}`, startCode: code, from: "Ah Seng", sentAt: null, files: [] }));
    const loop = store.negotiation();
    await loop.start({ needBy: "2026-12-10", lines: [{ ingredientId: butter, quantity: 24 }, { ingredientId: tin, quantity: 12 }] });
    await store.telegram.receive(hook({ updateId: 2, chatId: "42", messageId: "2", text: REPLY, startCode: null, from: "Ah Seng", sentAt: null, files: [] }));
    await loop.setAutomaticSending(false);
    const yes = await loop.yes((await loop.board()).ready[0]!.id);
    expect(yes.transport).toMatchObject({ status: "waiting" });
    expect(ports.calls.filter((c) => c.port === "transport")).toHaveLength(0);
    await loop.setAutomaticSending(true);
    expect((await store.fulfilment().journey(yes.orderId)).transport).toMatchObject({ status: "booked" });
    await store.close();
  });
});
