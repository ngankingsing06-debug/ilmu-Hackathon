// The counter poster's promises (pic/v3-customer/04): it says only what checkout really offers.
import { describe, expect, it } from "vitest";
import { posterPromises } from "./poster";

const zone = { name: "PJ", from: "46000", to: "47999", fee: 8 };
const slot = { id: 1 };

describe("what the counter poster promises", () => {
  it("pickup paid at the counter, always", () => {
    expect(posterPromises({ zones: [], slots: [], onlinePaymentLive: false })).toEqual(["Pay at the counter when you pick up"]);
  });

  it("delivery only when checkout offers it: a delivery area with times, or courier delivery once HitPay is live", () => {
    expect(posterPromises({ zones: [zone], slots: [slot], onlinePaymentLive: false })).toEqual(["Pay at the counter when you pick up", "We deliver too"]);
    // Q57: once HitPay is live a pickup may be paid online too.
    expect(posterPromises({ zones: [], slots: [], onlinePaymentLive: true })).toEqual(["Pay online, or at the counter when you pick up", "We deliver too"]);
    // An area without delivery times cannot be chosen at checkout (review 2026-12-07 r1: never promise what is not there).
    expect(posterPromises({ zones: [zone], slots: [], onlinePaymentLive: false })).toEqual(["Pay at the counter when you pick up"]);
  });
});
