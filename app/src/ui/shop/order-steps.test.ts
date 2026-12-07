// My order's progress (pic/v3-customer/03, screen 9): ticked steps read from the order's real status and times,
// never assumed. Pickup is paid at the counter (ADR-0011), so "picked up" and "paid" are one step there.
import { describe, expect, it } from "vitest";
import type { MyOrder } from "../../packages/customer-shop/index";
import { orderSteps } from "./order-steps";

const order = (over: Partial<MyOrder>): MyOrder => ({
  orderNumber: "SV-1041", kind: "pickup", status: "awaiting_payment_at_pickup", reason: null, paidOnline: false, refundDue: null, pickupCode: "7429",
  placedAt: "2026-12-07T02:13:00Z", holdUntil: "2026-12-08T10:00:00Z", setAsideAt: null, setAsideBy: null, shortNote: null,
  needsCall: false, calledAt: null, outAt: null, paidAt: null, closedAt: null, slot: null, lines: [], itemsTotal: 0, saving: 0,
  deliveryFee: 0, total: 0, delivery: null, packedAt: null, riderLink: null, tracking: null, refund: null, ...over,
});
const ticks = (o: MyOrder) => orderSteps(o).map((s) => `${s.done ? "✓" : "·"} ${s.label}`);

describe("the steps of a pickup order", () => {
  it("is placed, then ready once Staff set it aside, then picked up and paid", () => {
    expect(ticks(order({}))).toEqual(["✓ Order placed", "· Ready for pickup", "· Picked up and paid"]);
    expect(ticks(order({ setAsideAt: "2026-12-07T06:52:00Z" }))).toEqual(["✓ Order placed", "✓ Ready for pickup", "· Picked up and paid"]);
    expect(ticks(order({ status: "picked_up", setAsideAt: "2026-12-07T06:52:00Z", paidAt: "2026-12-07T08:00:00Z" }))).toEqual(["✓ Order placed", "✓ Ready for pickup", "✓ Picked up and paid"]);
  });

  it("carries each step's time", () => {
    const steps = orderSteps(order({ status: "picked_up", setAsideAt: "2026-12-07T06:52:00Z", paidAt: "2026-12-07T08:00:00Z" }));
    expect(steps.map((s) => s.at)).toEqual(["2026-12-07T02:13:00Z", "2026-12-07T06:52:00Z", "2026-12-07T08:00:00Z"]);
  });

  it("ticks ready when the order was picked up without being set aside first", () => {
    expect(ticks(order({ status: "picked_up", paidAt: "2026-12-07T08:00:00Z" }))[1]).toBe("✓ Ready for pickup");
  });
});

describe("the steps of the shop's own delivery", () => {
  it("is placed, called when the first delivery needs a call, packed, on the way, delivered and paid at the door", () => {
    const door = order({ kind: "door", status: "awaiting_payment_at_door", needsCall: true });
    expect(ticks(door)).toEqual(["✓ Order placed", "· The shop calls you to confirm", "· Packed", "· On the way", "· Delivered and paid at the door"]);
    expect(ticks({ ...door, needsCall: false, status: "on_run", setAsideAt: "2026-12-07T05:00:00Z", outAt: "2026-12-07T06:00:00Z" }))
      .toEqual(["✓ Order placed", "✓ Packed", "✓ On the way", "· Delivered and paid at the door"]);
    expect(ticks({ ...door, needsCall: false, status: "handed_over", setAsideAt: "x", outAt: "y", paidAt: "z" }).at(-1)).toBe("✓ Delivered and paid at the door");
  });
});

describe("the steps of an order paid online", () => {
  it("is placed, paid once HitPay confirmed it, packed, then with the rider or the courier", () => {
    const online = order({ kind: "delivery", status: "awaiting_payment", delivery: { kind: "lalamove", carrier: "Lalamove", service: "MOTORCYCLE", price: 9, chilled: false, arrives: { kind: "days", min: 1, max: 2 } } });
    expect(ticks(online)).toEqual(["✓ Order placed", "· Paid", "· Packing", "· Rider on the way", "· Delivered"]);
    expect(ticks({ ...online, status: "handed_over", paidAt: "a", packedAt: "b" })).toEqual(["✓ Order placed", "✓ Paid", "✓ Packing", "✓ Rider on the way", "· Delivered"]);
    expect(ticks({ ...online, delivery: { ...online.delivery!, kind: "courier" } })[3]).toBe("· With the courier");
  });

  it("does not tick paid for a cancelled order HitPay had confirmed", () => {
    expect(ticks(order({ kind: "delivery", status: "cancelled", paidAt: "a" }))[1]).toBe("· Paid");
  });
});

describe("the step names", () => {
  it("are in Chinese and Malay", async () => {
    const { isTranslated } = await import("../locale");
    const kinds: Partial<MyOrder>[] = [{}, { kind: "door", needsCall: true }, { kind: "delivery" }, { kind: "delivery", delivery: { kind: "courier", carrier: "J&T", service: "Express", price: 8, chilled: false, arrives: { kind: "days", min: 1, max: 2 } } }];
    const labels = kinds.flatMap((k) => orderSteps(order(k)).map((s) => s.label));
    expect(labels.filter((l) => !isTranslated(l))).toEqual([]);
  });

  it("a pickup paid online (Q57): paid is its own step, then ready, then picked up", () => {
    const waiting = orderSteps(order({ status: "awaiting_payment" }));
    expect(waiting.map((s) => [s.key, s.done])).toEqual([["placed", true], ["paid", false], ["ready", false], ["pickedUp", false]]);
    const paid = orderSteps(order({ status: "paid", paidOnline: true, paidAt: "2026-12-07T02:20:00Z", setAsideAt: "2026-12-07T02:40:00Z" }));
    expect(paid.map((s) => [s.key, s.done])).toEqual([["placed", true], ["paid", true], ["ready", true], ["pickedUp", false]]);
    const done = orderSteps(order({ status: "picked_up", paidOnline: true, paidAt: "2026-12-07T02:20:00Z", closedAt: "2026-12-07T09:00:00Z" }));
    expect(done.map((s) => [s.label, s.at])).toEqual([["Order placed", "2026-12-07T02:13:00Z"], ["Paid", "2026-12-07T02:20:00Z"], ["Ready for pickup", null], ["Picked up", "2026-12-07T09:00:00Z"]]);
  });
});
