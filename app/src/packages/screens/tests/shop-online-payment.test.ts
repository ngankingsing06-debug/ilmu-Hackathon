// Ticket real-shop/12 at the store seam: with online payment on, a customer chooses a delivery option and pays on
// HitPay's page; HitPay's notification marks the order paid; Staff see it to pack, and packing a Lalamove order
// books the rider as the Owner's desk (a rider dearer than quoted is held for the Owner); the paid order reaches
// the phones as a push with no personal data; every HitPay step is in the log; and no model is called anywhere
// in checkout (the reader here fails the test if it is touched).
import { randomBytes } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { memoryConnections, MEMORY_WEBHOOK_SECRET } from "../../connections/memory.js";
import { openBakery } from "../../day/index.js";
import { OWNER, openDb } from "../../db/index.js";
import { memoryPushSender } from "../../push/memory.js";
import { mockVision } from "../../vision/mock.js";
import { openShopStore } from "../shop.js";

const ENV = {
  STOCKVIA_SHOP_NAME: "Bakeware Corner", VAPID_PUBLIC_KEY: "BPublicKeyForTheBrowser", STOCKVIA_SHOP_URL: "https://bakeware.example/",
  STOCKVIA_SHOP_ADDRESS: "12, Jalan SS 2/64, 47300 Petaling Jaya", STOCKVIA_SHOP_LAT: "3.1179", STOCKVIA_SHOP_LNG: "101.6215", STOCKVIA_SHOP_PHONE: "+60300000000",
};
const hook = (event: Record<string, unknown>) => ({ headers: new Headers({ "x-memory-secret": MEMORY_WEBHOOK_SECRET }), rawBody: JSON.stringify(event) });

// Nothing in checkout may reach the network on its own: every outside service is a port here.
beforeEach(() => {
  vi.stubGlobal("fetch", async (url: string) => {
    throw new Error(`no network in this test: ${url}`);
  });
});
afterEach(() => vi.unstubAllGlobals());

async function shop() {
  let clock = new Date("2026-12-07T05:12:00Z"); // Mon 1:12 pm in Malaysia
  const db = await openDb();
  const bakery = openBakery({ db, vision: mockVision({}), retail: true });
  const add = async (name: string, category: string, price: number) =>
    bakery.catalog(OWNER).addProduct({ name, category, unit: "pcs", packSize: 1, sellingPrice: price, stockStartedOn: "2026-12-06" });
  const tin = await add("8in round tin", "Tins & moulds", 24.9);
  const butter = await add("Butter 250 g", "Butter & dairy", 9.9);
  for (const item of [tin, butter]) {
    await bakery.stock(OWNER).record({ ingredientId: item.stockItemId, quantity: 40, kind: "received", occurredAt: "2026-12-05T20:00:00+08:00", expiryDate: "2027-12-31" });
  }
  const o = db.as(OWNER);
  const [owner] = await o.query<{ id: number }>(`insert into users (name, role) values ('Mei', 'owner') returning id`);
  const [phone] = await o.query<{ id: number }>(`insert into devices (secret_hash, created_at) values ($1, now()) returning id`, [randomBytes(32).toString("hex")]);
  const ports = memoryConnections({ rates: [{ courier: "J&T Express", service: "J&T Express", serviceId: "jt", price: 7, currency: "MYR", duration: null }] });
  let modelCalls = 0;
  const model = { read: async () => { modelCalls += 1; throw new Error("the model was called"); }, readScreenshot: async () => { modelCalls += 1; throw new Error("the model was called"); } };
  const push = memoryPushSender();
  const store = await openShopStore({
    db, now: () => clock, env: ENV, replyReader: model, push: push.sender,
    payment: ports.payment, carriers: ports.carriers, geocoder: ports.geocoder, transport: ports.transport, hitpayState: "test",
  });
  const keys = { p256dh: Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString("base64url"), auth: randomBytes(16).toString("base64url") };
  await store.alerts.subscribe({ userId: Number(owner!.id), deviceId: Number(phone!.id) }, { endpoint: "https://fcm.googleapis.com/fcm/send/mei", keys }, "en");
  const online = store.online.owner();
  await online.saveSettings({ businessName: "Bakeware Corner Sdn Bhd", registrationNumber: "201901000000", address: ENV.STOCKVIA_SHOP_ADDRESS, phone: "03-0000 0000", lineLimit: 20, doorCallAbove: 150 });
  await online.setHours([1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "09:00", closes: "19:00" })));
  // The Owner's switch: a RM 1.00 test payment first, confirmed by HitPay, then on.
  const payments = store.online.payments();
  await expect(payments.setLive(true)).rejects.toThrow(/test payment/);
  const test = await payments.startTest("https://bakeware.example");
  const testId = new URL(test.url).pathname.slice(1);
  await store.online.hitpayHook(hook({ requestId: testId, status: "completed", amount: 1, currency: "MYR", paymentId: "pay-test", method: "card" }));
  await payments.setLive(true);
  ports.calls.length = 0;
  return { db, store, ports, push, tin, butter, payments, modelCalls: () => modelCalls, at: (t: string) => void (clock = new Date(t)) };
}

async function buy(s: Awaited<ReturnType<typeof shop>>, items: { productId: number; quantity: number }[], pick: (service: string) => boolean) {
  const cart = { items, sets: [] };
  const quoted = await s.store.online.checkout.quotes({ cart, postcode: "46400", address: "8, Jalan 17/29, Petaling Jaya", device: "d1", ip: "198.51.100.1" });
  if (quoted.kind !== "options") throw new Error(quoted.reason);
  const option = quoted.options.find((o) => pick(o.service));
  if (!option) throw new Error(JSON.stringify(quoted));
  const paying = await s.store.online.checkout.placeAndPay({ cart, name: "Mei Ling", phone: "016-222 1188", quoteId: option.key, postcode: "46400", address: "8, Jalan 17/29, Petaling Jaya", device: "d1", ip: "198.51.100.1", origin: "https://bakeware.example" });
  return { ...paying, option };
}

describe("a customer pays online and Staff pack it", () => {
  it("delivery option → HitPay → notification → Staff pack → Lalamove booked; push on paid; no model call", async () => {
    const s = await shop();
    const { placed, requestId, option } = await buy(s, [{ productId: s.tin.productId, quantity: 1 }, { productId: s.butter.productId, quantity: 1 }], (svc) => svc === "MOTORCYCLE");
    // Butter: no courier; the motorcycle with the RM 2.00 chilled fee (memory Lalamove RM 20).
    expect(option).toMatchObject({ kind: "lalamove", chilled: true, price: 22 });
    expect(placed.total).toBe(56.8);
    expect(s.push.calls).toEqual([]); // nothing for Staff until it is paid
    expect(await s.store.online.staff("Farid").orders()).toEqual([]);

    expect(await s.store.online.hitpayHook(hook({ requestId, status: "completed", amount: 56.8, currency: "MYR", paymentId: "pay-1", method: "duitnow" }))).toMatchObject({ ok: true, outcome: "paid" });
    expect(s.push.calls.map((c) => [c.message.title, c.message.body])).toEqual([["New delivery order SV-1041", "2 items"]]);
    expect(JSON.stringify(s.push.calls)).not.toMatch(/Mei Ling|1188|Jalan 17/);

    const staff = s.store.online.staff("Farid");
    const [paid] = await staff.orders();
    expect(paid).toMatchObject({ orderNumber: placed.orderNumber, status: "paid", collect: 0, delivery: { kind: "lalamove", service: "MOTORCYCLE", chilled: true } });
    s.ports.calls.length = 0;
    const packed = await staff.act(placed.orderNumber, "pack", { rungUp: true });
    // Booked at once, as the Owner's desk, on the same points, at no more than the customer paid (RM 20).
    expect(packed).toMatchObject({ status: "packed", riderBooked: true, riderHeld: false });
    expect(s.ports.calls.map((c) => c.method)).toEqual(["quote", "book"]);
    expect(s.ports.calls[1]!.args[0]).toMatchObject({ sender: { name: "Bakeware Corner", phone: "+60300000000" }, recipient: { name: "Mei Ling", phone: "+60162221188" }, remarks: placed.orderNumber });
    await staff.act(placed.orderNumber, "hand_to_carrier", {});
    expect(await s.store.online.front.order(placed.token)).toMatchObject({ status: "handed_over" });

    const kinds = await s.db.as(OWNER).query<{ kind: string; reason: string }>(`select kind, reason from agent_events where kind in ('payment', 'booked') order by id`);
    // The test payment made and confirmed, the order's payment request, its notification, the rider.
    expect(kinds.map((k) => k.kind)).toEqual(["payment", "payment", "payment", "payment", "booked"]);
    expect(kinds[3]!.reason).toBe(`HitPay notification: paid (${placed.orderNumber})`);
    expect(s.modelCalls()).toBe(0);
  });

  it("a rider dearer than the customer paid is held for the Owner, who may book it anyway", async () => {
    const s = await shop();
    const { placed, requestId } = await buy(s, [{ productId: s.tin.productId, quantity: 1 }], (svc) => svc === "MOTORCYCLE");
    await s.store.online.hitpayHook(hook({ requestId, status: "completed", amount: placed.total, currency: "MYR", paymentId: "pay-1", method: "card" }));
    s.ports.transport.quote = async () => ({ kind: "quoted", quotationId: "q9", price: 26, currency: "MYR", expiresAt: "2099-01-01T00:00:00Z", distanceM: 5000, stopIds: ["a", "b"] });
    const packed = await s.store.online.staff("Farid").act(placed.orderNumber, "pack", { rungUp: true });
    expect(packed).toMatchObject({ riderBooked: false, riderHeld: true });
    expect(await s.payments.ridersHeld()).toEqual([{ orderNumber: placed.orderNumber, paid: 20 }]);
    expect(await s.payments.bookRiderAnyway(placed.orderNumber)).toMatchObject({ kind: "booked", price: 26 });
    expect(await s.payments.ridersHeld()).toEqual([]);
  });

  it("the return page's check asks HitPay and marks it paid; a courier order is handed over with its tracking number", async () => {
    const s = await shop();
    const { placed } = await buy(s, [{ productId: s.tin.productId, quantity: 1 }], (svc) => svc === "J&T Express");
    s.ports.payment.status = async (id) => ({ kind: "status", id, status: "completed", amount: 31.9, currency: "MYR", reference: placed.orderNumber, paymentId: "pay-2", method: "fpx" });
    expect(await s.store.online.checkout.check({ token: placed.token, ip: "198.51.100.1" })).toMatchObject({ state: "paid" });
    expect(s.push.calls).toHaveLength(1);
    const staff = s.store.online.staff("Farid");
    expect(await staff.act(placed.orderNumber, "pack", { rungUp: true })).toMatchObject({ status: "packed", riderBooked: false });
    expect(await staff.act(placed.orderNumber, "hand_to_carrier", { tracking: "JT0012345678" })).toMatchObject({ status: "handed_over", tracking: "JT0012345678" });
    expect(await s.store.online.front.order(placed.token)).toMatchObject({ tracking: "JT0012345678", delivery: { kind: "courier", arrives: { kind: "days", min: 2, max: 3 } } });
    expect(s.modelCalls()).toBe(0);
  });

  it("the night clears quotes nobody ordered on, and their drop-off points", async () => {
    const s = await shop();
    await s.store.online.checkout.quotes({ cart: { items: [{ productId: s.tin.productId, quantity: 1 }], sets: [] }, postcode: "46400", address: "8, Jalan 17/29, Petaling Jaya", device: "d9", ip: "198.51.100.9" });
    expect((await s.db.as(OWNER).query(`select 1 from delivery_quotes`)).length).toBeGreaterThan(0);
    s.at("2026-12-07T18:00:00Z");
    await s.store.online.night();
    expect(await s.db.as(OWNER).query(`select 1 from delivery_quotes`)).toEqual([]);
  });
});
