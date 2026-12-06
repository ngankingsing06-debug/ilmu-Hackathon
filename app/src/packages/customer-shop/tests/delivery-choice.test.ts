// Ticket real-shop/12 (spec "Delivery options (online payment on), decided entirely in code"; Testing Decisions →
// Customer shop): table tests on fixed sample quotes. Up to 3 options: the fastest (ties: the cheaper), the
// cheapest of the rest (ties: the faster), the cheapest from a carrier not shown yet. Pickup is never one of
// them (it is its own line on the page). Chilled carts: no courier, Lalamove only for a trip of 60 minutes or
// less with the insulated bag and the chilled fee. A strength label only when it is true for this cart.
import { describe, expect, test } from "vitest";
import { chooseDelivery, isMalaysianPostcode, type DeliveryCandidate, type DeliveryChoiceInput } from "../index.js";

/** Mon 7 Dec 2026, 1:12 pm in Malaysia: ready to leave at 1:30 pm (the next half hour, the shop open 9–7). */
const NOW = "2026-12-07T13:12:00+08:00";
const HOURS = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "09:00", closes: "19:00" }));

const moto = (price: number, km: number): DeliveryCandidate => ({ kind: "lalamove", carrier: "Lalamove", service: "MOTORCYCLE", serviceId: "MOTORCYCLE", price, distanceM: km * 1000 });
const car = (price: number, km: number): DeliveryCandidate => ({ kind: "lalamove", carrier: "Lalamove", service: "CAR", serviceId: "CAR", price, distanceM: km * 1000 });
const courier = (carrier: string, price: number, serviceId = carrier): DeliveryCandidate => ({ kind: "courier", carrier, service: carrier, serviceId, price });

const input = (candidates: DeliveryCandidate[], over: Partial<DeliveryChoiceInput> = {}): DeliveryChoiceInput => ({
  now: NOW, hours: HOURS, cart: { chilled: false, weightKg: 2, longestCm: 30 }, fees: { handling: 0, chilled: 2 },
  candidates, failed: [], ...over,
});
const shown = (choice: ReturnType<typeof chooseDelivery>) => choice.options.map((o) => [o.service, o.price, o.labels]);

describe("choosing the delivery options", () => {
  test("fastest, cheapest and another carrier from five quotes (board 1, screen 3)", () => {
    const choice = chooseDelivery(input([moto(12.4, 5), car(28, 5), courier("J&T Express", 7), courier("Ninja Van", 7.9), courier("Pos Laju", 9)]));
    expect(shown(choice)).toEqual([
      ["MOTORCYCLE", 12.4, ["fastest"]],
      ["J&T Express", 7, ["cheapest"]],
      ["Ninja Van", 7.9, ["another"]],
    ]);
    // Lalamove: ready 1:30 pm + 15 min for the driver + 5 km at 20 km/h (15 min) = 2:00 pm today.
    expect(choice.options[0]!.arrives).toEqual({ kind: "today", at: "2026-12-07T06:00:00.000Z" });
    // Couriers: the typical working days from the team's table.
    expect(choice.options[1]!.arrives).toEqual({ kind: "days", min: 2, max: 3 });
    expect(choice.options[2]!.arrives).toEqual({ kind: "days", min: 1, max: 2 });
    expect(choice.notes).toEqual([]);
  });

  test("the price shown is the carrier's quote plus the Owner's handling fee", () => {
    const choice = chooseDelivery(input([moto(12.4, 5), courier("J&T Express", 7)], { fees: { handling: 1.5, chilled: 2 } }));
    expect(choice.options.map((o) => [o.carrierPrice, o.handlingFee, o.chilledFee, o.price])).toEqual([[12.4, 1.5, 0, 13.9], [7, 1.5, 0, 8.5]]);
  });

  test("equal arrival times: the cheaper is the fastest; then the cheapest of the rest", () => {
    const choice = chooseDelivery(input([moto(12.4, 5), car(11, 5), courier("J&T Express", 7)]));
    expect(shown(choice)).toEqual([
      ["CAR", 11, ["fastest"]],
      ["J&T Express", 7, ["cheapest"]],
    ]);
  });

  test("equal prices: the faster is the cheapest of the rest", () => {
    const choice = chooseDelivery(input([moto(5, 5), courier("J&T Express", 7), courier("Ninja Van", 7)]));
    // Ninja Van (1–2 days) arrives before J&T (2–3 days) at the same price.
    expect(shown(choice)).toEqual([
      ["MOTORCYCLE", 5, ["fastest", "cheapest"]],
      ["Ninja Van", 7, []],
      ["J&T Express", 7, ["another"]],
    ]);
  });

  test("a strength label only when it is true for the cart: the fastest is also the cheapest", () => {
    const choice = chooseDelivery(input([moto(6, 5), courier("J&T Express", 7), courier("Ninja Van", 7.9)]));
    expect(shown(choice)).toEqual([
      ["MOTORCYCLE", 6, ["fastest", "cheapest"]],
      // The cheapest of the rest, but not the cheapest: no label claims it is.
      ["J&T Express", 7, []],
      ["Ninja Van", 7.9, ["another"]],
    ]);
  });

  test("one carrier only: one option and no comparison labels", () => {
    expect(shown(chooseDelivery(input([courier("J&T Express", 7)])))).toEqual([["J&T Express", 7, []]]);
    // Two services of the same courier: the second is never "another carrier".
    expect(shown(chooseDelivery(input([courier("J&T Express", 7, "jt-dropoff"), courier("J&T Express", 9, "jt-pickup")])))).toEqual([
      ["J&T Express", 7, ["fastest", "cheapest"]],
      ["J&T Express", 9, []],
    ]);
  });

  test("pickup never takes one of the three places: only carrier options come back, at most three", () => {
    const choice = chooseDelivery(input([moto(12.4, 5), car(28, 5), courier("J&T Express", 7), courier("Ninja Van", 7.9), courier("Pos Laju", 9), courier("City-Link", 8)]));
    expect(choice.options).toHaveLength(3);
    for (const o of choice.options) expect(["lalamove", "courier"]).toContain(o.kind);
  });

  test("a cart with butter: no courier; Lalamove for a 60-minute trip with the insulated bag and the chilled fee", () => {
    const choice = chooseDelivery(input([moto(12.4, 5), courier("J&T Express", 7), courier("Ninja Van", 7.9)], { cart: { chilled: true, weightKg: 1, longestCm: 20 } }));
    expect(choice.options.map((o) => [o.service, o.carrierPrice, o.chilledFee, o.price, o.chilled])).toEqual([["MOTORCYCLE", 12.4, 2, 14.4, true]]);
    expect(choice.notes).toEqual(["chilled_no_courier"]);
    // 15 km: 15 min + 45 min = 60 min, still allowed.
    expect(chooseDelivery(input([moto(20, 15)], { cart: { chilled: true, weightKg: 1, longestCm: 20 } })).options).toHaveLength(1);
  });

  test("a cart with butter and a trip over 60 minutes: pickup only, and the page says why", () => {
    // 16 km: 15 + 48 = 63 minutes.
    const choice = chooseDelivery(input([moto(20, 16), courier("J&T Express", 7)], { cart: { chilled: true, weightKg: 1, longestCm: 20 } }));
    expect(choice.options).toEqual([]);
    expect(choice.notes).toEqual(["chilled_no_courier", "chilled_too_far"]);
    // A Lalamove quote without a distance cannot promise 60 minutes either.
    expect(chooseDelivery(input([{ ...moto(12, 5), distanceM: null }], { cart: { chilled: true, weightKg: 1, longestCm: 20 } })).options).toEqual([]);
  });

  test("a box longer than the motorcycle allows, or too heavy for it, drops the motorcycle", () => {
    expect(shown(chooseDelivery(input([moto(12.4, 5), car(28, 5)], { cart: { chilled: false, weightKg: 2, longestCm: 60 } })))).toEqual([["CAR", 28, []]]);
    expect(shown(chooseDelivery(input([moto(12.4, 5), car(28, 5)], { cart: { chilled: false, weightKg: 12, longestCm: 30 } })))).toEqual([["CAR", 28, []]]);
  });

  test("every carrier failed: no option, and the page says prices are unavailable (pickup only)", () => {
    const choice = chooseDelivery(input([], { failed: ["EasyParcel did not answer within 6 s", "Lalamove refused: invalid key"] }));
    expect(choice.options).toEqual([]);
    expect(choice.notes).toEqual(["prices_unavailable"]);
  });

  test("after closing, Lalamove arrives the next opening day", () => {
    // Mon 7:40 pm: closed; ready Tue 9:00 am, + 30 min.
    const choice = chooseDelivery(input([moto(12.4, 5)], { now: "2026-12-07T19:40:00+08:00" }));
    expect(choice.options[0]!.arrives).toEqual({ kind: "on", at: "2026-12-08T01:30:00.000Z" });
  });
});

describe("the postcode check before any outside call", () => {
  test.each([["47400", true], ["50450", true], ["98000", true], ["01000", true], ["4740", false], ["474000", false], ["00000", false], ["99999", false], ["abcde", false], ["", false]])(
    "%s → %s", (postcode, ok) => expect(isMalaysianPostcode(postcode)).toBe(ok),
  );
});
