// Ticket real-shop/15, criterion 1: the festival calendar for the year. CNY and Mid-Autumn come from the
// lunar computation; Raya, Haji and Deepavali from the gazetted list until the Owner confirms each once
// (a confirmed date wins: moon sighting can move it a day); the Owner's alert opens 8 weeks ahead. Expected
// dates are the research table (result/research/2026-12-05-datasets.md, section 5), not recomputed here.
import { describe, expect, test } from "vitest";
import { ALERT_WEEKS, festivalAlerts, festivalYear, upcomingFestivals, type Confirmation } from "../calendar.js";

const day = (list: { festival: string; day1: string }[], festival: string) => list.find((f) => f.festival === festival)?.day1;

describe("the calendar for a year", () => {
  test("2027: CNY 6 Feb and Mid-Autumn 15 Sep are computed; Raya, Haji, Deepavali come from the gazetted list and wait for the Owner", () => {
    const year = festivalYear(2027);
    expect(day(year, "cny")).toBe("2027-02-06");
    expect(day(year, "mid-autumn")).toBe("2027-09-15");
    expect(day(year, "raya")).toBe("2027-03-10");
    expect(day(year, "haji")).toBe("2027-05-17");
    expect(day(year, "deepavali")).toBe("2027-10-28");
    expect(day(year, "christmas")).toBe("2027-12-25");
    const by = (k: string) => year.find((f) => f.festival === k)!;
    expect(by("cny")).toMatchObject({ how: "computed", needsConfirming: false, confirmed: null });
    expect(by("christmas")).toMatchObject({ how: "fixed", needsConfirming: false });
    for (const k of ["raya", "haji", "deepavali"]) expect(by(k)).toMatchObject({ how: "gazetted", needsConfirming: true, confirmed: null });
    expect(year.map((f) => f.day1)).toEqual([...year.map((f) => f.day1)].sort());
  });

  test("a date the Owner confirmed wins over the gazetted list and is no longer asked about", () => {
    const confirmed: Confirmation[] = [{ festival: "raya", year: 2027, day1: "2027-03-11", by: "Owner", at: "2026-12-06T09:00:00+08:00" }];
    const raya = festivalYear(2027, confirmed).find((f) => f.festival === "raya")!;
    expect(raya).toMatchObject({ day1: "2027-03-11", needsConfirming: false, confirmed: { by: "Owner" } });
    // Another year's confirmation does not leak.
    expect(festivalYear(2026, confirmed).find((f) => f.festival === "raya")!.day1).toBe("2026-03-21");
  });

  test("a year past the gazetted list still has its computed and fixed festivals; the moon-sighted ones only once the Owner enters them", () => {
    const year = festivalYear(2028);
    expect(year.map((f) => f.festival).sort()).toEqual(["christmas", "cny", "mid-autumn"]);
    const withRaya = festivalYear(2028, [{ festival: "raya", year: 2028, day1: "2028-02-27", by: "Owner", at: "2027-12-01T09:00:00+08:00" }]);
    expect(day(withRaya, "raya")).toBe("2028-02-27");
  });
});

describe("the Owner's alert, 8 weeks ahead (clock injected as today)", () => {
  test("CNY 2027 (6 Feb) alerts from 12 Dec 2026, 56 days before, not on 11 Dec", () => {
    expect(ALERT_WEEKS).toBe(8);
    expect(festivalAlerts("2026-12-11").map((a) => a.festival)).not.toContain("cny");
    const on = festivalAlerts("2026-12-12").find((a) => a.festival === "cny");
    expect(on).toMatchObject({ day1: "2027-02-06", daysLeft: 56, weeksLeft: 8 });
  });

  test("on 6 Dec 2026 only Christmas is inside the 8 weeks; the alert ends on the festival's day 1", () => {
    expect(festivalAlerts("2026-12-06").map((a) => [a.festival, a.daysLeft])).toEqual([["christmas", 19]]);
    expect(festivalAlerts("2026-12-25").map((a) => a.festival)).not.toContain("christmas");
  });

  test("Raya 2027 alerts 8 weeks before the Owner's confirmed day 1, not the gazetted one", () => {
    const confirmed: Confirmation[] = [{ festival: "raya", year: 2027, day1: "2027-03-11", by: "Owner", at: "2026-12-06T09:00:00+08:00" }];
    expect(festivalAlerts("2027-01-13", confirmed).map((a) => a.festival)).not.toContain("raya");
    expect(festivalAlerts("2027-01-14", confirmed).find((a) => a.festival === "raya")).toMatchObject({ daysLeft: 56, needsConfirming: false });
  });

  test("upcoming festivals run across the new year, soonest first, from today", () => {
    const next = upcomingFestivals("2026-12-06");
    expect(next.slice(0, 3).map((f) => `${f.festival} ${f.day1}`)).toEqual(["christmas 2026-12-25", "cny 2027-02-06", "raya 2027-03-10"]);
    expect(next.every((f) => f.day1 >= "2026-12-06")).toBe(true);
  });
});
