// Ticket real-shop/12 (spec "Payment (HitPay, hosted page; online payment on)"; Testing Decisions → Customer shop;
// ADR-0011): only HitPay, through mark_paid(), marks an order paid, and only rotipilot_payments may run it. A
// signed notification with the right request id, amount and currency marks it paid once; a repeat changes
// nothing; a forged signature, a wrong amount, a wrong currency and an unknown request id are each refused, and
// bad signatures only raise an hourly counter. The return page never marks an order paid; the status check does
// it only through mark_paid. Holds lapse by their timestamp. Paid after the hold lapsed and the item sold: "paid,
// item short", refunded the way the customer paid, and the customer hears of it only after "Refunded".
import { describe, expect, test } from "vitest";
import { memoryConnections, MEMORY_WEBHOOK_SECRET, type MemoryScript } from "../../connections/memory.js";
import { CUSTOMER_WEB, OWNER, PAYMENTS, STAFF } from "../../db/index.js";
import { onlineCheckoutFor, ownerPaymentsFor } from "../index.js";
import { CODE_SECRET, FARID, shop } from "./shop.js";

const SHOP = { name: "Bakeware Corner", address: "12, Jalan SS 2/64, 47300 Petaling Jaya", postcode: "47300", lat: 3.1179, lng: 101.6215, phone: "+60300000000" };
const ORIGIN = "https://shop.example";
const hook = (event: Record<string, unknown>, secret = MEMORY_WEBHOOK_SECRET) =>
  ({ headers: new Headers({ "x-memory-secret": secret }), rawBody: JSON.stringify(event) });

/** The test shop with online payment switched on: HitPay (memory) confirmed the Owner's RM 1.00 test payment. */
async function paying(script: MemoryScript = {}) {
  const s = await shop();
  const ports = memoryConnections({
    rates: [{ courier: "J&T Express", service: "J&T Express", serviceId: "jt", price: 7, currency: "MYR", duration: null }, { courier: "Ninja Van", service: "Ninja Van", serviceId: "nv", price: 7.9, currency: "MYR", duration: null }],
    ...script,
  });
  const checkout = onlineCheckoutFor(s.db, { ports, now: s.now, codeSecret: CODE_SECRET, shop: SHOP, currency: "MYR", sandbox: false });
  const payments = ownerPaymentsFor(s.db.as(OWNER), { payment: ports.payment, now: s.now, currency: "MYR" });
  await expect(payments.setLive(true, "test")).rejects.toThrow(/test payment/i);
  const test = await payments.startTest(ORIGIN);
  expect(test.url).toMatch(/^https:\/\/pay\.memory\//);
  expect(await checkout.webhook(hook({ requestId: test.requestId, status: "completed", amount: 1, currency: "MYR", paymentId: "pay-test", method: "card" }))).toMatchObject({ ok: true, outcome: "test_passed" });
  await payments.setLive(true, "test");
  ports.calls.length = 0;
  let n = 0;
  /** A delivery order from a fresh phone: quoted, placed and sent to HitPay's page (not paid yet). */
  const order = async (items: { productId: number; quantity: number }[], who: { phone?: string; device?: string } = {}) => {
    n += 1;
    const device = who.device ?? `device-${n}`;
    const ip = `198.51.100.${n}`;
    const cart = { items, sets: [] };
    const quoted = await checkout.quotes({ cart, postcode: "46400", address: "8, Jalan 17/29, Petaling Jaya", device, ip });
    if (quoted.kind !== "options") throw new Error(`no options: ${quoted.reason}`);
    // The cheapest option unless only one is offered (a chilled cart: Lalamove only).
    const option = quoted.options.find((o) => o.labels.includes("cheapest")) ?? quoted.options[0]!;
    const { placed, payUrl } = await checkout.placeAndPay({ cart, name: "Mei Ling", phone: who.phone ?? `016-222 ${String(1000 + n)}`, quoteId: option.key, postcode: "46400", address: "8, Jalan 17/29, Petaling Jaya", device, ip, origin: ORIGIN });
    const request = ports.calls.filter((c) => c.method === "createRequest").at(-1)!.args[0] as { amount: number; reference: string; redirectUrl: string };
    const requestId = new URL(payUrl).pathname.slice(1);
    return { placed, payUrl, requestId, option, request, ip };
  };
  return { ...s, ports, checkout, payments, order };
}

describe("switching online payment on", () => {
  test("only after HitPay confirmed the Owner's test payment, and only while HitPay is connected", async () => {
    const s = await shop();
    const ports = memoryConnections();
    const owner = ownerPaymentsFor(s.db.as(OWNER), { payment: ports.payment, now: s.now, currency: "MYR" });
    await expect(owner.setLive(true, "connected")).rejects.toThrow(/test payment/i);
    // Not even by writing the setting directly: the database refuses it without a passed test.
    await expect(s.owner.query(`update shop_settings set online_payment_live = true where id = 1`)).rejects.toThrow();
    await expect(s.owner.query(`update shop_settings set test_payment_passed_at = now() where id = 1`)).rejects.toThrow(/permission denied/);
    const test = await owner.startTest(ORIGIN);
    expect(ports.calls.at(-1)).toMatchObject({ port: "payment", method: "createRequest" });
    expect(ports.calls.at(-1)!.args[0]).toMatchObject({ amount: 1, currency: "MYR", expiresAfterMinutes: 30 });
    const checkout = onlineCheckoutFor(s.db, { ports, now: s.now, codeSecret: CODE_SECRET, shop: SHOP, currency: "MYR", sandbox: false });
    await checkout.webhook(hook({ requestId: test.requestId, status: "completed", amount: 1, currency: "MYR", paymentId: "pay-t1", method: "card" }));
    await expect(owner.setLive(true, "not-yet")).rejects.toThrow(/HitPay/);
    await owner.setLive(true, "connected");
    expect((await s.front.info()).onlinePaymentLive).toBe(true);
    await owner.setLive(false, "not-yet");
    expect((await s.front.info()).onlinePaymentLive).toBe(false);
  });
});

describe("mark_paid: the only path to paid", () => {
  test("a signed notification with the right amount marks the order paid once; the same payment again changes nothing", async () => {
    const s = await paying();
    const { placed, requestId, request } = await s.order([{ productId: s.ids.tin, quantity: 1 }]);
    // RM 24.90 + J&T 7.00 (cheapest; no handling fee set), for 30 minutes, the order number as the reference.
    expect(placed.total).toBe(31.9);
    expect(request).toMatchObject({ amount: 31.9, currency: "MYR", reference: placed.orderNumber, expiresAfterMinutes: 30 });
    // The return address carries a nonce, never the order's token.
    expect(request.redirectUrl).toMatch(/^https:\/\/shop\.example\/shop\/order\?paid=[A-Za-z0-9_-]{20,}$/);
    expect(request.redirectUrl).not.toContain(placed.token);
    expect(await s.front.order(placed.token)).toMatchObject({ status: "awaiting_payment", paidAt: null });

    const paid = { requestId, status: "completed", amount: 31.9, currency: "MYR", paymentId: "pay-1", method: "duitnow" };
    expect(await s.checkout.webhook(hook(paid))).toEqual({ ok: true, outcome: "paid", orderNumber: placed.orderNumber });
    expect(await s.front.order(placed.token)).toMatchObject({ status: "paid", total: 31.9 });
    const before = await s.owner.query(`select * from online_orders where order_number = $1`, [placed.orderNumber]);
    expect(await s.checkout.webhook(hook(paid))).toMatchObject({ ok: true, outcome: "repeat" });
    expect(await s.owner.query(`select * from online_orders where order_number = $1`, [placed.orderNumber])).toEqual(before);
    expect(await s.owner.query(`select outcome from payment_events order by id`)).toEqual([{ outcome: "test_passed" }, { outcome: "paid" }]);
    // HitPay's status answer without a payment id after the webhook: the same payment, nothing changes.
    expect(await s.checkout.webhook(hook({ ...paid, paymentId: null }))).toMatchObject({ ok: true, outcome: "repeat" });
    // A second, different payment on the same request (paid twice): the order stays as it is, held for the Owner.
    expect(await s.checkout.webhook(hook({ ...paid, paymentId: "pay-2" }))).toMatchObject({ ok: true, outcome: "second_payment" });
    expect(await s.owner.query(`select * from online_orders where order_number = $1`, [placed.orderNumber])).toEqual(before);
    expect((await s.payments.problems()).map((p) => p.outcome)).toEqual(["second_payment"]);
    // Paid: its items stay held past the 30 minutes (until the POS import with its "Online" ring-up).
    s.at("2026-12-07T15:00:00+08:00");
    expect(await s.front.order(placed.token)).toMatchObject({ status: "paid" });
    expect(await s.owner.query(`select quantity, expires_at, released_at from reservations r join online_orders o on o.id = r.order_id where o.order_number = $1`, [placed.orderNumber]))
      .toEqual([{ quantity: 1, expires_at: null, released_at: null }]);
  });

  test("a forged signature, a wrong amount, a wrong currency and an unknown request id are each refused", async () => {
    const s = await paying();
    const { placed, requestId } = await s.order([{ productId: s.ids.tin, quantity: 1 }]);
    const right = { requestId, status: "completed", amount: 31.9, currency: "MYR", paymentId: "pay-1", method: "duitnow" };
    expect(await s.checkout.webhook(hook(right, "forged"))).toMatchObject({ ok: false });
    expect(await s.checkout.webhook(hook({ ...right, amount: 1.9 }))).toMatchObject({ ok: true, outcome: "wrong_amount" });
    expect(await s.checkout.webhook(hook({ ...right, amount: 31.91 }))).toMatchObject({ ok: true, outcome: "wrong_amount" });
    expect(await s.checkout.webhook(hook({ ...right, currency: "SGD" }))).toMatchObject({ ok: true, outcome: "wrong_currency" });
    expect(await s.checkout.webhook(hook({ ...right, requestId: "pr-someone-elses" }))).toMatchObject({ ok: true, outcome: "unknown_request" });
    expect(await s.front.order(placed.token)).toMatchObject({ status: "awaiting_payment", paidAt: null });
    // Each mismatch is kept and held for the Owner; the forged one is not a row of its own.
    expect((await s.payments.problems()).map((p) => p.outcome)).toEqual(["wrong_amount", "wrong_amount", "wrong_currency", "unknown_request"]);
    // A notification that is not "completed" changes nothing.
    expect(await s.checkout.webhook(hook({ ...right, status: "failed" }))).toMatchObject({ ok: true, outcome: "ignored" });
    expect(await s.front.order(placed.token)).toMatchObject({ status: "awaiting_payment" });
  });

  test("bad signatures raise this hour's counter, not one row each", async () => {
    const s = await paying();
    const { requestId } = await s.order([{ productId: s.ids.tin, quantity: 1 }]);
    for (let i = 0; i < 3; i += 1) await s.checkout.webhook(hook({ requestId, status: "completed", amount: 31.9, currency: "MYR", paymentId: `x${i}` }, `wrong-${i}`));
    expect(await s.payments.state()).toMatchObject({ badSignaturesThisHour: 3 });
    expect(await s.owner.query(`select count(*)::int as n from payment_events`)).toEqual([{ n: 1 }]); // the test payment only
  });

  test("the Owner, Staff and the customer page cannot set an order's status, nor run mark_paid; only rotipilot_payments can", async () => {
    const s = await paying();
    const { placed, requestId } = await s.order([{ productId: s.ids.tin, quantity: 1 }]);
    for (const actor of [OWNER, STAFF, FARID, CUSTOMER_WEB, PAYMENTS]) {
      await expect(s.db.as(actor).query(`update online_orders set status = 'paid' where order_number = $1`, [placed.orderNumber]), actor.role).rejects.toThrow(/permission denied/);
      await expect(s.db.as(actor).query(`update online_payments set status = 'completed', paid_at = now()`), actor.role).rejects.toThrow(/permission denied/);
    }
    for (const actor of [OWNER, STAFF, CUSTOMER_WEB]) {
      await expect(s.db.as(actor).query(`select mark_paid(now(), $1, 'p', 31.9, 'MYR', 'card', 'webhook')`, [requestId]), actor.role).rejects.toThrow(/permission denied/);
    }
    expect(await s.front.order(placed.token)).toMatchObject({ status: "awaiting_payment" });
    // From the catalog: EXECUTE on mark_paid for rotipilot_payments only; that role runs four functions and reads no table.
    const can = await s.owner.query<{ role: string; ok: boolean }>(
      `select r as role, has_function_privilege(r, 'mark_paid(timestamptz, text, text, numeric, text, text, text)', 'execute') as ok
       from unnest(array['rotipilot_owner', 'rotipilot_staff', 'rotipilot_customer_web', 'rotipilot_payments']) r order by 1`,
    );
    expect(can).toEqual([
      { role: "rotipilot_customer_web", ok: false }, { role: "rotipilot_owner", ok: false }, { role: "rotipilot_payments", ok: true }, { role: "rotipilot_staff", ok: false },
    ]);
    const functions = await s.owner.query<{ name: string }>(
      `select p.proname as name from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('rotipilot_payments', p.oid, 'execute') order by 1`,
    );
    expect(functions.map((f) => f.name)).toEqual(["claim_status_check", "count_bad_signature", "mark_paid", "payment_to_check"]);
    const tables = await s.owner.query(
      `select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'v', 'm', 'p')
         and (has_table_privilege('rotipilot_payments', c.oid, 'select') or has_table_privilege('rotipilot_payments', c.oid, 'insert')
              or has_table_privilege('rotipilot_payments', c.oid, 'update') or has_table_privilege('rotipilot_payments', c.oid, 'delete'))`,
    );
    expect(tables).toEqual([]);
    await s.db.as(PAYMENTS).query(`select mark_paid($1::timestamptz, $2, 'p', 31.9, 'MYR', 'card', 'webhook')`, [s.now(), requestId]);
    expect(await s.front.order(placed.token)).toMatchObject({ status: "paid" });
  });
});

describe("the return page and the status check", () => {
  test("the return address marks nothing; the status check asks HitPay and marks paid only through mark_paid's checks", async () => {
    const s = await paying({ status: { kind: "status", id: "x", status: "pending", amount: null, currency: null, reference: null } });
    const { placed, requestId, request } = await s.order([{ productId: s.ids.tin, quantity: 1 }]);
    const nonce = new URL(request.redirectUrl).searchParams.get("paid")!;
    // HitPay's return carries "status=completed" in the address: nobody reads it. The check asks HitPay.
    expect(await s.checkout.check({ nonce, ip: "198.51.100.200" })).toMatchObject({ state: "pending" });
    expect(s.ports.calls.filter((c) => c.method === "status").map((c) => c.args)).toEqual([[requestId]]);
    expect(await s.front.order(placed.token)).toMatchObject({ status: "awaiting_payment" });
    // At most once every 10 seconds per payment: no second call to HitPay.
    expect(await s.checkout.check({ token: placed.token, ip: "198.51.100.200" })).toMatchObject({ state: "wait" });
    expect(s.ports.calls.filter((c) => c.method === "status")).toHaveLength(1);

    // HitPay says completed, but for another amount: refused, held for the Owner.
    s.at("2026-12-07T13:12:20+08:00");
    const scripted = s.ports as unknown as { payment: { status: (id: string) => Promise<unknown> } };
    scripted.payment.status = async (id) => ({ kind: "status", id, status: "completed", amount: 3.19, currency: "MYR", reference: placed.orderNumber, paymentId: "pay-9", method: "fpx" });
    expect(await s.checkout.check({ token: placed.token, ip: "198.51.100.200" })).toMatchObject({ state: "pending", outcome: "wrong_amount" });
    s.at("2026-12-07T13:12:40+08:00");
    scripted.payment.status = async (id) => ({ kind: "status", id, status: "completed", amount: 31.9, currency: "MYR", reference: placed.orderNumber, paymentId: "pay-9", method: "fpx" });
    expect(await s.checkout.check({ token: placed.token, ip: "198.51.100.200" })).toMatchObject({ state: "paid", outcome: "paid" });
    expect(await s.front.order(placed.token)).toMatchObject({ status: "paid" });
    expect((await s.owner.query<{ source: string; outcome: string }>(`select source, outcome from payment_events where source = 'status' order by id`)))
      .toEqual([{ source: "status", outcome: "wrong_amount" }, { source: "status", outcome: "paid" }]);
  });

  test("an IP that checks too often is refused before HitPay is asked", async () => {
    const s = await paying();
    const orders = [];
    for (let i = 0; i < 4; i += 1) orders.push(await s.order([{ productId: s.ids.board, quantity: 1 }]));
    let asked = 0;
    for (let round = 0; round < 9; round += 1) {
      s.at(new Date(Date.parse("2026-12-07T13:12:00+08:00") + round * 11_000).toISOString());
      for (const o of orders) if ((await s.checkout.check({ token: o.placed.token, ip: "203.0.113.99" })).state !== "wait") asked += 1;
    }
    expect(asked).toBe(30);
    expect(s.ports.calls.filter((c) => c.method === "status")).toHaveLength(30);
  });
});

describe("holds and refunds", () => {
  test("an unpaid order lapses after 30 minutes by its timestamp, with no job running, and its items are free again", async () => {
    const s = await paying();
    await s.stock([{ productId: s.ids.tin, projected: 4, buffer: 2 }]); // 2 to sell online, 1 may be held unpaid
    const { placed } = await s.order([{ productId: s.ids.tin, quantity: 1 }]);
    const band = async () => (await s.front.catalogue()).products.find((p) => p.id === s.ids.tin)!.band;
    expect(await band()).toBe("few");
    s.at("2026-12-07T13:41:59+08:00");
    expect(await s.front.order(placed.token)).toMatchObject({ status: "awaiting_payment" });
    s.at("2026-12-07T13:42:00+08:00");
    expect(await s.front.order(placed.token)).toMatchObject({ status: "cancelled", reason: "unpaid" });
    expect(await s.checkout.payLink(placed.token)).toBeNull();
    expect(await band()).toBe("few");
    // Another customer can hold it now.
    await s.order([{ productId: s.ids.tin, quantity: 1 }]);
  });

  test("paid after the hold lapsed and the item sold: 'paid, item short', refunded by bank transfer for DuitNow, told only after Refunded", async () => {
    const s = await paying();
    await s.stock([{ productId: s.ids.tin, projected: 4, buffer: 2 }, { productId: s.ids.board, projected: 40, buffer: 4 }]);
    const late = await s.order([{ productId: s.ids.tin, quantity: 1 }, { productId: s.ids.board, quantity: 1 }]);
    s.at("2026-12-07T13:50:00+08:00");
    // The tins above the buffer sold at the counter meanwhile.
    await s.stock([{ productId: s.ids.tin, projected: 2, buffer: 2 }, { productId: s.ids.board, projected: 40, buffer: 4 }]);
    const outcome = await s.checkout.webhook(hook({ requestId: late.requestId, status: "completed", amount: late.placed.total, currency: "MYR", paymentId: "pay-late", method: "duitnow" }));
    expect(outcome).toMatchObject({ outcome: "paid_item_short" });
    expect(await s.front.order(late.placed.token)).toMatchObject({ status: "paid", shortNote: "8in round tin", refund: null });
    const [card] = await s.payments.refunds();
    expect(card).toMatchObject({ orderNumber: late.placed.orderNumber, reason: "paid_item_short", amount: 24.9, way: "bank_transfer", method: "duitnow", name: "Mei Ling", item: "8in round tin" });
    expect(card!.phone).toMatch(/^60162221/);
    // Only the board is still held for it.
    expect(await s.owner.query(`select p.name from reservations r join products p on p.id = r.product_id join online_orders o on o.id = r.order_id where o.order_number = $1 and r.released_at is null`, [late.placed.orderNumber]))
      .toEqual([{ name: "8in cake board 5 pcs" }]);
    await s.payments.refund(late.placed.orderNumber, 24.9);
    expect(await s.front.order(late.placed.token)).toMatchObject({ status: "paid", refund: { amount: 24.9, way: "bank_transfer" } });
    expect(await s.payments.refunds()).toEqual([]);
  });

  test("FPX and card are refunded in HitPay's dashboard; a short item marked by Staff is held for the Owner the same way", async () => {
    const s = await paying();
    const o = await s.order([{ productId: s.ids.tin, quantity: 1 }, { productId: s.ids.board, quantity: 2 }]);
    await s.checkout.webhook(hook({ requestId: o.requestId, status: "completed", amount: o.placed.total, currency: "MYR", paymentId: "pay-fpx", method: "fpx" }));
    await s.staff.act(o.placed.orderNumber, "short", { item: "8in cake board 5 pcs" });
    expect(await s.payments.refunds()).toMatchObject([{ orderNumber: o.placed.orderNumber, amount: 13.8, way: "hitpay", method: "fpx", item: "8in cake board 5 pcs" }]);
    expect((await s.front.order(o.placed.token))!.refund).toBeNull();
    // The whole order refunded closes it and frees its items.
    await s.payments.refund(o.placed.orderNumber, o.placed.total);
    expect(await s.front.order(o.placed.token)).toMatchObject({ status: "refunded", refund: { amount: o.placed.total, way: "hitpay" } });
  });
});

describe("Staff and a paid order", () => {
  test("Staff see it to pack, ring it up as Online when packed, and hand it to the carrier; no amount is on it", async () => {
    const s = await paying();
    const o = await s.order([{ productId: s.ids.tin, quantity: 1 }, { productId: s.ids.butter, quantity: 1 }]);
    expect(await s.staff.orders()).toEqual([]); // waiting for payment: not Staff's yet
    await s.checkout.webhook(hook({ requestId: o.requestId, status: "completed", amount: o.placed.total, currency: "MYR", paymentId: "pay-1", method: "duitnow" }));
    const [paid] = await s.staff.orders();
    expect(paid).toMatchObject({ orderNumber: o.placed.orderNumber, kind: "delivery", status: "paid", collect: 0, delivery: { kind: "lalamove", chilled: true } });
    expect(paid!.contact).toMatchObject({ name: "Mei Ling", address: "8, Jalan 17/29, Petaling Jaya", postcode: "46400" });
    await expect(s.staff.act(o.placed.orderNumber, "pack", {})).rejects.toThrow(/Online/);
    const packed = await s.staff.act(o.placed.orderNumber, "pack", { rungUp: true });
    expect(packed).toMatchObject({ status: "packed", tender: "online" });
    const sent = await s.staff.act(o.placed.orderNumber, "hand_to_carrier", { tracking: "" });
    expect(sent.status).toBe("handed_over");
    expect(await s.front.order(o.placed.token)).toMatchObject({ status: "handed_over" });
    expect(await s.staff.orders()).toEqual([]);
  });
});
