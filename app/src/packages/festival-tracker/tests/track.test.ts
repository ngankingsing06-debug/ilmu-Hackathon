// The weekly run through the database: what ILMU picked and code passed is saved with the list's dates; a date the
// list moves keeps the date it moved from and waits for the Owner's tick again; a run that fails saves nothing and
// keeps what was there; only the Owner's jobs touch it; the run is due once a week.
import { describe, expect, it } from "vitest";
import { OWNER, STAFF, openDb } from "../../db/index.js";
import { confirmTrackedFestival, lastFestivalRun, trackFestivals, trackedFestivals, trackingDue, type FestivalPicker, type HolidayEvent, type HolidayFeed } from "../index.js";

const NOW = "2026-12-07T18:00:00Z"; // 02:00 on 8 Dec in Malaysia
const ev = (uid: string, name: string, day: string, tentative = false): HolidayEvent => ({ uid, name, day, tentative, kind: "public" });
const LIST = [
  ev("cny", "Chinese New Year's Day", "2027-02-06"), ev("val", "Valentine's Day", "2027-02-14"), ev("raya", "Hari Raya Puasa", "2027-03-10", true),
  ev("labour", "Labour Day", "2027-05-01"), ev("wesak", "Wesak Day", "2027-05-20"), ev("haji", "Hari Raya Haji", "2027-05-17", true),
  ev("merdeka", "Merdeka Day", "2027-08-31"), ev("msia", "Malaysia Day", "2027-09-16"), ev("diwali", "Diwali/Deepavali", "2027-10-28"),
  ev("xmas", "Christmas Day", "2027-12-25"), ev("xmas26", "Christmas Day", "2026-12-25"),
  // Past years: saved by code for the festivals ILMU picked, never shown to ILMU.
  ev("cny26", "Chinese New Year's Day", "2026-02-17"), ev("val26", "Valentine's Day", "2026-02-14"), ev("xmas25", "Christmas Day", "2025-12-25"),
];
const feed = (events: HolidayEvent[] | Error): HolidayFeed => ({
  source: "google-ics",
  async events(from, to) {
    if (events instanceof Error) throw events;
    return events.filter((e) => e.day >= from && e.day <= to);
  },
});
const line = (event_uid: string, name: string, selling_weeks: number, icon: string) => ({ event_uid, name, selling_weeks, icon, blurb_en: `${name} baking.`, blurb_zh: `${name} 烘焙。`, blurb_ms: `Bakar ${name}.` });
const picker = (festivals: unknown[]): FestivalPicker & { seen: HolidayEvent[][] } => {
  const seen: HolidayEvent[][] = [];
  return { model: "ilmu-mini-v3.3", seen, async pick(events) { seen.push(events); return { answer: { festivals } }; } };
};
const PICKS = [line("xmas26", "Christmas", 3, "tree"), line("cny", "CNY", 6, "lantern"), line("raya", "Hari Raya", 4, "moon"), line("computed:mid-autumn:2027", "Mid-Autumn", 4, "moon"), line("labour", "Labour Day", 1, "star")];

describe("tracking festivals from the holiday list", () => {
  it("saves the picks that pass with the list's dates, adds Mid-Autumn from the lunar calendar, and reads them back", async () => {
    const db = await openDb();
    const owner = db.as(OWNER);
    const p = picker(PICKS);
    const result = await trackFestivals(owner, { feed: feed(LIST), picker: p, now: NOW });
    expect(result).toMatchObject({ outcome: "saved", saved: 5, refused: [], moved: [] });
    expect(p.seen[0]!.find((e) => e.uid === "computed:mid-autumn:2027")?.day).toBe("2027-09-15");
    expect(p.seen[0]!.every((e) => e.day >= "2026-12-08")).toBe(true);
    // Last year's dates for the festivals picked: Christmas 2025, CNY 2026 and Mid-Autumn 2026 (not Valentine's: not picked).
    expect((await trackedFestivals(owner, { from: "2025-01-01", to: "2026-12-07" })).map((f) => [f.key, f.day1])).toEqual([
      ["mid-autumn", "2025-10-06"], ["christmas", "2025-12-25"], ["cny", "2026-02-17"], ["mid-autumn", "2026-09-25"],
      ["christmas", "2026-12-25"], // its selling weeks have started
    ]);
    const soon = await trackedFestivals(owner, { from: "2026-12-08", to: "2027-01-31" });
    expect(soon.map((f) => [f.key, f.day1, f.from, f.to, f.icon, f.blurb.zh, f.confirmed])).toEqual([
      ["christmas", "2026-12-25", "2026-12-04", "2026-12-24", "tree", "Christmas 烘焙。", false],
      ["cny", "2027-02-06", "2026-12-26", "2027-02-05", "lantern", "CNY 烘焙。", false],
    ]);
    expect(await lastFestivalRun(owner)).toMatchObject({ outcome: "saved", source: "google-ics", saved: 5 });
  });

  it("keeps a moved date's old day for the Owner, and the Owner's tick clears it", async () => {
    const db = await openDb();
    const owner = db.as(OWNER);
    await trackFestivals(owner, { feed: feed(LIST), picker: picker(PICKS), now: NOW });
    await confirmTrackedFestival(owner, { key: "raya", year: 2027, at: NOW });
    await confirmTrackedFestival(owner, { key: "cny", year: 2027, at: NOW });
    const sighted = LIST.map((e) => (e.uid === "raya" ? { ...e, day: "2027-03-11", tentative: false } : e));
    const later = "2026-12-14T18:00:00Z";
    const result = await trackFestivals(owner, { feed: feed(sighted), picker: picker(PICKS), now: later });
    expect(result.moved).toEqual([{ key: "raya", year: 2027, from: "2027-03-10", to: "2027-03-11" }]);
    const rows = await trackedFestivals(owner, { from: "2027-02-01", to: "2027-03-31" });
    expect(rows.map((f) => [f.key, f.day1, f.movedFrom, f.confirmed, f.tentative])).toEqual([["cny", "2027-02-06", null, true, false], ["raya", "2027-03-11", "2027-03-10", false, false]]);
    await confirmTrackedFestival(owner, { key: "raya", year: 2027, at: later });
    expect((await trackedFestivals(owner, { from: "2027-03-01", to: "2027-03-31" }))[0]).toMatchObject({ movedFrom: null, confirmed: true });
  });

  it("saves nothing when the list cannot be read, is cut short or ILMU fails, and keeps what was saved", async () => {
    const db = await openDb();
    const owner = db.as(OWNER);
    await trackFestivals(owner, { feed: feed(LIST), picker: picker(PICKS), now: NOW });
    expect(await trackFestivals(owner, { feed: feed(new Error("the holiday list answered 503")), picker: picker(PICKS), now: NOW })).toMatchObject({ outcome: "refused", reason: "the holiday list answered 503" });
    expect(await trackFestivals(owner, { feed: feed(LIST.slice(0, 3)), picker: picker(PICKS), now: NOW })).toMatchObject({ outcome: "refused", reason: "the list has only 3 events in the next 18 months" });
    const failing: FestivalPicker = { model: "ilmu-mini-v3.3", async pick() { return { failure: "ILMU could not be reached" }; } };
    expect(await trackFestivals(owner, { feed: feed(LIST), picker: failing, now: NOW })).toMatchObject({ outcome: "refused", reason: "ILMU could not be reached" });
    expect(await trackFestivals(owner, { feed: feed(LIST), picker: picker([line("made-up", "Made up", 2, "star")]), now: NOW }))
      .toMatchObject({ outcome: "refused", reason: "ILMU picked no festival that passed the checks", refused: [{ name: "Made up", reason: "not an event in the list" }] });
    // The five picks and next year's Christmas from the list.
    expect((await trackedFestivals(owner, { from: "2026-12-01", to: "2027-12-31" })).length).toBe(6);
    expect(await lastFestivalRun(owner)).toMatchObject({ outcome: "refused" });
  });

  it("is due once a week, and not again the same day after a refused run", async () => {
    const db = await openDb();
    const owner = db.as(OWNER);
    expect(await trackingDue(owner, NOW)).toBe(true);
    await trackFestivals(owner, { feed: feed(LIST), picker: picker(PICKS), now: NOW });
    expect(await trackingDue(owner, "2026-12-13T18:00:00Z")).toBe(false);
    expect(await trackingDue(owner, "2026-12-14T18:00:00Z")).toBe(true);
    await trackFestivals(owner, { feed: feed(new Error("the holiday list could not be reached")), picker: picker(PICKS), now: "2026-12-14T18:00:00Z" });
    expect(await trackingDue(owner, "2026-12-15T06:00:00Z")).toBe(false);
    expect(await trackingDue(owner, "2026-12-15T18:00:00Z")).toBe(true);
  });

  it("is the Owner's: Staff can neither run it nor read it, and the database says so too", async () => {
    const db = await openDb();
    const staff = db.as(STAFF);
    await expect(trackFestivals(staff, { feed: feed(LIST), picker: picker(PICKS), now: NOW })).rejects.toThrow("Only the Owner");
    await expect(staff.query("select * from tracked_festivals")).rejects.toThrow();
  });
});
