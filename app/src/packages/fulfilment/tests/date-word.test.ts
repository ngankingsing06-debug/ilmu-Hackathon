// Build review r2 nit: booking-in called flour and sugar "perishable" because they carry a date. An item is
// perishable when it keeps 120 days or fewer (festival-stock's PERISHABLE_DAYS); a longer-keeping item with a
// date is "date on the pack", and one without a date needs none. Each journey line carries its word.
import { describe, expect, it } from "vitest";
import { dateWord } from "../index.js";

describe("what booking-in says about an item's date", () => {
  it("butter (40 days) and cream cheese (120) are perishable", () => {
    expect(dateWord({ needsExpiry: true, usualShelfDays: 40 })).toBe("perishable");
    expect(dateWord({ needsExpiry: true, usualShelfDays: 120 })).toBe("perishable");
  });

  it("flour (270 days), sugar (730) and a dated item with no usual shelf life only have a date on the pack", () => {
    expect(dateWord({ needsExpiry: true, usualShelfDays: 270 })).toBe("date on the pack");
    expect(dateWord({ needsExpiry: true, usualShelfDays: 121 })).toBe("date on the pack");
    expect(dateWord({ needsExpiry: true, usualShelfDays: null })).toBe("date on the pack");
  });

  it("a tin needs no date", () => {
    expect(dateWord({ needsExpiry: false, usualShelfDays: null })).toBe("no date needed");
    expect(dateWord({ needsExpiry: false, usualShelfDays: 30 })).toBe("no date needed");
  });
});
