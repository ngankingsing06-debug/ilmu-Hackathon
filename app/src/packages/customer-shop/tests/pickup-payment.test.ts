// Online pickup payment (grilling-log Q57, migration 0044): once the shop's HitPay is live, the customer may pay a
// pickup online now instead of at the counter. 30 minutes to pay; only mark_paid (HitPay's signed notification or the
// status check) marks it paid; then it is held until its pickup time, Staff collect nothing and ring it up as
// "Online". Not collected by then: back on the shelf and the whole payment held for the Owner to refund.
import { describe, expect, test } from "vitest";
import { memoryConnections, MEMORY_WEBHOOK_SECRET, type MemoryScript } from "../../connections/memory.js";
import { OWNER } from "../../db/index.js";
import { onlineCheckoutFor, ownerPaymentsFor } from "../index.js";
import { CODE_SECRET, shop } from "./shop.js";

const SHOP = { name: "Bakeware Corner", address: "12, Jalan SS 2/64, 47300 Petaling Jaya", postcode: "47300", lat: 3.1179, lng: 101.6215, phone: "+60300000000" };
const ORIGIN = "https://shop.example";
const hook = (event: Record<string, unknown>) => ({ headers: new Headers({ "x-memory-secret": MEMORY_WEBHOOK_SECRET }), rawBody: JSON.stringify(event) });

async function paying(script: MemoryScript = {}, live = true) {
  const s = await shop();
  const ports = memoryConnections(script.createRequest ? {} : script);
  const checkout = onlineCheckoutFor(s.db, { ports, now: s.now, codeSecret: CODE_SECRET, shop: SHOP, currency: "MYR", sandbox: false });
  const payments = ownerPaymentsFor(s.db.as(OWNER), { payment: ports.payment, now: s.now, currency: "MYR" });
  if (live) {
    const test = await payments.startTest(ORIGIN);
    await checkout.webhook(hook({ requestId: test.requestId, status: "completed", amount: 1, currency: "MYR", paymentId: "pay-test", method: "card" }));
    await payments.setLive(true, "test");
  }
  // A HitPay that will not make the page, from here on (the test payment above went through).
  if (script.createRequest) ports.payment.createRequest = async () => script.createRequest!;
  let n = 0;
  const prepaid = async (items: { productId: number; quantity: number }[]) => {
    n += 1;
    return checkout.pickupAndPay({ cart: { items, sets: [] }, name: "Aisyah", phone: `012-345 ${7000 + n}`, device: `pay-device-${n}`, ip: `198.51.100.${n}`, origin: ORIGIN });
  };
  const pay = (requestId: string, amount: number, paymentId = `pay-${requestId}`) =>
    checkout.webhook(hook({ requestId, status: "completed", amount, currency: "MYR", paymentId, method: "duitnow" }));
  const status = async (number: string) => (await s.owner.query<{ status: string; hold_until: Date; tender: string | null }>(
    `select status, hold_until, tender from online_orders where order_number = $1`, [number]))[0]!;
  return { ...s, ports, checkout, payments, prepaid, pay, status };
}

describe("a pickup paid online (Q57)", () => {
  test("gets 30 minutes to pay, then, paid through mark_paid only, is held until closing with nothing to collect", async () => {
    const s = await paying();
    const { placed, payUrl, requestId } = await s.prepaid([{ productId: s.ids.tin, quantity: 2 }]);
    expect(payUrl).toMatch(/^https:\/\/pay\.memory\//);
    expect(placed).toMatchObject({ kind: "pickup", total: 49.8, holdUntil: "2026-12-07T05:42:00.000Z" }); // 1:12 pm + 30 min
    const asked = s.ports.calls.filter((c) => c.method === "createRequest").at(-1)!.args[0] as { amount: number; reference: string; redirectUrl: string };
    expect(asked).toMatchObject({ amount: 49.8, reference: placed.orderNumber });
    expect(asked.redirectUrl).toMatch(/^https:\/\/shop\.example\/shop\/order\?paid=[A-Za-z0-9_-]+$/);
    expect(asked.redirectUrl).not.toContain(placed.token);
    // Not paid yet: not on Staff's list, nothing to set aside; My order offers Pay now.
    expect(await s.staff.orders()).toEqual([]);
    expect(await s.checkout.payLink(placed.token)).toMatchObject({ url: payUrl });
    expect(await s.front.order(placed.token)).toMatchObject({ kind: "pickup", status: "awaiting_payment", paidOnline: false });

    // A wrong amount is held for the Owner and changes nothing.
    expect(await s.pay(requestId, 1)).toMatchObject({ outcome: "wrong_amount" });
    expect((await s.status(placed.orderNumber)).status).toBe("awaiting_payment");
    expect(await s.pay(requestId, 49.8)).toMatchObject({ outcome: "paid" });
    const paid = await s.status(placed.orderNumber);
    expect(paid).toMatchObject({ status: "paid", tender: "online" });
    expect(paid.hold_until.toISOString()).toBe("2026-12-07T11:00:00.000Z"); // 7 pm closing, as a counter pickup
    expect(await s.front.order(placed.token)).toMatchObject({ status: "paid", paidOnline: true, paidAt: "2026-12-07T05:12:00.000Z" });

    // Staff: on the list with nothing to collect; set aside, then handed over rung up as "Online", no tender asked.
    const [onList] = await s.staff.orders();
    expect(onList).toMatchObject({ orderNumber: placed.orderNumber, kind: "pickup", status: "paid", collect: 0, tender: "online" });
    await expect(s.staff.act(placed.orderNumber, "pack", { rungUp: true })).rejects.toThrow("This order cannot do that now");
    await s.staff.act(placed.orderNumber, "set_aside");
    await expect(s.staff.act(placed.orderNumber, "hand_over", {})).rejects.toThrow(/Online/);
    await s.staff.act(placed.orderNumber, "hand_over", { rungUp: true });
    expect(await s.front.order(placed.token)).toMatchObject({ status: "picked_up", paidOnline: true });
    expect(await s.payments.today("2026-12-07")).toEqual({ orders: 1, total: 49.8 });
  });

  test("not collected by closing: back on the shelf, the whole payment held for the Owner, then shown once refunded", async () => {
    const s = await paying();
    const { placed, requestId } = await s.prepaid([{ productId: s.ids.tin, quantity: 1 }]);
    await s.pay(requestId, 24.9);
    await s.staff.act(placed.orderNumber, "set_aside");
    s.at("2026-12-07T19:05:00+08:00");
    // Before the night job: My order already says not collected; Staff can put the items back at once.
    expect(await s.front.order(placed.token)).toMatchObject({ status: "cancelled", reason: "no_show", paidOnline: true, refund: null });
    const [back] = await s.staff.orders();
    expect(back).toMatchObject({ orderNumber: placed.orderNumber, putBack: true });
    await s.staff.act(placed.orderNumber, "put_back");
    const cards = await s.payments.refunds();
    expect(cards.map((c) => [c.orderNumber, c.reason, c.amount, c.way])).toEqual([[placed.orderNumber, "paid_cancelled", 24.9, "bank_transfer"]]);
    // The items are free again for others.
    const [{ held }] = await s.owner.query<{ held: number }>(`select count(*)::int as held from reservations r join online_orders o on o.id = r.order_id where o.order_number = $1 and r.released_at is null`, [placed.orderNumber]) as [{ held: number }];
    expect(held).toBe(0);
    await s.payments.refund(placed.orderNumber, 24.9);
    expect(await s.payments.refunds()).toEqual([]);
    expect((await s.front.order(placed.token))!.refund).toMatchObject({ amount: 24.9 });
  });

  test("the night job closes it too, once, with the refund held", async () => {
    const s = await paying();
    const { placed, requestId } = await s.prepaid([{ productId: s.ids.board, quantity: 1 }]);
    await s.pay(requestId, 6.9);
    s.at("2026-12-07T23:00:00+08:00");
    expect(await s.online.nightCleanup(s.now())).toMatchObject({ closed: 1 });
    expect(await s.online.nightCleanup(s.now())).toMatchObject({ closed: 0 });
    expect((await s.payments.refunds()).map((c) => c.amount)).toEqual([6.9]);
  });

  test("not paid within 30 minutes: released, nothing charged, and nothing left for Staff to set aside", async () => {
    const s = await paying();
    const { placed } = await s.prepaid([{ productId: s.ids.tin, quantity: 1 }]);
    await expect(s.prepaid([{ productId: s.ids.tin, quantity: 1 }])).resolves.toBeTruthy(); // the unpaid one does not block another
    s.at("2026-12-07T13:43:00+08:00");
    expect(await s.front.order(placed.token)).toMatchObject({ status: "cancelled", reason: "unpaid" });
    expect(await s.checkout.payLink(placed.token)).toBeNull();
    await expect(s.staff.act(placed.orderNumber, "set_aside")).rejects.toThrow();
  });

  test("only while online payment is live; a HitPay that will not make the page leaves no unpaid hold (the pickup is cancelled at once)", async () => {
    const closed = await paying({}, false);
    await expect(closed.prepaid([{ productId: closed.ids.tin, quantity: 1 }])).rejects.toThrow(/not open yet/);
    expect(await closed.owner.query(`select 1 from online_orders`)).toEqual([]);
    // Not even by calling the database function for a counter pickup.
    const counter = await closed.pickup([{ productId: closed.ids.tin, quantity: 1 }]);
    await expect(closed.db.as(OWNER).query(`select 1`)).resolves.toBeTruthy();
    await expect(closed.front.order(counter.token)).resolves.toMatchObject({ status: "awaiting_payment_at_pickup" });

    const down = await paying({ createRequest: { kind: "failed", reason: "HitPay is down" } });
    await expect(down.prepaid([{ productId: down.ids.tin, quantity: 1 }])).rejects.toThrow(/pay at the counter/);
    expect((await down.owner.query<{ status: string; cancel_reason: string }>(`select status, cancel_reason from online_orders`))).toEqual([{ status: "cancelled", cancel_reason: "unpaid" }]);
  });

  test("a delivery paid online still cannot be set aside or handed over as a pickup", async () => {
    const s = await paying({ rates: [{ courier: "J&T Express", service: "J&T Express", serviceId: "jt", price: 7, currency: "MYR", duration: null }] });
    const cart = { items: [{ productId: s.ids.board, quantity: 1 }], sets: [] };
    const quoted = await s.checkout.quotes({ cart, postcode: "46400", address: "8, Jalan 17/29, Petaling Jaya", device: "dd", ip: "198.51.100.200" });
    if (quoted.kind !== "options") throw new Error("no options");
    const { placed, requestId } = await s.checkout.placeAndPay({ cart, name: "Mei Ling", phone: "016-222 1001", quoteId: quoted.options[0]!.key, postcode: "46400", address: "8, Jalan 17/29, Petaling Jaya", device: "dd", ip: "198.51.100.200", origin: ORIGIN });
    await s.pay(requestId, placed.total);
    await expect(s.staff.act(placed.orderNumber, "set_aside")).rejects.toThrow("This order cannot do that now");
    await expect(s.staff.act(placed.orderNumber, "hand_over", { rungUp: true })).rejects.toThrow("This order cannot do that now");
  });
});

describe("refunds and put-backs a prepaid pickup can need (review r1)", () => {
  test("an item short, then collected: the Owner can still record that item's refund (I-2)", async () => {
    const s = await paying();
    const { placed, requestId } = await s.prepaid([{ productId: s.ids.tin, quantity: 1 }, { productId: s.ids.board, quantity: 1 }]);
    await s.pay(requestId, 31.8);
    await s.staff.act(placed.orderNumber, "short", { item: "8in cake board 5 pcs" });
    expect(await s.front.order(placed.token)).toMatchObject({ status: "paid", shortNote: "8in cake board 5 pcs" });
    await s.staff.act(placed.orderNumber, "set_aside");
    await s.staff.act(placed.orderNumber, "hand_over", { rungUp: true });
    expect((await s.payments.refunds()).map((c) => [c.reason, c.amount])).toEqual([["paid_item_short", 6.9]]);
    await s.payments.refund(placed.orderNumber, 6.9);
    expect(await s.payments.refunds()).toEqual([]);
    expect(await s.front.order(placed.token)).toMatchObject({ status: "picked_up", refund: { amount: 6.9 } });
  });

  test("cancelled on the way to HitPay, then paid anyway: held for the Owner, and the refund can be recorded (I-3)", async () => {
    const s = await paying();
    const { placed, requestId } = await s.prepaid([{ productId: s.ids.tin, quantity: 1 }]);
    await s.front.cancel(placed.token);
    expect(await s.pay(requestId, 24.9)).toMatchObject({ outcome: "paid_cancelled" });
    expect((await s.payments.refunds()).map((c) => [c.orderNumber, c.reason, c.amount])).toEqual([[placed.orderNumber, "paid_cancelled", 24.9]]);
    await s.payments.refund(placed.orderNumber, 24.9);
    expect(await s.payments.refunds()).toEqual([]);
    expect((await s.front.order(placed.token))!.refund).toMatchObject({ amount: 24.9 });
  });

  test("refunded in full after it was set aside: Staff are told to put it back, the customer sees the refund (I-4)", async () => {
    const s = await paying();
    const { placed, requestId } = await s.prepaid([{ productId: s.ids.tin, quantity: 1 }]);
    await s.pay(requestId, 24.9);
    await s.staff.act(placed.orderNumber, "set_aside");
    await s.payments.refund(placed.orderNumber, 24.9);
    expect(await s.front.order(placed.token)).toMatchObject({ status: "refunded", refund: { amount: 24.9 } });
    const [back] = await s.staff.orders();
    expect(back).toMatchObject({ orderNumber: placed.orderNumber, status: "refunded", putBack: true });
    await s.staff.act(placed.orderNumber, "put_back");
    expect(await s.staff.orders()).toEqual([]);
  });

  test("past its pickup time, the refund is on the Owner's list at once, before the night job (I-6)", async () => {
    const s = await paying();
    const { placed, requestId } = await s.prepaid([{ productId: s.ids.tin, quantity: 1 }]);
    await s.pay(requestId, 24.9);
    s.at("2026-12-07T19:01:00+08:00");
    expect((await s.payments.refunds()).map((c) => [c.orderNumber, c.amount])).toEqual([[placed.orderNumber, 24.9]]);
    await s.payments.refund(placed.orderNumber, 24.9);
    expect((await s.front.order(placed.token))!.refund).toMatchObject({ amount: 24.9 });
  });

  test("at most 3 pickups waiting for payment per phone, as for delivery (I-10)", async () => {
    const s = await paying();
    const one = (n: number) => s.checkout.pickupAndPay({ cart: { items: [{ productId: s.ids.mould, quantity: 1 }], sets: [] }, name: "Aisyah", phone: "012-345 9999", device: `same-${n}`, ip: `198.51.100.${150 + n}`, origin: ORIGIN });
    for (const n of [1, 2, 3]) await one(n);
    await expect(one(4)).rejects.toThrow("You have 3 orders waiting for payment");
    // Refused, the fourth pickup is not left behind as a counter pickup either.
    expect((await s.owner.query<{ n: number }>(`select count(*)::int as n from online_orders where status = 'awaiting_payment_at_pickup'`))[0]!.n).toBe(0);
  });
});

describe("refunds after the goods left, and refunds still to come (review r2)", () => {
  test("collected, then refunded in full: nothing to put back, and the goods stay sold (R2-1)", async () => {
    const s = await paying();
    const { placed, requestId } = await s.prepaid([{ productId: s.ids.tin, quantity: 1 }]);
    await s.pay(requestId, 24.9);
    await s.staff.act(placed.orderNumber, "set_aside");
    await s.staff.act(placed.orderNumber, "hand_over", { rungUp: true });
    await s.payments.refund(placed.orderNumber, 24.9);
    expect(await s.front.order(placed.token)).toMatchObject({ status: "refunded", refund: { amount: 24.9 } });
    expect(await s.staff.orders()).toEqual([]);
    const [{ released }] = await s.owner.query<{ released: number }>(`select count(*)::int as released from reservations r join online_orders o on o.id = r.order_id where o.order_number = $1 and r.released_at is not null`, [placed.orderNumber]) as [{ released: number }];
    expect(released).toBe(0);
  });

  test("an item refunded, then not collected: the customer sees what is still to come, the Owner a no-show card (R2-3, R2-4)", async () => {
    const s = await paying();
    const { placed, requestId } = await s.prepaid([{ productId: s.ids.tin, quantity: 1 }, { productId: s.ids.board, quantity: 1 }]);
    await s.pay(requestId, 31.8);
    await s.staff.act(placed.orderNumber, "short", { item: "8in cake board 5 pcs" });
    await s.payments.refund(placed.orderNumber, 6.9);
    s.at("2026-12-07T19:05:00+08:00");
    expect(await s.front.order(placed.token)).toMatchObject({ status: "cancelled", reason: "no_show", refund: { amount: 6.9 }, refundDue: 24.9 });
    expect(await s.payments.refunds()).toMatchObject([{ orderNumber: placed.orderNumber, reason: "paid_cancelled", amount: 24.9, item: null, noShow: true }]);
    await s.payments.refund(placed.orderNumber, 24.9);
    expect(await s.front.order(placed.token)).toMatchObject({ refund: { amount: 31.8 }, refundDue: null });
  });

  test("paid after it was cancelled: the customer is told the payment comes back (R2-5)", async () => {
    const s = await paying();
    const { placed, requestId } = await s.prepaid([{ productId: s.ids.tin, quantity: 1 }]);
    await s.front.cancel(placed.token);
    await s.pay(requestId, 24.9);
    expect(await s.front.order(placed.token)).toMatchObject({ status: "cancelled", refund: null, refundDue: 24.9 });
    expect(await s.payments.refunds()).toMatchObject([{ reason: "paid_cancelled", noShow: false, item: null }]);
  });
});
