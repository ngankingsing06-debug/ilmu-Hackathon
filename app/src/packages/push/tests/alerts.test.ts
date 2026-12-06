// Phone alerts' subscriptions and sending (ticket real-shop/13, ticket 11's new-order alert), through the
// package's entry points with the in-memory push sender: who gets what, gone subscriptions removed, failures
// kept, Staff phones only while enrolled, nothing for Staff in the table, and no personal data in an alert.
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { agentEventsFor } from "../../agent-events/index.js";
import { openDb, OWNER, STAFF, type Db } from "../../db/index.js";
import { openBakery } from "../../day/index.js";
import { mockVision } from "../../vision/mock.js";
import { alertsFor, newOrderAlert } from "../index.js";
import { memoryPushSender } from "../memory.js";
import { standInPushSender } from "../protocol.js";

const AT = "2026-12-07T07:30:00+08:00";
const keys = () => ({ p256dh: Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString("base64url"), auth: randomBytes(16).toString("base64url") });
const sub = (endpoint: string) => ({ endpoint, keys: keys() });
const hello = () => ({ title: "Stockvia", body: "Hello", url: "/" });

async function shop() {
  const db = await openDb();
  const o = db.as(OWNER);
  const user = async (name: string, role: "owner" | "staff") => Number((await o.query<{ id: number }>(`insert into users (name, role) values ($1, $2) returning id`, [name, role]))[0]!.id);
  const device = async (staffUserId: number | null, enrolled: boolean) =>
    Number((await o.query<{ id: number }>(
      `insert into devices (secret_hash, staff_enrolled_at, staff_user_id, created_at) values ($1, $2, $3, now()) returning id`,
      [randomBytes(32).toString("hex"), enrolled ? AT : null, staffUserId],
    ))[0]!.id);
  const owner = await user("Mei", "owner");
  const farid = await user("Farid", "staff");
  const aina = await user("Aina", "staff");
  return { db, owner, farid, aina, ownerPhone: await device(null, false), faridPhone: await device(farid, true), ainaPhone: await device(aina, true), notEnrolled: await device(null, false) };
}

const rows = (db: Db) => db.as(OWNER).query<{ endpoint: string; last_failure: string | null }>(`select endpoint, last_failure from push_subscriptions order by id`);

describe("phone alerts", () => {
  it("the morning line goes to the Owner's phone only; a new order also to enrolled Staff phones", async () => {
    const s = await shop();
    const push = memoryPushSender();
    const alerts = alertsFor(s.db.as(OWNER), push.sender);
    await alerts.subscribe({ userId: s.owner, deviceId: s.ownerPhone, subscription: sub("https://fcm.googleapis.com/fcm/send/owner"), locale: "en", at: AT });
    await alerts.subscribe({ userId: s.farid, deviceId: s.faridPhone, subscription: sub("https://web.push.apple.com/farid"), locale: "ms", at: AT });

    const morning = await alerts.send({ to: "owner", message: hello, at: AT });
    expect(morning).toEqual({ devices: 1, delivered: 1, failed: 0, gone: 0, reasons: [] });
    expect(push.calls.map((c) => c.endpoint)).toEqual(["https://fcm.googleapis.com/fcm/send/owner"]);

    push.calls.length = 0;
    const order = await alerts.send({ to: "owner-and-staff", message: newOrderAlert({ kind: "pickup", orderNumber: "SV-1041", items: 2 }), at: AT });
    expect(order.delivered).toBe(2);
    expect(push.calls.map((c) => [c.endpoint, c.message.title, c.message.body])).toEqual([
      ["https://fcm.googleapis.com/fcm/send/owner", "New pickup order SV-1041", "2 items"],
      ["https://web.push.apple.com/farid", "Pesanan ambil sendiri baharu SV-1041", "2 barang"],
    ]);
    // Logged for the audit trail, with the English text.
    const logged = await agentEventsFor(s.db.as(OWNER)).list({ from: "2026-12-01T00:00:00Z", to: "2026-12-31T00:00:00Z", kinds: ["pushed"] });
    expect(logged.map((e) => [e.reason, e.counts.delivered])).toEqual([["Stockvia: Hello", 1], ["New pickup order SV-1041: 2 items", 2]]);
  });

  it("a Staff phone stops getting alerts once the Owner removes it; an unenrolled phone cannot turn them on", async () => {
    const s = await shop();
    const push = memoryPushSender();
    const alerts = alertsFor(s.db.as(OWNER), push.sender);
    await alerts.subscribe({ userId: s.farid, deviceId: s.faridPhone, subscription: sub("https://web.push.apple.com/farid"), locale: "en", at: AT });
    // Farid's session on Aina's phone, or a phone nobody enrolled: refused.
    await expect(alerts.subscribe({ userId: s.farid, deviceId: s.ainaPhone, subscription: sub("https://web.push.apple.com/x"), locale: "en", at: AT })).rejects.toThrow(/not enrolled/);
    await expect(alerts.subscribe({ userId: s.farid, deviceId: s.notEnrolled, subscription: sub("https://web.push.apple.com/y"), locale: "en", at: AT })).rejects.toThrow(/not enrolled/);
    // The phone handed to Aina (enrolled for her now): Farid's alerts stop there.
    await s.db.as(OWNER).query(`update devices set staff_user_id = $2 where id = $1`, [s.faridPhone, s.aina]);
    expect((await alerts.send({ to: "owner-and-staff", message: hello, at: AT })).devices).toBe(0);
    await s.db.as(OWNER).query(`delete from devices where id = $1`, [s.faridPhone]);
    expect(await rows(s.db)).toEqual([]);
    expect((await alerts.send({ to: "owner-and-staff", message: hello, at: AT })).devices).toBe(0);
  });

  it("the Owner's \"sign out every device\" also ends every alert to their phones", async () => {
    const s = await shop();
    const alerts = alertsFor(s.db.as(OWNER), memoryPushSender().sender);
    await alerts.subscribe({ userId: s.owner, deviceId: s.ownerPhone, subscription: sub("https://fcm.googleapis.com/fcm/send/stolen"), locale: "en", at: AT });
    await openBakery({ db: s.db, vision: mockVision({}), retail: true }).auth.signOutEverywhere({ userId: s.owner });
    expect(await rows(s.db)).toEqual([]);
  });

  it("a subscription the push service calls gone is removed; a failure is kept with its reason", async () => {
    const s = await shop();
    const push = memoryPushSender({ byEndpoint: { "https://fcm.googleapis.com/fcm/send/old": { kind: "gone" }, "https://web.push.apple.com/farid": { kind: "failed", reason: "The push service answered 429" } } });
    const alerts = alertsFor(s.db.as(OWNER), push.sender);
    await alerts.subscribe({ userId: s.owner, deviceId: s.ownerPhone, subscription: sub("https://fcm.googleapis.com/fcm/send/old"), locale: "en", at: AT });
    await alerts.subscribe({ userId: s.farid, deviceId: s.faridPhone, subscription: sub("https://web.push.apple.com/farid"), locale: "en", at: AT });
    const delivery = await alerts.send({ to: "owner-and-staff", message: hello, at: AT });
    expect(delivery).toEqual({ devices: 2, delivered: 0, failed: 1, gone: 1, reasons: ["The push service answered 429"] });
    expect(await rows(s.db)).toEqual([{ endpoint: "https://web.push.apple.com/farid", last_failure: "The push service answered 429" }]);
    expect(await alerts.isOn({ deviceId: s.ownerPhone })).toBe(false);
  });

  it("turning alerts on again on a device replaces its subscription; off removes it", async () => {
    const s = await shop();
    const alerts = alertsFor(s.db.as(OWNER), memoryPushSender().sender);
    await alerts.subscribe({ userId: s.owner, deviceId: s.ownerPhone, subscription: sub("https://fcm.googleapis.com/fcm/send/a"), locale: "en", at: AT });
    await alerts.subscribe({ userId: s.owner, deviceId: s.ownerPhone, subscription: sub("https://fcm.googleapis.com/fcm/send/b"), locale: "zh", at: AT });
    expect((await rows(s.db)).map((r) => r.endpoint)).toEqual(["https://fcm.googleapis.com/fcm/send/b"]);
    await alerts.unsubscribe({ deviceId: s.ownerPhone });
    expect(await rows(s.db)).toEqual([]);
  });

  it("accepts only browsers' push services and valid keys", async () => {
    const s = await shop();
    const alerts = alertsFor(s.db.as(OWNER), memoryPushSender().sender);
    const on = (subscription: unknown) => alerts.subscribe({ userId: s.owner, deviceId: s.ownerPhone, subscription, locale: "en", at: AT });
    for (const endpoint of ["http://fcm.googleapis.com/x", "https://169.254.169.254/latest", "https://localhost/x", "https://fcm.googleapis.com.evil.example/x", "not a url"]) {
      await expect(on(sub(endpoint))).rejects.toThrow(/push service/);
    }
    await expect(on({ endpoint: "https://fcm.googleapis.com/fcm/send/a", keys: { p256dh: "AAAA", auth: "AAAA" } })).rejects.toThrow(/keys/);
    await expect(on(null)).rejects.toThrow();
    expect(await rows(s.db)).toEqual([]);
  });

  it("without VAPID keys nothing can be turned on", async () => {
    const s = await shop();
    const alerts = alertsFor(s.db.as(OWNER), standInPushSender());
    expect(alerts.configured).toBe(false);
    await expect(alerts.subscribe({ userId: s.owner, deviceId: s.ownerPhone, subscription: sub("https://fcm.googleapis.com/fcm/send/a"), locale: "en", at: AT })).rejects.toThrow(/not set up/);
  });

  it("Staff can read and change nothing in the table, and their desk cannot send", async () => {
    const s = await shop();
    await expect(s.db.as(STAFF).query(`select * from push_subscriptions`)).rejects.toThrow(/permission denied/);
    await expect(s.db.as(STAFF).query(`select * from job_runs`)).rejects.toThrow(/permission denied/);
    await expect(alertsFor(s.db.as(STAFF), memoryPushSender().sender).send({ to: "owner", message: hello, at: AT })).rejects.toThrow(/Owner/);
  });
});

describe("the new-order alert", () => {
  it("carries the order's kind, number and count, and refuses anything that could be a name, phone or address", () => {
    expect(newOrderAlert({ kind: "door", orderNumber: "SV-1047", items: 1 })("en")).toEqual({ title: "New pay-at-door order SV-1047", body: "1 item", url: "/", tag: "order-SV-1047" });
    expect(newOrderAlert({ kind: "pickup", orderNumber: "SV-1041", items: 2 })("zh").title).toBe("新自取订单 SV-1041");
    expect(() => newOrderAlert({ kind: "pickup", orderNumber: "SV-1041 Mei Ling 016-222 1188", items: 2 })).toThrow(/SV-1041/);
    expect(() => newOrderAlert({ kind: "pickup", orderNumber: "8, Jalan 17/29", items: 2 })).toThrow();
    expect(() => newOrderAlert({ kind: "pickup", orderNumber: "SV-1", items: 0 })).toThrow(/items/);
    expect(() => newOrderAlert({ kind: "x" as "pickup", orderNumber: "SV-1", items: 1 })).toThrow();
  });
});
