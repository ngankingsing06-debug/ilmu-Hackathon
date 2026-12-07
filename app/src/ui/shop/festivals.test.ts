// Recipes by festival (pic/v3-customer/01, screens 1 and 2): the kits on offer grouped by their festival, soonest
// festival first, the kits of each in the order the shop offers them.
import { describe, expect, it } from "vitest";
import { batchUnitFor, kitsByFestival } from "./festivals";

const kit = (id: number, festival: string, festivalDay: string) => ({ id, festival, festivalDay });

describe("kits by festival", () => {
  it("groups the kits, soonest festival first", () => {
    const groups = kitsByFestival([kit(1, "christmas", "2026-12-25"), kit(2, "cny", "2027-02-06"), kit(3, "christmas", "2026-12-25"), kit(4, "raya", "2027-03-10")]);
    expect(groups.map((g) => [g.festival, g.day, g.kits.map((k) => k.id)])).toEqual([
      ["christmas", "2026-12-25", [1, 3]],
      ["cny", "2027-02-06", [2]],
      ["raya", "2027-03-10", [4]],
    ]);
  });

  it("puts a festival's sooner day first even when its kits come later", () => {
    const groups = kitsByFestival([kit(1, "raya", "2027-03-10"), kit(2, "cny", "2027-02-06")]);
    expect(groups.map((g) => g.festival)).toEqual(["cny", "raya"]);
  });

  it("is empty with no kits", () => {
    expect(kitsByFestival([])).toEqual([]);
  });
});

describe("festival names", () => {
  it("are in Chinese and Malay", async () => {
    const { isTranslated } = await import("../locale");
    const { FESTIVAL_NAMES } = await import("./festivals");
    expect(Object.values(FESTIVAL_NAMES).filter((n) => !isTranslated(n))).toEqual([]);
  });
});

describe("batch unit", () => {
  it("is singular for one and plural for more", () => {
    expect([batchUnitFor(1, "cakes"), batchUnitFor(2, "cakes"), batchUnitFor(1, "pieces"), batchUnitFor(24, "pieces")]).toEqual(["cake", "cakes", "piece", "pieces"]);
  });

  it("is in Chinese and Malay", async () => {
    const { isTranslated } = await import("../locale");
    expect(["cake", "piece"].filter((n) => !isTranslated(n))).toEqual([]);
  });
});
