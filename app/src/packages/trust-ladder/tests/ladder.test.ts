// The trust ladder (ticket real-shop/19, ADR-0014): per Supplier, readings the Owner confirmed unchanged in a row;
// one "read wrong" resets it; after 5 the Owner may allow the Supplier, only one Stockvia reaches by itself.
import { describe, expect, it } from "vitest";
import { agentEventsFor } from "../../agent-events/index.js";
import { openDb, OWNER, STAFF } from "../../db/index.js";
import { deliveryVerdict, mayOrderAlone, roundClosed, trustLadderFor, weekOf } from "../index.js";

const NOW = "2026-12-07T09:00:00+08:00";

async function shop(options: { whatsappBusiness?: boolean } = {}) {
  const db = await openDb();
  const o = db.as(OWNER);
  const [b] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp) values ('Supplier B', '60111000002') returning id`);
  const [c] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp) values ('Supplier C', '60111000003') returning id`);
  // B tapped the shop's Telegram link; C gets messages the Owner sends from WhatsApp.
  await o.query(`insert into supplier_chats (supplier_id, chat_id, tapped_by, bound_at) values ($1, '42', 'Ah Seng', $2)`, [b!.id, NOW]);
  const ladder = trustLadderFor(o, { now: () => NOW, whatsappBusiness: options.whatsappBusiness });
  return { db, ladder, b: Number(b!.id), c: Number(c!.id) };
}

const confirmFive = async (ladder: ReturnType<typeof trustLadderFor>, supplierId: number, times = 5) => {
  for (let i = 0; i < times; i++) await ladder.confirmed(supplierId, { reason: "Yes to their reading", by: "person" });
};

describe("the count of readings in a row", () => {
  it("5 confirmed readings enable promotion; below 5 it is refused", async () => {
    const { ladder, b } = await shop();
    await confirmFive(ladder, b, 4);
    expect(await ladder.standing(b)).toMatchObject({ inARow: 4, canAllow: false, allowed: false, channel: "telegram" });
    await expect(ladder.allow(b)).rejects.toThrow("4 of 5");
    await confirmFive(ladder, b, 1);
    expect(await ladder.standing(b)).toMatchObject({ inARow: 5, canAllow: true });
    await ladder.allow(b);
    expect(await ladder.standing(b)).toMatchObject({ allowed: true, canAllow: false, nextYesCheckIn: 5 });
  });

  it("one correction resets to 0 and takes the permission away; the reason is kept", async () => {
    const { db, ladder, b } = await shop();
    await confirmFive(ladder, b, 7);
    await ladder.allow(b);
    await ladder.readWrong(b, { reason: "Cocoa 1 kg read wrong: RM 25.00, was RM 52.00" });
    expect(await ladder.standing(b)).toMatchObject({ inARow: 0, allowed: false, canAllow: false, lastReset: { reason: "Cocoa 1 kg read wrong: RM 25.00, was RM 52.00" } });
    const kinds = (await agentEventsFor(db.as(OWNER)).list({ from: "2026-12-01T00:00:00Z", to: "2026-12-31T00:00:00Z" })).map((e) => e.kind);
    expect(kinds.filter((k) => k === "confirmed")).toHaveLength(7);
    expect(kinds).toContain("corrected");
  });

  it("Stop keeps the count; the Supplier can be allowed again with one tap", async () => {
    const { ladder, b } = await shop();
    await confirmFive(ladder, b, 6);
    await ladder.allow(b);
    await ladder.stop(b);
    expect(await ladder.standing(b)).toMatchObject({ inARow: 6, allowed: false, canAllow: true });
  });

  it("only a Supplier on a channel Stockvia sends on itself can be allowed", async () => {
    const { ladder, c } = await shop();
    await confirmFive(ladder, c, 5);
    expect(await ladder.standing(c)).toMatchObject({ inARow: 5, channel: "manual", canAllow: false });
    await expect(ladder.allow(c)).rejects.toThrow("messages you send yourself");
    // With WhatsApp Business connected, a Supplier with a WhatsApp number is reached by Stockvia itself.
    const withBusiness = await shop({ whatsappBusiness: true });
    await confirmFive(withBusiness.ladder, withBusiness.c, 5);
    expect(await withBusiness.ladder.standing(withBusiness.c)).toMatchObject({ channel: "whatsapp_business", canAllow: true });
  });

  it("is the Owner's: Staff can read none of it", async () => {
    const { db } = await shop();
    for (const table of ["supplier_trust", "delivery_checks"]) await expect(db.as(STAFF).query(`select * from ${table}`)).rejects.toThrow(/permission denied/);
    await expect(db.as(OWNER).query(`delete from delivery_checks`)).rejects.toThrow(/permission denied/);
  });

  it("the weekly total starts at RM 1,500 and the Owner may change it", async () => {
    const { ladder } = await shop();
    expect(await ladder.week()).toEqual({ monday: "2026-12-07", spent: 0, cap: 1500, orders: 0 });
    await ladder.setWeeklyCap(900);
    expect((await ladder.week()).cap).toBe(900);
    await expect(ladder.setWeeklyCap(0)).rejects.toThrow("weekly total");
  });
});

describe("ordering without the Yes: the rules", () => {
  const base = {
    supplier: "Supplier B", allowed: true, channel: "telegram" as const, automatic: true, held: false, roundClosed: true, best: true,
    total: 239.2, maxOrderTotal: 600, weekSpent: 0, weeklyCap: 1500, ordersSinceYes: 0,
  };
  it("goes only when every rule holds", () => {
    expect(mayOrderAlone(base)).toEqual({ go: true });
    expect(mayOrderAlone({ ...base, allowed: false })).toMatchObject({ go: false, wait: "owner", kind: "not_allowed" });
    expect(mayOrderAlone({ ...base, channel: "manual" })).toMatchObject({ go: false, wait: "owner", kind: "channel" });
    expect(mayOrderAlone({ ...base, automatic: false })).toMatchObject({ go: false, wait: "owner", kind: "stopped" });
    expect(mayOrderAlone({ ...base, held: true })).toMatchObject({ go: false, wait: "owner", kind: "held_line" });
    expect(mayOrderAlone({ ...base, roundClosed: false })).toMatchObject({ go: false, wait: "later", kind: "round_open" });
    expect(mayOrderAlone({ ...base, best: false })).toMatchObject({ go: false, wait: "owner", kind: "not_best" });
    expect(mayOrderAlone({ ...base, maxOrderTotal: null })).toMatchObject({ go: false, wait: "owner", kind: "no_order_limit" });
  });

  it("over the limit for one order, or over the week's total, it is held for 'Yes, order anyway'", () => {
    expect(mayOrderAlone({ ...base, total: 687 })).toMatchObject({ go: false, wait: "hold", kind: "order_limit", reason: "The order comes to RM 687.00, over your limit of RM 600.00 for one order" });
    expect(mayOrderAlone({ ...base, total: 600 })).toEqual({ go: true });
    expect(mayOrderAlone({ ...base, weekSpent: 1300 })).toMatchObject({ go: false, wait: "hold", kind: "weekly_limit" });
    expect(mayOrderAlone({ ...base, weekSpent: 1260.8 })).toEqual({ go: true });
  });

  it("every 5th order asks the Yes", () => {
    expect(mayOrderAlone({ ...base, ordersSinceYes: 3 })).toEqual({ go: true });
    expect(mayOrderAlone({ ...base, ordersSinceYes: 4 })).toMatchObject({ go: false, wait: "hold", kind: "yes_check" });
  });

  it("a round closes when all asked replied, or 12 hours after asking", () => {
    const openedAt = "2026-12-06T16:00:00+08:00";
    expect(roundClosed({ openedAt, now: "2026-12-06T17:00:00+08:00", stillWaiting: 0 })).toBe(true);
    expect(roundClosed({ openedAt, now: "2026-12-07T03:59:00+08:00", stillWaiting: 1 })).toBe(false);
    expect(roundClosed({ openedAt, now: "2026-12-07T04:00:00+08:00", stillWaiting: 1 })).toBe(true);
  });

  it("the week runs Monday to Sunday in Malaysia", () => {
    expect(weekOf("2026-12-13T23:59:00+08:00").monday).toBe("2026-12-07");
    expect(weekOf("2026-12-14T00:00:00+08:00").monday).toBe("2026-12-14");
  });
});

describe("the delivery check: what they wrote (W), what Stockvia ordered (R), the delivery note (D)", () => {
  const line = { orderedQuantity: 8, arrivedQuantity: 8 };
  it("D = W ≠ R pre-selects 'Stockvia read it wrong'", () => {
    expect(deliveryVerdict({ ...line, written: 17.8, ordered: 17.3, delivered: 17.8 })).toBe("read_wrong");
  });
  it("R = W ≠ D pre-selects 'they changed it or sent less'", () => {
    expect(deliveryVerdict({ ...line, written: 17.3, ordered: 17.3, delivered: 17.8 })).toBe("changed");
    expect(deliveryVerdict({ ...line, arrivedQuantity: 6, written: 17.3, ordered: 17.3, delivered: 17.3 })).toBe("changed");
  });
  it("D = R counts one more", () => {
    expect(deliveryVerdict({ ...line, written: 16.8, ordered: 16.8, delivered: 16.8 })).toBe("matched");
    expect(deliveryVerdict({ ...line, written: null, ordered: 16.8, delivered: 16.8 })).toBe("matched");
  });
  it("all three differ, or the words give no price: the Owner decides", () => {
    expect(deliveryVerdict({ ...line, written: 18, ordered: 17.3, delivered: 17.8 })).toBeNull();
    expect(deliveryVerdict({ ...line, written: null, ordered: 17.3, delivered: 17.8 })).toBeNull();
  });
});
