// The festival calendar the sample shop (and later ticket 15) uses. Expected dates are the table in
// result/research/2026-12-05-datasets.md, section 5 (gazetted list; Mid-Autumn checked against the
// Hong Kong Observatory lunar-date API): an independent source, not recomputed here.
import { describe, expect, test } from "vitest";
import { chineseNewYear, festivalCalendar, midAutumn } from "../festivals.js";

const NOTE_TABLE = {
  cny: { 2024: "2024-02-10", 2025: "2025-01-29", 2026: "2026-02-17", 2027: "2027-02-06" },
  midAutumn: { 2024: "2024-09-17", 2025: "2025-10-06", 2026: "2026-09-25", 2027: "2027-09-15" },
  raya: { 2024: "2024-04-10", 2025: "2025-03-31", 2026: "2026-03-21", 2027: "2027-03-10" },
  deepavali: { 2024: "2024-10-31", 2025: "2025-10-20", 2026: "2026-11-08", 2027: "2027-10-28" },
} as const;

describe("lunar festivals are computed, not typed in", () => {
  test.each([2024, 2025, 2026, 2027] as const)("Chinese New Year %i matches the research table", (year) => {
    expect(chineseNewYear(year)).toBe(NOTE_TABLE.cny[year]);
  });

  test.each([2024, 2025, 2026, 2027] as const)("Mid-Autumn %i matches the research table (HKO 八月十五)", (year) => {
    expect(midAutumn(year)).toBe(NOTE_TABLE.midAutumn[year]);
  });
});

describe("the calendar the generator uses", () => {
  test("every festival of 2024-2027 is there once a year, with the gazetted Islamic and Deepavali dates and where each came from", () => {
    const calendar = festivalCalendar(2024, 2027);
    for (const year of [2024, 2025, 2026, 2027] as const) {
      const of = (festival: string) => calendar.filter((f) => f.festival === festival && f.day1.startsWith(String(year)));
      expect(of("cny").map((f) => f.day1)).toEqual([NOTE_TABLE.cny[year]]);
      expect(of("mid-autumn").map((f) => f.day1)).toEqual([NOTE_TABLE.midAutumn[year]]);
      expect(of("raya").map((f) => f.day1)).toEqual([NOTE_TABLE.raya[year]]);
      expect(of("deepavali").map((f) => f.day1)).toEqual([NOTE_TABLE.deepavali[year]]);
      expect(of("christmas").map((f) => f.day1)).toEqual([`${year}-12-25`]);
    }
    expect(calendar.find((f) => f.festival === "cny")!.source).toMatch(/computed/);
    expect(calendar.find((f) => f.festival === "raya")!.source).toMatch(/gazetted/);
  });

  test("a year outside the gazetted list is refused for the moon-sighted festivals rather than guessed", () => {
    expect(() => festivalCalendar(2028, 2028)).toThrow(/2028/);
  });
});
