// Ticket real-shop/12 (spec "Delivery options", "Quote abuse", "Payment"; Testing Decisions → Customer shop): the
// quote route makes no outside call without a cart, for a postcode that is not Malaysian, or over its limit (10
// per 10 minutes per device and per IP); courier rates are kept 6 hours per postcode and weight band; Lalamove
// is quoted only inside its city and once the street address is in; every carrier failing leaves pickup only. The
// order is priced from the server's quote: the browser sends an option's key, never a price. HitPay down: the
// order is cancelled at once and the page says to pay in person.
import { describe, expect, test } from "vitest";
import { memoryConnections, MEMORY_WEBHOOK_SECRET, type MemoryScript } from "../../connections/memory.js";
import { OWNER } from "../../db/index.js";
import { onlineCheckoutFor, ownerPaymentsFor, PAYMENT_UNAVAILABLE } from "../index.js";
import { CODE_SECRET, shop } from "./shop.js";

const SHOP = { name: "Bakeware Corner", address: "12, Jalan SS 2/64, 47300 Petaling Jaya", postcode: "47300", lat: 3.1179, lng: 101.6215, phone: "+60300000000" };
const RATES = [{ courier: "J&T Express", service: "J&T Express", serviceId: "jt", price: 7, currency: "MYR", duration: null }, { courier: "Ninja Van", service: "Ninja Van", serviceId: "nv", price: 7.9, currency: "MYR", duration: null }];

async function quoting(script: MemoryScript = {}, options: { live?: boolean; sandbox?: boolean } = {}) {
  const s = await shop();
  const ports = memoryConnections({ rates: RATES, ...script });
  const checkout = onlineCheckoutFor(s.db, { ports, now: s.now, codeSecret: CODE_SECRET, shop: SHOP, currency: "MYR", sandbox: options.sandbox ?? false });
  if (options.live ?? true) {
    const payments = ownerPaymentsFor(s.db.as(OWNER), { payment: ports.payment, now: s.now, currency: "MYR" });
    const test = await payments.startTest("https://shop.example");
    await checkout.webhook({ headers: new Headers({ "x-memory-secret": MEMORY_WEBHOOK_SECRET }), rawBody: JSON.stringify({ requestId: test.requestId, status: "completed", amount: 1, currency: "MYR", paymentId: "t" }) });
    await payments.setLive(true, "test");
    ports.calls.length = 0;
  }
  const outside = () => ports.calls.filter((c) => c.port === "carriers" || c.port === "transport" || c.port === "geocoder" || c.port === "payment");
  return { ...s, ports, checkout, outside };
}

const ADDRESS = "8, Jalan 17/29, Petaling Jaya";
const cartOf = (productId: number, quantity = 1) => ({ items: [{ productId, quantity }], sets: [] });

describe("the quote route", () => {
  test("without a cart, for a postcode that is not Malaysian, or with online payment off: refused with no outside call", async () => {
    const s = await quoting();
    expect(await s.checkout.quotes({ cart: { items: [], sets: [] }, postcode: "46400", address: ADDRESS, device: "d1", ip: "1.1.1.1" })).toEqual({ kind: "refused", reason: "no_cart" });
    // An item that is not on the page counts as no cart.
    expect(await s.checkout.quotes({ cart: cartOf(999_999), postcode: "46400", address: ADDRESS, device: "d1", ip: "1.1.1.1" })).toEqual({ kind: "refused", reason: "no_cart" });
    for (const postcode of ["4640", "99999", "00000", "46400; drop table", ""]) {
      expect(await s.checkout.quotes({ cart: cartOf(s.ids.tin), postcode, address: ADDRESS, device: "d1", ip: "1.1.1.1" })).toEqual({ kind: "refused", reason: "postcode" });
    }
    expect(s.outside()).toEqual([]);
    const off = await quoting({}, { live: false });
    expect(await off.checkout.quotes({ cart: cartOf(off.ids.tin), postcode: "46400", address: ADDRESS, device: "d1", ip: "1.1.1.1" })).toEqual({ kind: "refused", reason: "closed" });
    expect(off.outside()).toEqual([]);
  });

  test("at most 10 quotes per 10 minutes per device and per IP; the 11th makes no outside call", async () => {
    const s = await quoting();
    for (let i = 0; i < 10; i += 1) {
      // A new postcode each time, so the cache does not answer for the carriers.
      expect((await s.checkout.quotes({ cart: cartOf(s.ids.tin), postcode: String(46000 + i), address: null, device: "d1", ip: `10.0.0.${i}` })).kind).toBe("options");
    }
    const before = s.outside().length;
    expect(await s.checkout.quotes({ cart: cartOf(s.ids.tin), postcode: "46100", address: null, device: "d1", ip: "10.0.1.1" })).toEqual({ kind: "refused", reason: "too_many" });
    // Another device on the same IP as 10 asks.
    for (let i = 0; i < 10; i += 1) await s.checkout.quotes({ cart: cartOf(s.ids.tin), postcode: "46400", address: null, device: `e${i}`, ip: "10.9.9.9" });
    expect(await s.checkout.quotes({ cart: cartOf(s.ids.tin), postcode: "46400", address: null, device: "e-new", ip: "10.9.9.9" })).toEqual({ kind: "refused", reason: "too_many" });
    expect(s.outside().length).toBe(before + 1); // the 10 on 46400 asked EasyParcel once, then the cache answered
    s.at("2026-12-07T13:22:01+08:00");
    expect((await s.checkout.quotes({ cart: cartOf(s.ids.tin), postcode: "46100", address: null, device: "d1", ip: "10.0.1.1" })).kind).toBe("options");
  });

  test("courier rates are kept 6 hours per postcode and weight band", async () => {
    const s = await quoting();
    const rates = () => s.ports.calls.filter((c) => c.method === "rates");
    await s.checkout.quotes({ cart: cartOf(s.ids.tin), postcode: "46400", address: null, device: "d1", ip: "1.1.1.1" });
    await s.checkout.quotes({ cart: cartOf(s.ids.board), postcode: "46400", address: null, device: "d2", ip: "1.1.1.2" });
    expect(rates()).toHaveLength(1);
    expect(rates()[0]!.args[0]).toEqual({ fromPostcode: "47300", toPostcode: "46400", weightKg: 1 });
    // 3 tins at 500 g: the 2 kg band, asked separately.
    await s.checkout.quotes({ cart: cartOf(s.ids.tin, 3), postcode: "46400", address: null, device: "d3", ip: "1.1.1.3" });
    expect(rates()).toHaveLength(2);
    s.at("2026-12-07T19:12:01+08:00");
    await s.checkout.quotes({ cart: cartOf(s.ids.tin), postcode: "46400", address: null, device: "d4", ip: "1.1.1.4" });
    expect(rates()).toHaveLength(3);
  });

  test("Lalamove only once the street address is in, only inside the shop's Lalamove city; addresses looked up once", async () => {
    const s = await quoting();
    const noAddress = await s.checkout.quotes({ cart: cartOf(s.ids.tin), postcode: "46400", address: null, device: "d1", ip: "1.1.1.1" });
    expect(noAddress).toMatchObject({ kind: "options", lalamove: "needs_address" });
    expect(s.ports.calls.filter((c) => c.port === "transport" || c.port === "geocoder")).toEqual([]);
    const penang = await s.checkout.quotes({ cart: cartOf(s.ids.tin), postcode: "10050", address: "1, Lebuh Pantai, George Town", device: "d2", ip: "1.1.1.2" });
    expect(penang).toMatchObject({ kind: "options", lalamove: "outside_area" });
    expect(s.ports.calls.filter((c) => c.port === "transport" || c.port === "geocoder")).toEqual([]);
    const withAddress = await s.checkout.quotes({ cart: cartOf(s.ids.tin), postcode: "46400", address: ADDRESS, device: "d3", ip: "1.1.1.3" });
    expect(withAddress).toMatchObject({ kind: "options", lalamove: "quoted" });
    if (withAddress.kind !== "options") throw new Error("options");
    expect(withAddress.options.map((o) => [o.service, o.labels])).toEqual([["MOTORCYCLE", ["fastest"]], ["J&T Express", ["cheapest"]], ["Ninja Van", ["another"]]]);
    expect(s.ports.calls.filter((c) => c.method === "quote").map((c) => (c.args[0] as { serviceType: string }).serviceType).sort()).toEqual(["CAR", "MOTORCYCLE"]);
    await s.checkout.quotes({ cart: cartOf(s.ids.tin), postcode: "46400", address: `  ${ADDRESS.toUpperCase()} `, device: "d4", ip: "1.1.1.4" });
    expect(s.ports.calls.filter((c) => c.method === "geocode")).toHaveLength(1);
  });

  test("every carrier failing leaves pickup only, with 'prices unavailable'", async () => {
    const s = await quoting({ rates: { kind: "failed", reason: "EasyParcel answered 503" }, quote: { kind: "failed", reason: "Lalamove could not be reached" } });
    expect(await s.checkout.quotes({ cart: cartOf(s.ids.tin), postcode: "46400", address: ADDRESS, device: "d1", ip: "1.1.1.1" }))
      .toMatchObject({ kind: "options", options: [], notes: ["prices_unavailable"] });
  });

  test("a cart with butter: EasyParcel is not even asked; Lalamove with the chilled fee", async () => {
    const s = await quoting();
    const answer = await s.checkout.quotes({ cart: cartOf(s.ids.butter), postcode: "46400", address: ADDRESS, device: "d1", ip: "1.1.1.1" });
    expect(s.ports.calls.filter((c) => c.method === "rates")).toEqual([]);
    expect(answer).toMatchObject({ kind: "options", notes: ["chilled_no_courier"] });
    if (answer.kind !== "options") throw new Error("options");
    // Motorcycle and car quoted alike (RM 20, 5 km: 30 minutes); each with the RM 2.00 chilled fee.
    expect(answer.options.map((o) => [o.service, o.chilledFee, o.price, o.chilled])).toEqual([["MOTORCYCLE", 2, 22, true], ["CAR", 2, 22, true]]);
  });
});

describe("ordering on a quote", () => {
  async function quoted(s: Awaited<ReturnType<typeof quoting>>, productId: number, device = "d1") {
    const answer = await s.checkout.quotes({ cart: cartOf(productId), postcode: "46400", address: ADDRESS, device, ip: "1.1.1.1" });
    if (answer.kind !== "options") throw new Error("options");
    return answer.options.find((o) => o.service === "J&T Express") ?? answer.options[0]!;
  }
  const order = (s: Awaited<ReturnType<typeof quoting>>, input: { quoteId: string; productId?: number; device?: string; postcode?: string; quantity?: number }) =>
    s.checkout.placeAndPay({
      cart: cartOf(input.productId ?? s.ids.tin, input.quantity ?? 1), name: "Mei Ling", phone: "016-222 1188", quoteId: input.quoteId,
      postcode: input.postcode ?? "46400", address: ADDRESS, device: input.device ?? "d1", ip: "1.1.1.1", origin: "https://shop.example",
    });

  test("the delivery fee is the server's quote: an unknown option, another browser's, an expired one or another postcode is refused", async () => {
    const s = await quoting();
    const jt = await quoted(s, s.ids.tin);
    await expect(order(s, { quoteId: "x".repeat(24) })).rejects.toThrow(/no longer offered/);
    await expect(order(s, { quoteId: jt.key, device: "someone-else" })).rejects.toThrow(/no longer offered/);
    await expect(order(s, { quoteId: jt.key, postcode: "46410" })).rejects.toThrow(/postcode changed/);
    s.at("2026-12-07T13:27:01+08:00");
    await expect(order(s, { quoteId: jt.key })).rejects.toThrow(/expired/);
    s.at("2026-12-07T13:12:00+08:00");
    const { placed } = await order(s, { quoteId: jt.key });
    expect(placed).toMatchObject({ kind: "delivery", total: 31.9 }); // 24.90 + 7.00
    expect(await s.front.order(placed.token)).toMatchObject({ deliveryFee: 7, delivery: { kind: "courier", carrier: "J&T Express", price: 7, arrives: { kind: "days", min: 2, max: 3 } } });
    // An option is used once.
    await expect(order(s, { quoteId: jt.key })).rejects.toThrow(/no longer offered/);
  });

  test("a cart that became chilled or heavier since the quote is quoted again", async () => {
    const s = await quoting();
    const jt = await quoted(s, s.ids.tin);
    await expect(order(s, { quoteId: jt.key, productId: s.ids.butter })).rejects.toThrow(/cart changed/);
    await expect(order(s, { quoteId: jt.key, quantity: 3 })).rejects.toThrow(/cart changed/);
  });

  test("FPX only from RM 50; the sandbox offers the test card only", async () => {
    const s = await quoting();
    await order(s, { quoteId: (await quoted(s, s.ids.tin)).key });
    await order(s, { quoteId: (await quoted(s, s.ids.tin, "d2")).key, device: "d2", quantity: 2 });
    const asked = s.ports.calls.filter((c) => c.method === "createRequest").map((c) => c.args[0] as { amount: number; paymentMethods: string[] });
    expect(asked.map((a) => [a.amount, a.paymentMethods.includes("fpx")])).toEqual([[31.9, false], [56.8, true]]);
    expect(asked[0]!.paymentMethods).toContain("duitnow");
    const sandbox = await quoting({}, { sandbox: true });
    const q = await sandbox.checkout.quotes({ cart: cartOf(sandbox.ids.tin), postcode: "46400", address: null, device: "d1", ip: "1.1.1.1" });
    if (q.kind !== "options") throw new Error("options");
    await sandbox.checkout.placeAndPay({ cart: cartOf(sandbox.ids.tin), name: "A", phone: "012-345 6789", quoteId: q.options[0]!.key, postcode: "46400", address: ADDRESS, device: "d1", ip: "1.1.1.1", origin: "https://x.example" });
    expect(sandbox.ports.calls.filter((c) => c.method === "createRequest").map((c) => (c.args[0] as { paymentMethods: string[] }).paymentMethods)).toEqual([["card"]]);
  });

  test("HitPay will not make the payment page: the order is cancelled at once and the customer is told to pay in person", async () => {
    const s = await quoting();
    s.ports.payment.createRequest = async () => ({ kind: "failed", reason: "HitPay answered 503" });
    const jt = await quoted(s, s.ids.tin);
    await expect(order(s, { quoteId: jt.key })).rejects.toThrow(PAYMENT_UNAVAILABLE);
    const [o] = await s.owner.query<{ status: string; cancel_reason: string }>(`select status, cancel_reason from online_orders`);
    expect(o).toEqual({ status: "cancelled", cancel_reason: "unpaid" });
    expect(await s.owner.query(`select count(*)::int as n from reservations where released_at is null`)).toEqual([{ n: 0 }]);
  });
});
