// Ticket real-shop/11, slices 3–4 (spec "Testing Decisions → Customer shop"): the Staff "Online" tab (set
// aside, something is short, hand over with the real tender, the amount to collect and nothing else in
// money), the status transition table, the shop's own delivery paid at the door (area, slots, fee, the
// first-order call, the run, paid cash / DuitNow / not home, ring-up on return, the Owner's evening list),
// and customer data that goes 30 days after the order closes.
import { describe, expect, test } from "vitest";
import { OWNER } from "../../db/index.js";
import type { StaffEvent } from "../index.js";
import { shop } from "./shop.js";

describe("a pickup order on the Staff tab", () => {
  test("set aside, the customer is here, rung up with the real tender, handed over", async () => {
    const s = await shop();
    const placed = await s.pickup([{ productId: s.ids.mould, quantity: 20 }, { productId: s.ids.tin, quantity: 1 }], { name: "Aisyah", phone: "012-345 6789" });
    const [order] = await s.staff.orders();
    expect(order).toMatchObject({
      orderNumber: "SV-1041", kind: "pickup", status: "awaiting_payment_at_pickup", collect: 56.9, collectDelivery: 0, setAsideAt: null,
      lines: [{ name: "Tart mould 5 cm", quantity: 20, posKey: null }, { name: "8in round tin", quantity: 1, posKey: null }],
      contact: { name: "Aisyah", phone: "60123456789", postcode: null, address: null },
    });
    // Until Staff tap "Set aside" the customer's page says it is only held in the count.
    expect(await s.front.order(placed.token)).toMatchObject({ setAsideAt: null, setAsideBy: null });
    s.at("2026-12-07T13:20:00+08:00");
    await s.staff.act("SV-1041", "set_aside");
    expect(await s.front.order(placed.token)).toMatchObject({ setAsideAt: "2026-12-07T05:20:00.000Z", setAsideBy: "Farid" });
    // A second tap changes nothing.
    s.at("2026-12-07T13:25:00+08:00");
    expect((await s.staff.act("SV-1041", "set_aside")).setAsideAt).toBe("2026-12-07T05:20:00.000Z");

    // Handover: the tender the customer pays with, and the ring-up ticked, both needed.
    s.at("2026-12-07T15:02:00+08:00");
    await expect(s.staff.act("SV-1041", "hand_over", { rungUp: true })).rejects.toThrow("Choose how the customer paid: cash, DuitNow or card");
    await expect(s.staff.act("SV-1041", "hand_over", { tender: "cash" })).rejects.toThrow("Ring it up in the POS first, with how the customer paid");
    // A cash pickup never uses the "Online" tender, and a door tender is not a counter tender.
    await expect(s.staff.act("SV-1041", "hand_over", { tender: "online" as never, rungUp: true })).rejects.toThrow("Choose how the customer paid");
    await expect(s.staff.act("SV-1041", "hand_over", { tender: "duitnow_at_door", rungUp: true })).rejects.toThrow("Choose how the customer paid");
    const done = await s.staff.act("SV-1041", "hand_over", { tender: "cash", rungUp: true });
    expect(done).toMatchObject({ status: "picked_up", tender: "cash", paidAt: "2026-12-07T07:02:00.000Z", rungUpAt: "2026-12-07T07:02:00.000Z", contact: null });
    expect(await s.front.order(placed.token)).toMatchObject({ status: "picked_up", paidAt: "2026-12-07T07:02:00.000Z" });
    // It leaves the Staff list, and cannot be handed over twice.
    expect(await s.staff.orders()).toEqual([]);
    await expect(s.staff.act("SV-1041", "hand_over", { tender: "cash", rungUp: true })).rejects.toThrow("This order cannot do that now");
    // The items stay held in the count until a POS import contains the ring-up (counted once).
    const held = await s.owner.query<{ quantity: number; expires_at: unknown; released_at: unknown }>(`select quantity, expires_at, released_at from reservations order by quantity desc`);
    expect(held).toEqual([{ quantity: 20, expires_at: null, released_at: null }, { quantity: 1, expires_at: null, released_at: null }]);
  });

  test("'Something is short' names the item on the customer's page at once", async () => {
    const s = await shop();
    const placed = await s.pickup([{ productId: s.ids.mould, quantity: 20 }, { productId: s.ids.tin, quantity: 1 }]);
    await expect(s.staff.act("SV-1041", "short", { item: "Flour" })).rejects.toThrow("Choose the item that is short");
    await s.staff.act("SV-1041", "short", { item: "8in round tin" });
    expect(await s.front.order(placed.token)).toMatchObject({ status: "awaiting_payment_at_pickup", shortNote: "8in round tin" });
  });

  test("the only amount Staff get is the amount to collect: no price, cost, revenue or margin in the shape", async () => {
    const s = await shop();
    await s.pickup([{ productId: s.ids.mould, quantity: 20 }]);
    await s.door([{ productId: s.ids.tin, quantity: 2 }]);
    const orders = await s.staff.orders();
    expect(orders.map((o) => [o.orderNumber, o.collect, o.collectDelivery])).toEqual([["SV-1041", 32, 0], ["SV-1042", 57.8, 8]]);
    const keys = new Set<string>();
    const walk = (value: unknown) => {
      if (Array.isArray(value)) return value.forEach(walk);
      if (value && typeof value === "object") for (const [k, v] of Object.entries(value)) (keys.add(k), walk(v));
    };
    walk(orders);
    expect([...keys].filter((k) => /price|cost|revenue|margin|supplier|total|saving|fee|profit/i.test(k))).toEqual([]);
    // Numbers in the shape: quantities and the two amounts to collect, nothing else.
    const numbers = (o: object): number[] => Object.values(o).flatMap((v) => (typeof v === "number" ? [v] : Array.isArray(v) ? v.flatMap((x) => numbers(x as object)) : []));
    expect(numbers(orders[0]!)).toEqual([20, 32, 0]);
    // The raw function's answer as well (what the Staff role can ask the database for).
    const [row] = await s.db.as({ role: "staff", name: "Farid" }).query<{ orders: unknown }>(`select staff_online_orders($1::timestamptz) as orders`, [s.now()]);
    const raw = JSON.stringify(row!.orders);
    for (const word of ["unitPrice", "unit_price", "itemsTotal", "saving", "cost"]) expect(raw).not.toContain(word);
  });

  test("Staff see the customer's contact only while the order is open", async () => {
    const s = await shop();
    const a = await s.pickup([{ productId: s.ids.mould, quantity: 1 }], { name: "Aisyah" });
    await s.staff.act("SV-1041", "set_aside");
    expect((await s.staff.orders())[0]!.contact).toMatchObject({ name: "Aisyah" });
    await s.front.cancel(a.token);
    // Cancelled after it was set aside: Staff still see it (to put the items back), without the person.
    const [after] = await s.staff.orders();
    expect(after).toMatchObject({ orderNumber: "SV-1041", status: "cancelled", reason: "customer", putBack: true, contact: null });
    await s.staff.act("SV-1041", "put_back");
    expect(await s.staff.orders()).toEqual([]);
    // A no-show that was set aside is listed the same way once its hold ends, and "put back" closes it.
    await s.pickup([{ productId: s.ids.mould, quantity: 1 }], { name: "Bala" });
    await s.staff.act("SV-1042", "set_aside");
    s.at("2026-12-07T19:30:00+08:00");
    expect((await s.staff.orders())[0]).toMatchObject({ orderNumber: "SV-1042", status: "cancelled", reason: "no_show", putBack: true, contact: null });
    await s.staff.act("SV-1042", "put_back");
    expect(await s.staff.orders()).toEqual([]);
    expect((await s.owner.query<{ status: string; cancel_reason: string }>(`select status, cancel_reason from online_orders where order_number = 'SV-1042'`))[0]).toEqual({ status: "cancelled", cancel_reason: "no_show" });
  });
});

describe("the status transition table", () => {
  // Written here independently of the migration: (status → the taps allowed in it). Everything else is refused.
  const ALLOWED: Record<string, string[]> = {
    awaiting_payment_at_pickup: ["set_aside", "short", "hand_over", "staff_cancel", "cancel"],
    awaiting_payment_at_door: ["set_aside", "short", "call_confirmed", "start_run", "staff_cancel", "cancel"],
    on_run: ["paid", "not_home"],
    handed_over: ["ring_up"],
    picked_up: [],
    not_home: ["put_back"],
    cancelled: ["put_back"],
  };
  const EVENTS = ["set_aside", "short", "hand_over", "call_confirmed", "start_run", "paid", "not_home", "ring_up", "staff_cancel", "put_back", "cancel"];

  test("every transition not in the table is refused, and every one in it happens", async () => {
    const s = await shop();
    await s.stock([{ productId: s.ids.mould, projected: 100_000, buffer: 0 }]);
    const mould = [{ productId: s.ids.mould, quantity: 1 }];
    /** A fresh order brought to `status`. */
    const orderIn = async (status: string) => {
      const door = !["awaiting_payment_at_pickup", "picked_up"].includes(status) && status !== "cancelled";
      const placed = door ? await s.door(mould) : await s.pickup(mould);
      const number = placed.orderNumber;
      if (status === "picked_up") await s.staff.act(number, "hand_over", { tender: "cash", rungUp: true });
      if (status === "cancelled") await s.staff.act(number, "staff_cancel");
      if (["on_run", "handed_over", "not_home"].includes(status)) {
        await s.staff.act(number, "call_confirmed");
        await s.staff.act(number, "start_run");
      }
      if (status === "handed_over") await s.staff.act(number, "paid", { tender: "cash" });
      if (status === "not_home") await s.staff.act(number, "not_home");
      return placed;
    };
    const statusOf = async (number: string) => (await s.owner.query<{ status: string }>(`select status from online_orders where order_number = $1`, [number]))[0]!.status;
    const refused: string[] = [];
    const happened: string[] = [];
    for (const status of Object.keys(ALLOWED)) {
      for (const event of EVENTS) {
        const placed = await orderIn(status);
        expect(await statusOf(placed.orderNumber)).toBe(status);
        // Each tap with everything it needs, so only the table can refuse it.
        if (event === "start_run" && status === "awaiting_payment_at_door") await s.staff.act(placed.orderNumber, "call_confirmed");
        const attempt = event === "cancel"
          ? s.front.cancel(placed.token)
          : s.staff.act(placed.orderNumber, event as StaffEvent, { tender: event === "paid" ? "cash" : event === "hand_over" ? "cash" : undefined, rungUp: true, item: "Tart mould 5 cm" });
        const outcome = await attempt.then(() => "ok", (e: Error) => e.message);
        (outcome === "ok" ? happened : refused).push(`${status} ${event}`);
        if (outcome !== "ok") {
          expect(outcome, `${status} ${event}`).toBe("This order cannot do that now");
          expect(await statusOf(placed.orderNumber), `${status} ${event}`).toBe(status);
        }
        // Free this phone's open-order slot for the next round.
        if (["awaiting_payment_at_pickup", "awaiting_payment_at_door"].includes(await statusOf(placed.orderNumber))) await s.front.cancel(placed.token);
        s.at(new Date(Date.parse(s.now()) + 1000).toISOString());
      }
    }
    expect(happened.sort()).toEqual(Object.entries(ALLOWED).flatMap(([status, events]) => events.map((e) => `${status} ${e}`)).sort());
    expect(refused).toHaveLength(Object.keys(ALLOWED).length * EVENTS.length - happened.length);
    // The table in the database is the same list for these statuses, Staff's and the customer's taps (the online-payment
    // statuses and the gateway's and the Owner's events are ticket 12's, tested in payment.test.ts; "pay online now" for
    // a pickup is Q57's, tested in pickup-payment.test.ts).
    const rows = await s.owner.query<{ row: string }>(
      `select from_status || ' ' || event as row from online_order_transitions
       where who in ('staff', 'customer') and from_status = any($1::text[]) and event not in ('paid_online', 'pay_online') order by 1`, [Object.keys(ALLOWED)]);
    expect(rows.map((r) => r.row)).toEqual(happened.sort());
  }, 120_000);
});

describe("the shop's own delivery, paid at the door", () => {
  test("only postcodes in the area get the door option, with the zone's fee and the open slots", async () => {
    const s = await shop(); // Mon 1:12 pm: today's 4–6 pm slot is open until 2 pm
    expect(await s.front.doorOptions("50450")).toBeNull();
    expect(await s.front.doorOptions("4640")).toBeNull();
    const options = (await s.front.doorOptions("46400"))!;
    expect(options).toMatchObject({ zone: "PJ", fee: 8 });
    expect(options.slots.slice(0, 2)).toEqual([{ date: "2026-12-07", starts: "16:00", ends: "18:00" }, { date: "2026-12-08", starts: "16:00", ends: "18:00" }]);
    await expect(s.door([{ productId: s.ids.tin, quantity: 1 }], { postcode: "50450" })).rejects.toThrow("We do not deliver to that postcode");
    // After 2 pm today's slot is gone: the next delivery day is offered, and today's is refused.
    s.at("2026-12-07T14:01:00+08:00");
    expect((await s.front.doorOptions("46400"))!.slots[0]).toEqual({ date: "2026-12-08", starts: "16:00", ends: "18:00" });
    await expect(s.door([{ productId: s.ids.tin, quantity: 1 }], { slotDate: "2026-12-07" })).rejects.toThrow("That delivery time is no longer offered");
    // Sunday has no slot (Sat 12 Dec after 2 pm → Mon 14 Dec).
    s.at("2026-12-12T15:00:00+08:00");
    expect((await s.front.doorOptions("46400"))!.slots[0]!.date).toBe("2026-12-14");
    const placed = await s.door([{ productId: s.ids.tin, quantity: 1 }], { slotDate: "2026-12-14" });
    expect(placed).toMatchObject({ kind: "door", total: 32.9, holdUntil: "2026-12-14T10:00:00.000Z", needsCall: true });
  });

  test("the first door order from a phone is confirmed by a call before the run; then paid at the door and rung up on return", async () => {
    const s = await shop();
    const placed = await s.door([{ productId: s.ids.tin, quantity: 1 }, { productId: s.ids.butter, quantity: 2 }], { name: "Mei Ling", phone: "016-222 1188" });
    let [order] = await s.staff.orders();
    expect(order).toMatchObject({
      orderNumber: "SV-1041", kind: "door", status: "awaiting_payment_at_door", collect: 52.7, collectDelivery: 8, zone: "PJ",
      needsCall: true, callReason: "first_order", slot: { date: "2026-12-07", starts: "16:00", ends: "18:00" },
      contact: { name: "Mei Ling", phone: "60162221188", postcode: "46400", address: "8, Jalan 17/29, Petaling Jaya" },
    });
    await expect(s.staff.act("SV-1041", "start_run")).rejects.toThrow("Call the customer to confirm this order before it goes on the run");
    await s.staff.act("SV-1041", "call_confirmed");
    await s.staff.act("SV-1041", "set_aside");
    s.at("2026-12-07T16:05:00+08:00");
    await s.staff.act("SV-1041", "start_run");
    expect(await s.front.order(placed.token)).toMatchObject({ status: "on_run", outAt: "2026-12-07T08:05:00.000Z" });
    // Nothing is rung up before the money is taken, and a counter tender is not a door tender.
    await expect(s.staff.act("SV-1041", "ring_up")).rejects.toThrow("This order cannot do that now");
    await expect(s.staff.act("SV-1041", "paid", { tender: "card_at_counter" })).rejects.toThrow("Choose how the customer paid: cash or DuitNow");
    // The driver is late: the slot ended at 6 pm, but an order on the run is not a no-show.
    s.at("2026-12-07T18:20:00+08:00");
    order = await s.staff.act("SV-1041", "paid", { tender: "duitnow_at_door" });
    expect(order).toMatchObject({ status: "handed_over", tender: "duitnow_at_door", paidAt: "2026-12-07T10:20:00.000Z", rungUpAt: null, contact: null });
    // Back at the shop: it waits on the Staff tab until it is rung up, with the tender the driver recorded.
    expect((await s.staff.orders()).map((o) => [o.orderNumber, o.status, o.tender])).toEqual([["SV-1041", "handed_over", "duitnow_at_door"]]);
    s.at("2026-12-07T18:45:00+08:00");
    expect(await s.staff.act("SV-1041", "ring_up")).toMatchObject({ rungUpAt: "2026-12-07T10:45:00.000Z", tender: "duitnow_at_door" });
    expect(await s.staff.orders()).toEqual([]);
  });

  test("'Not home': the items come back, the hold is released, nothing is rung up, and that phone's next door order needs a call", async () => {
    const s = await shop();
    await s.stock([{ productId: s.ids.tin, projected: 3, buffer: 2 }, { productId: s.ids.mould, projected: 300, buffer: 30 }]); // one tin to sell online
    const first = await s.door([{ productId: s.ids.tin, quantity: 1 }], { phone: "016-222 1188" });
    await s.staff.act("SV-1041", "call_confirmed");
    await s.staff.act("SV-1041", "start_run");
    await expect(s.pickup([{ productId: s.ids.tin, quantity: 1 }])).rejects.toThrow("8in round tin cannot be ordered online right now"); // still held on the run
    s.at("2026-12-07T17:10:00+08:00");
    expect(await s.staff.act("SV-1041", "not_home")).toMatchObject({ status: "not_home", tender: null, rungUpAt: null, putBack: true, contact: null });
    expect(await s.front.order(first.token)).toMatchObject({ status: "not_home", reason: "not_home" });
    await expect(s.staff.act("SV-1041", "ring_up")).rejects.toThrow("This order cannot do that now");
    await expect(s.staff.act("SV-1041", "paid", { tender: "cash" })).rejects.toThrow("This order cannot do that now");
    // The hold is gone: the tin can be reserved by someone else.
    await expect(s.pickup([{ productId: s.ids.tin, quantity: 1 }])).resolves.toBeTruthy();
    await s.staff.act("SV-1041", "put_back");
    expect((await s.staff.orders()).map((o) => o.orderNumber)).toEqual(["SV-1042"]);
    // The database refuses a ring-up on a not-home order whatever the path.
    expect((await s.owner.query<{ rung: unknown; tender: unknown }>(`select rung_up_at as rung, tender from online_orders where order_number = 'SV-1041'`))[0]).toEqual({ rung: null, tender: null });
    // That phone's next door order: a call first, because nobody was home.
    s.at("2026-12-08T10:00:00+08:00");
    await s.door([{ productId: s.ids.mould, quantity: 1 }], { phone: "016-222 1188", slotDate: "2026-12-08" });
    expect((await s.staff.orders()).find((o) => o.orderNumber === "SV-1043")).toMatchObject({ needsCall: true, callReason: "not_home_before" });
  });

  test("after one delivered order a phone needs no call, unless the order is over RM 150; one open door order per phone", async () => {
    const s = await shop();
    const phone = "016-222 1188";
    await s.door([{ productId: s.ids.mould, quantity: 1 }], { phone });
    await expect(s.door([{ productId: s.ids.mould, quantity: 1 }], { phone })).rejects.toThrow("You already have a delivery order with us");
    await s.staff.act("SV-1041", "call_confirmed");
    await s.staff.act("SV-1041", "start_run");
    await expect(s.door([{ productId: s.ids.mould, quantity: 1 }], { phone })).rejects.toThrow("You already have a delivery order with us");
    await s.staff.act("SV-1041", "paid", { tender: "cash" });
    s.at("2026-12-08T10:00:00+08:00");
    const second = await s.door([{ productId: s.ids.mould, quantity: 1 }], { phone, slotDate: "2026-12-08" });
    expect(second.needsCall).toBe(false);
    await s.staff.act(second.orderNumber, "start_run"); // no call needed
    await s.staff.act(second.orderNumber, "paid", { tender: "cash" });
    s.at("2026-12-09T10:00:00+08:00");
    const big = await s.door([{ productId: s.ids.tin, quantity: 5 }, { productId: s.ids.board, quantity: 4 }], { phone, slotDate: "2026-12-09" }); // 124.50 + 27.60 + 8.00
    expect(big).toMatchObject({ total: 160.1, needsCall: true });
    expect((await s.staff.orders()).find((o) => o.orderNumber === big.orderNumber)!.callReason).toBe("large_order");
  });

  test("the Owner's evening list shows each DuitNow stop to tick against the bank app, and the cash to hand in", async () => {
    const s = await shop();
    const run = async (items: { productId: number; quantity: number }[], tender: "cash" | "duitnow_at_door", at: string) => {
      const placed = await s.door(items);
      await s.staff.act(placed.orderNumber, "call_confirmed");
      await s.staff.act(placed.orderNumber, "start_run");
      s.at(at);
      await s.staff.act(placed.orderNumber, "paid", { tender });
      s.at("2026-12-07T13:30:00+08:00");
      return placed.orderNumber;
    };
    await run([{ productId: s.ids.tin, quantity: 1 }, { productId: s.ids.butter, quantity: 1 }], "duitnow_at_door", "2026-12-07T16:42:00+08:00"); // 42.80
    await run([{ productId: s.ids.board, quantity: 1 }, { productId: s.ids.mould, quantity: 2 }], "cash", "2026-12-07T17:05:00+08:00"); // 18.10
    await run([{ productId: s.ids.butter, quantity: 2 }], "duitnow_at_door", "2026-12-07T17:30:00+08:00"); // 27.80
    await run([{ productId: s.ids.mould, quantity: 5 }], "cash", "2026-12-07T17:40:00+08:00"); // 16.00
    const evening = await s.online.doorPayments("2026-12-07");
    expect(evening.stops.map((p) => [p.orderNumber, p.tender, p.amount, p.paidAt, p.tickedAt])).toEqual([
      ["SV-1041", "duitnow_at_door", 42.8, "2026-12-07T08:42:00.000Z", null],
      ["SV-1042", "cash", 18.1, "2026-12-07T09:05:00.000Z", null],
      ["SV-1043", "duitnow_at_door", 27.8, "2026-12-07T09:30:00.000Z", null],
      ["SV-1044", "cash", 16, "2026-12-07T09:40:00.000Z", null],
    ]);
    expect(evening.cashToHandIn).toBe(34.1);
    // The Owner ticks one DuitNow stop; a cash stop has nothing to tick; Staff cannot tick.
    await s.online.tickDoorPayment("SV-1041", "2026-12-07T21:00:00+08:00");
    await expect(s.online.tickDoorPayment("SV-1041", "2026-12-07T21:01:00+08:00")).rejects.toThrow("not a DuitNow payment waiting for your tick");
    await expect(s.online.tickDoorPayment("SV-1042", "2026-12-07T21:01:00+08:00")).rejects.toThrow("not a DuitNow payment waiting for your tick");
    await expect(s.db.as({ role: "staff", name: "Farid" }).query(`update online_orders set door_ticked_at = now()`)).rejects.toThrow(/permission denied/);
    // The next morning: yesterday's ticked and cash stops are gone, the unticked DuitNow stop is still chased.
    const morning = await s.online.doorPayments("2026-12-08");
    expect(morning.stops.map((p) => p.orderNumber)).toEqual(["SV-1043"]);
    expect(morning.cashToHandIn).toBe(0);
  });
});

describe("customer data", () => {
  test("is deleted 30 days after the order closes; the order and its lines stay, without the person", async () => {
    const s = await shop();
    const picked = await s.pickup([{ productId: s.ids.tin, quantity: 1 }], { name: "Aisyah", phone: "012-345 6789" });
    const noShow = await s.pickup([{ productId: s.ids.mould, quantity: 2 }], { name: "Bala" });
    const open = async () => (await s.owner.query<{ name: string }>(`select name from online_customers order by order_id`)).map((c) => c.name);
    s.at("2026-12-07T15:00:00+08:00");
    await s.staff.act(picked.orderNumber, "hand_over", { tender: "duitnow_at_counter", rungUp: true });
    // The night job: the no-show is closed at its hold's end (7 pm); nobody is deleted yet.
    expect(await s.online.nightCleanup("2026-12-08T02:00:00+08:00")).toEqual({ closed: 1, customersDeleted: 0 });
    expect(await s.owner.query(`select order_number, status, cancel_reason from online_orders order by id`)).toEqual([
      { order_number: "SV-1041", status: "picked_up", cancel_reason: null },
      { order_number: "SV-1042", status: "cancelled", cancel_reason: "no_show" },
    ]);
    // 29 days and 23 hours after the pickup: both still there. An open order is never deleted.
    s.at("2027-01-05T10:00:00+08:00");
    const stillOpen = await s.pickup([{ productId: s.ids.mould, quantity: 1 }], { name: "Chong" });
    expect(await s.online.nightCleanup("2027-01-06T14:59:00+08:00")).toEqual({ closed: 1, customersDeleted: 0 });
    expect(await open()).toEqual(["Aisyah", "Bala", "Chong"]);
    // 30 days after 3 pm on 7 Dec, and after 7 pm for the no-show.
    expect(await s.online.nightCleanup("2027-01-06T15:00:00+08:00")).toEqual({ closed: 0, customersDeleted: 1 });
    expect(await open()).toEqual(["Bala", "Chong"]);
    expect(await s.online.nightCleanup("2027-01-07T02:00:00+08:00")).toEqual({ closed: 0, customersDeleted: 1 });
    expect(await open()).toEqual(["Chong"]);
    // The sales stay for stock and basket mining, with no person on them.
    expect(await s.owner.query(`select o.order_number, p.name, l.quantity from online_order_lines l join online_orders o on o.id = l.order_id join products p on p.id = l.product_id order by l.id`)).toEqual([
      { order_number: "SV-1041", name: "8in round tin", quantity: 1 },
      { order_number: "SV-1042", name: "Tart mould 5 cm", quantity: 2 },
      { order_number: "SV-1043", name: "Tart mould 5 cm", quantity: 1 },
    ]);
    expect(await s.front.order(picked.token)).toMatchObject({ orderNumber: "SV-1041", status: "picked_up" });
    expect(stillOpen.orderNumber).toBe("SV-1043");
    // Only the Owner's desk runs the clean-up.
    await expect(s.db.as({ role: "staff", name: "Farid" }).query(`select delete_expired_online_customers(now())`)).rejects.toThrow(/permission denied/);
    void OWNER;
  });
});
