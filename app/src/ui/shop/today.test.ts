// Home's line under the shop's name (pic/v3-customer/01, screen 1): the opening hours of the day a pickup ordered now
// would be held for. That day comes from the database (online_pickup_hold, as the checkout shows it), so late at night
// the line says tomorrow's hours, never "today" after closing (review 2026-12-07 r1).
import { describe, expect, it } from "vitest";
import { pickupHours } from "./today";

const hours = [
  { weekday: 1, opens: "09:00", closes: "18:00" },
  { weekday: 2, opens: "10:00", closes: "19:00" },
];

describe("pickup hours on Home", () => {
  it("are the hours of the day the pickup is held until, read in Malaysia time", () => {
    // Held until Monday 7 Dec 2026 18:00 in Kuala Lumpur (10:00 UTC).
    expect(pickupHours(hours, "2026-12-07T10:00:00.000Z")).toEqual({ opens: "09:00", closes: "18:00" });
    // Held until Tuesday 8 Dec 19:00 in Kuala Lumpur (11:00 UTC): ordered after Monday's closing.
    expect(pickupHours(hours, "2026-12-08T11:00:00.000Z")).toEqual({ opens: "10:00", closes: "19:00" });
  });

  it("are null when the shop is taking no pickup orders", () => {
    expect(pickupHours(hours, null)).toBeNull();
  });
});
