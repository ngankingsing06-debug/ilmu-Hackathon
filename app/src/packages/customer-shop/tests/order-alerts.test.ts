// Customer order alerts (grilling-log Q56, migration 0043): opt-in per order, through the order's token only;
// sent by the Owner's desk when Staff set the order aside or send it out; no personal data in an alert.
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { CUSTOMER_WEB, OWNER } from "../../db/index.js";
import { customerAlertsFor, customerOrderAlert, parsePushSubscription } from "../../push/index.js";
import { memoryPushSender } from "../../push/memory.js";
import { shop } from "./shop.js";

const AT = "2026-12-07T13:20:00+08:00";
const browser = (endpoint: string) => parsePushSubscription({
  endpoint,
  keys: { p256dh: Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString("base64url"), auth: randomBytes(16).toString("base64url") },
});

describe("customer order alerts", () => {
  it("are off until the customer turns them on, by the order's token only", async () => {
    const s = await shop();
    const placed = await s.pickup([{ productId: s.ids.tin, quantity: 1 }]);
    const phone = browser("https://fcm.googleapis.com/fcm/send/aisyah");
    expect(await s.front.alerts(placed.token, "state", phone, "en")).toBe(false);
    expect(await s.front.alerts(placed.token, "on", phone, "ms")).toBe(true);
    expect(await s.front.alerts(placed.token, "state", phone, "en")).toBe(true);
    // Another order's token, or a made-up one, cannot see or change it.
    const other = await s.pickup([{ productId: s.ids.board, quantity: 1 }]);
    expect(await s.front.alerts(other.token, "state", phone, "en")).toBe(false);
    await expect(s.front.alerts("x".repeat(43), "on", phone, "en")).rejects.toThrow(/not found/);
    expect(await s.front.alerts(placed.token, "off", phone, "en")).toBe(false);
    expect(await s.front.alerts(placed.token, "state", phone, "en")).toBe(false);
  });

  it("the customer's role cannot read the table; the database refuses an address that is not a push service", async () => {
    const s = await shop();
    const placed = await s.pickup([{ productId: s.ids.tin, quantity: 1 }]);
    await expect(s.db.as(CUSTOMER_WEB).query(`select * from customer_order_alerts`)).rejects.toThrow();
    await expect(s.db.as(CUSTOMER_WEB).query(`select web_order_alerts($1::timestamptz, encode(sha256($2::bytea), 'hex'), 'on', 'https://169.254.169.254/latest', $3, $4, 'en')`,
      [AT, placed.token, "A".repeat(87), "B".repeat(22)])).rejects.toThrow();
    expect(() => browser("https://169.254.169.254/latest")).toThrow(/push service/);
  });

  it("at most 3 phones per order; none after the order is finished", async () => {
    const s = await shop();
    const placed = await s.pickup([{ productId: s.ids.tin, quantity: 1 }]);
    for (const n of [1, 2, 3]) await s.front.alerts(placed.token, "on", browser(`https://fcm.googleapis.com/fcm/send/p${n}`), "en");
    await expect(s.front.alerts(placed.token, "on", browser("https://fcm.googleapis.com/fcm/send/p4"), "en")).rejects.toThrow(/3 phones/);
    // The same phone again is not a fourth.
    expect(await s.front.alerts(placed.token, "on", browser("https://fcm.googleapis.com/fcm/send/p1"), "en")).toBe(true);
    await s.front.cancel(placed.token);
    await expect(s.front.alerts(placed.token, "on", browser("https://fcm.googleapis.com/fcm/send/p5"), "en")).rejects.toThrow(/finished/);
  });

  it("go to that order's phones only, each in its language, with no name, phone, address or price", async () => {
    const s = await shop();
    const placed = await s.pickup([{ productId: s.ids.tin, quantity: 2 }], { name: "Aisyah Rahman", phone: "012-999 8888" });
    const other = await s.pickup([{ productId: s.ids.board, quantity: 1 }]);
    await s.front.alerts(placed.token, "on", browser("https://fcm.googleapis.com/fcm/send/aisyah"), "ms");
    await s.front.alerts(placed.token, "on", browser("https://web.push.apple.com/aisyah-ipad"), "zh");
    await s.front.alerts(other.token, "on", browser("https://fcm.googleapis.com/fcm/send/someone-else"), "en");
    const push = memoryPushSender({ byEndpoint: { "https://web.push.apple.com/aisyah-ipad": { kind: "gone" } } });
    const sent = await customerAlertsFor(s.db.as(OWNER), push.sender).send({ orderNumber: placed.orderNumber, message: customerOrderAlert({ kind: "ready", orderNumber: placed.orderNumber }), at: AT });
    expect(sent).toMatchObject({ devices: 2, delivered: 1, gone: 1 });
    expect(push.calls.map((c) => c.endpoint)).toEqual(["https://fcm.googleapis.com/fcm/send/aisyah", "https://web.push.apple.com/aisyah-ipad"]);
    expect(push.calls[0]!.message).toEqual({ title: `Pesanan ${placed.orderNumber} sudah siap`, body: "Barang anda sudah diasingkan. Tunjukkan kod ambilan di kaunter.", url: "/shop/order", tag: `my-order-${placed.orderNumber}` });
    const text = JSON.stringify(push.calls.map((c) => c.message));
    for (const secret of ["Aisyah", "012", "Jalan", "RM", "49.8", placed.token]) expect(text).not.toContain(secret);
    // The gone browser is removed; the other order's browser was not touched.
    const left = await s.db.as(OWNER).query<{ endpoint: string }>(`select endpoint from customer_order_alerts order by id`);
    expect(left.map((r) => r.endpoint)).toEqual(["https://fcm.googleapis.com/fcm/send/aisyah", "https://fcm.googleapis.com/fcm/send/someone-else"]);
  });

  it("a finished order's browsers are forgotten at the next send", async () => {
    const s = await shop();
    const done = await s.pickup([{ productId: s.ids.tin, quantity: 1 }]);
    await s.front.alerts(done.token, "on", browser("https://fcm.googleapis.com/fcm/send/done"), "en");
    await s.front.cancel(done.token);
    const push = memoryPushSender();
    const sent = await customerAlertsFor(s.db.as(OWNER), push.sender).send({ orderNumber: done.orderNumber, message: customerOrderAlert({ kind: "ready", orderNumber: done.orderNumber }), at: AT });
    expect(sent.devices).toBe(0);
    expect(await s.db.as(OWNER).query(`select 1 from customer_order_alerts`)).toEqual([]);
  });

  it("the alert's words: an order number and ready or on its way, nothing else", () => {
    expect(customerOrderAlert({ kind: "on_the_way", orderNumber: "SV-1041" })("en")).toEqual({ title: "Order SV-1041 is on its way", body: "Open My order to follow it.", url: "/shop/order", tag: "my-order-SV-1041" });
    expect(customerOrderAlert({ kind: "ready", orderNumber: "SV-1041" })("zh").title).toBe("订单 SV-1041 已备好");
    expect(() => customerOrderAlert({ kind: "ready", orderNumber: "Aisyah" })).toThrow(/SV-1041/);
  });
});
