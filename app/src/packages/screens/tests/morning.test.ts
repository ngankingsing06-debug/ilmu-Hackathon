// The night run and the morning line (ticket real-shop/13) at the shop store's seam, with the in-memory push
// sender (never a real push service): the push says what the Buy page says, a failed push leaves the line on
// the home page (and the gone phone is forgotten), the push goes once a day, and the night run decides and
// sends nothing.
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { agentEventsFor } from "../../agent-events/index.js";
import { addDays, openBakery } from "../../day/index.js";
import { openDb, OWNER } from "../../db/index.js";
import { memoryPushSender } from "../../push/memory.js";
import type { PushResult } from "../../push/index.js";
import { mockVision } from "../../vision/mock.js";
import { openShopStore } from "../shop.js";

/** Sat 5 Dec 2026, 07:30 in Malaysia; the last sales import covers to Mon 30 Nov. */
let clock = new Date("2026-12-04T23:30:00Z");
const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";

async function shop(push: PushResult = { kind: "sent" }, options: { stock?: boolean } = {}) {
  clock = new Date("2026-12-04T23:30:00Z");
  const db = await openDb();
  const o = db.as(OWNER);
  const bakery = openBakery({ db, vision: mockVision({}), retail: true });
  const supplier = async (name: string) => Number((await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, lead_days) values ($1, '60123456789', 3) returning id`, [name]))[0]!.id);
  const bekal = await supplier("Kedai Bekal");
  const koko = await supplier("Kedai Koko");
  const add = async (name: string, perDay: number, limit: number) => {
    const p = await bakery.catalog(OWNER).addProduct({ name, category: "Tools", unit: "pcs", packSize: 1, sellingPrice: 10, supplierId: bekal, stockStartedOn: "2026-12-01" });
    await o.query(`insert into agent_item_limits (ingredient_id, max_unit_price) values ($1, $2)`, [p.stockItemId, limit]);
    return { ...p, perDay };
  };
  const box = await add("Cake box 8in", 5, 2);
  const bag = await add("Piping bag", 2, 1);
  // Kedai Koko also sells the cake box: asking for quotes asks both.
  await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 1.5, '2026-11-20')`, [koko, box.stockItemId]);
  let csv = HEAD;
  for (let d = "2026-10-06"; d <= "2026-11-30"; d = addDays(d, 1)) for (const p of [{ n: "Cake box 8in", q: 5 }, { n: "Piping bag", q: 2 }]) csv += `${p.n.slice(0, 4)}-${d},${d}T12:00:00+08:00,${p.n},${p.q},10.00\n`;
  await bakery.sales(OWNER).importPosCsv(csv);
  // Counted on Tue 1 Dec: 35 boxes and 12 bags. Tue–Sat's sales are projected (5 and 2 a day): 10 boxes
  // and 2 bags left; Sun and Mon use them up, so the bags run out Mon and the boxes Tue, before Tue's delivery.
  if (options.stock !== false) {
    for (const [p, q] of [[box, 35], [bag, 12]] as const) {
      await bakery.stock(OWNER).record({ ingredientId: p.stockItemId, quantity: q, kind: "received", occurredAt: "2026-12-01T08:00:00+08:00", expiryDate: "2027-12-31" });
    }
  }
  // The Owner's phone turned alerts on (as the app's action does, through the store).
  const [owner] = await o.query<{ id: number }>(`insert into users (name, role) values ('Mei', 'owner') returning id`);
  const [phone] = await o.query<{ id: number }>(`insert into devices (secret_hash, created_at) values ($1, now()) returning id`, [randomBytes(32).toString("hex")]);
  const sender = memoryPushSender({ default: push });
  const store = await openShopStore({ db, now: () => clock, push: sender.sender, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner", VAPID_PUBLIC_KEY: "BPublicKeyForTheBrowser" } });
  const actor = { userId: Number(owner!.id), deviceId: Number(phone!.id) };
  const keys = { p256dh: Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString("base64url"), auth: randomBytes(16).toString("base64url") };
  await store.alerts.subscribe(actor, { endpoint: "https://fcm.googleapis.com/fcm/send/mei", keys }, "en");
  return { db, store, sender, actor, box, bag };
}

describe("the morning line", () => {
  it("says what the Buy page says: the same items short, the same day, the requests one tap sends", async () => {
    const { store, sender } = await shop();
    const result = await store.morning().morningPush();
    expect(result.ran).toBe(true);
    // Both run out before Tue 8 Dec's delivery, the last on Tue; sales to Mon; one request per Supplier
    // (Kedai Bekal for both, Kedai Koko for the box).
    const line = "2 items run out by Tue (sales to Mon). 2 quote requests are ready.";
    expect(sender.calls.map((c) => [c.endpoint, c.message.title, c.message.body, c.message.url])).toEqual([["https://fcm.googleapis.com/fcm/send/mei", "Good morning", line, "/owner/buy"]]);
    expect(sender.calls[0]!.options.ttlSeconds).toBeLessThanOrEqual(4 * 3600);

    // The Buy page's own numbers.
    const buy = await store.owner().whatToBuy();
    expect(buy.short.map((s) => s.ingredient).sort()).toEqual(["Cake box 8in", "Piping bag"]);
    expect(buy.short.map((s) => [s.ingredient, s.firstShortOn]).sort()).toEqual([["Cake box 8in", "2026-12-08"], ["Piping bag", "2026-12-07"]]);
    expect(buy.salesTo).toBe("2026-11-30");
    expect(result.line.counts).toEqual({ short: 2, by: "2026-12-08", out: false, items: buy.orders.flatMap((o) => o.lines).length, requests: 2, needsYou: 0, salesTo: "2026-11-30" });
    // The home page shows the same line.
    expect((await store.morning().line("en")).text).toBe(line);
    // One tap on "Ask Suppliers for quotes" sends exactly the requests the line counted.
    const asked = await store.negotiation().askForQuotes();
    expect(asked.asked.map((a) => a.supplier)).toEqual(["Kedai Bekal", "Kedai Koko"]);
    // Asked: no request is ready any more, and the line says so.
    expect((await store.morning().line("en")).counts.requests).toBe(0);
  });

  it("is written in the Owner's language", async () => {
    const { store } = await shop();
    expect((await store.morning().line("zh")).text).toBe("2 件商品到周二会卖完（销售数据到周一）。已备好 2 份询价。");
    expect((await store.morning().line("ms")).text).toBe("2 barang habis menjelang Selasa (jualan hingga Isnin). 2 permintaan sebut harga sedia.");
  });

  it("items already out on the projected stock are said to have run out", async () => {
    const { store } = await shop({ kind: "sent" }, { stock: false });
    expect((await store.morning().line("en")).text).toBe("2 items have run out (sales to Mon). 2 quote requests are ready.");
  });

  it("replies that need the Owner are counted: offers waiting for Yes and offers held for them", async () => {
    const { store } = await shop();
    await store.negotiation().askForQuotes();
    const board = await store.negotiation().board();
    const koko = board.waiting.find((w) => w.supplier === "Kedai Koko")!;
    // Kedai Koko's reply, typed by the Owner (no reader): within the limit, in time.
    await store.negotiation().enter(koko.id, { prices: koko.lines.map((l) => ({ ingredientId: l.ingredientId, unitPrice: 1.5 })), arrivesOn: "2026-12-08" });
    expect((await store.morning().line("en")).text).toMatch(/ 1 reply needs you\.$/);
    // Kedai Bekal asks more than the Owner's limit: held for the Owner, and counted too.
    const bekal = board.waiting.find((w) => w.supplier === "Kedai Bekal")!;
    await store.negotiation().enter(bekal.id, { prices: bekal.lines.map((l) => ({ ingredientId: l.ingredientId, unitPrice: 9 })), arrivesOn: "2026-12-08" });
    const after = await store.negotiation().board();
    expect([after.ready.length, after.held.length]).toEqual([1, 1]);
    expect((await store.morning().line("en")).text).toMatch(/ 2 replies need you\.$/);
  });

  it("a failed push leaves the line on the home page; a phone the push service calls gone is forgotten", async () => {
    const { store, db, actor } = await shop({ kind: "gone" });
    const result = await store.morning().morningPush();
    expect(result.delivery).toMatchObject({ devices: 1, delivered: 0, gone: 1 });
    // The home page: the same line, and why it did not reach a phone.
    const push = await store.morning().push();
    expect(push).toMatchObject({ state: "not_delivered", reasons: [expect.stringMatching(/turn them on again/)] });
    expect((await store.morning().line("en")).text).toBe(result.line.text);
    expect(await store.alerts.isOn(actor)).toBe(false);
    expect(await db.as(OWNER).query(`select 1 from push_subscriptions`)).toEqual([]);
  });

  it("a push service that refuses (not gone) keeps the phone and says why on the home page", async () => {
    const { store, actor } = await shop({ kind: "failed", reason: "The push service answered 503" });
    await store.morning().morningPush();
    expect(await store.morning().push()).toMatchObject({ state: "not_delivered", reasons: ["The push service answered 503"] });
    expect(await store.alerts.isOn(actor)).toBe(true);
  });

  it("delivered: the home page says so; before the push ran it says not yet", async () => {
    const { store } = await shop();
    expect(await store.morning().push()).toEqual({ state: "not_yet" });
    await store.morning().morningPush();
    expect(await store.morning().push()).toMatchObject({ state: "delivered", devices: 1 });
  });

  it("goes once a day, however often the cron calls; the next day goes again", async () => {
    const { store, sender } = await shop();
    await store.morning().morningPush();
    expect((await store.morning().morningPush()).ran).toBe(false);
    expect(sender.calls).toHaveLength(1);
    clock = new Date("2026-12-05T23:30:00Z");
    expect((await store.morning().morningPush()).ran).toBe(true);
    expect(sender.calls).toHaveLength(2);
  });

  it("with no phone on, nothing is sent and the home page says no phone has alerts on", async () => {
    const { store, sender, actor } = await shop();
    await store.alerts.unsubscribe(actor);
    await store.morning().morningPush();
    expect(sender.calls).toHaveLength(0);
    expect(await store.morning().push()).toMatchObject({ state: "not_delivered", reasons: ["No phone has morning alerts on"] });
  });
});

describe("the night run", () => {
  it("prepares the Buy list and logs what is ready with the sales cut-off; it decides and sends nothing", async () => {
    const { store, db, sender } = await shop();
    clock = new Date("2026-12-04T18:00:00Z"); // Sat 02:00 in Malaysia
    const night = await store.morning().night();
    expect(night).toMatchObject({ ran: true, counts: { short: 2, requests: 2, salesTo: "2026-11-30" } });
    // Nothing asked, ordered or sent.
    const o = db.as(OWNER);
    expect(await o.query(`select 1 from quote_rounds`)).toEqual([]);
    expect(await o.query(`select 1 from supplier_messages`)).toEqual([]);
    expect(await o.query(`select 1 from purchase_orders where status <> 'draft'`)).toEqual([]);
    expect(sender.calls).toHaveLength(0);
    const events = await agentEventsFor(o).list({ from: "2026-12-01T00:00:00Z", to: "2026-12-31T00:00:00Z", kinds: ["planned"] });
    expect(events.map((e) => [e.reason, e.counts])).toEqual([["Based on sales to Mon 30 Nov", { items: night.counts.items, short: 2, requests: 2 }]]);
    // A second cron call the same night does not run again; a run after an upload always does.
    expect((await store.morning().night()).ran).toBe(false);
    expect((await store.morning().night({ trigger: "upload" })).ran).toBe(true);
  });
});

describe("phone alerts from the store", () => {
  it("a new order reaches the Owner without any personal data; a test alert reaches only this phone", async () => {
    const { store, sender, actor } = await shop();
    const order = await store.alerts.newOrder({ kind: "pickup", orderNumber: "SV-1041", items: 2 });
    expect(order.delivered).toBe(1);
    expect(sender.calls.at(-1)!.message).toMatchObject({ title: "New pickup order SV-1041", body: "2 items" });
    const test = await store.alerts.test(actor);
    expect(test.devices).toBe(1);
    expect(store.alerts.publicKey).toBe("BPublicKeyForTheBrowser");
  });
});
