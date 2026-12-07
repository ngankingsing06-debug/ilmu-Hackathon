// What code checks in ILMU's picks (research note 2026-12-07): every date is the list's own, a festival's extra
// days are never its day 1, the lunar new year and Christmas are checked against the calendar, and Haji must come
// 66–71 days after Raya. Events shaped as Google's "Holidays in Malaysia" ICS has them.
import { describe, expect, it } from "vitest";
import { checkPicks, computedEvents, festivalSlug, parseCalendarApi, parseIcs, type HolidayEvent } from "../index.js";

const ev = (uid: string, name: string, day: string, kind: HolidayEvent["kind"] = "public", tentative = false): HolidayEvent => ({ uid, name, day, kind, tentative });
const EVENTS = [
  ev("cny", "Chinese New Year's Day", "2027-02-06"),
  ev("cny2", "Second Day of Chinese New Year", "2027-02-07"),
  ev("val", "Valentine's Day", "2027-02-14", "observance"),
  ev("raya-hol", "Hari Raya Puasa Holiday", "2027-03-09", "public", true),
  ev("raya", "Hari Raya Puasa", "2027-03-10", "public", true),
  ev("haji", "Hari Raya Haji", "2027-05-17", "public", true),
  ev("labour", "Labour Day", "2027-05-01"),
  ev("diwali", "Diwali/Deepavali", "2027-10-28"),
  ev("xmas-eve", "Christmas Eve", "2027-12-24", "observance"),
  ev("xmas", "Christmas Day", "2027-12-25"),
  ...computedEvents(2027, 2027),
];
const pick = (event_uid: string, more: Record<string, unknown> = {}) => ({ event_uid, name: "x", selling_weeks: 3, icon: "star", blurb_en: "Cookies sell.", blurb_zh: "饼干好卖。", blurb_ms: "Biskut laku.", ...more });

describe("ILMU's picks are checked against the list", () => {
  it("takes the list's date, the tentative mark and a code for each festival", () => {
    const { festivals, refused } = checkPicks({ festivals: [pick("raya", { name: "Hari Raya", name_zh: "开斋节", name_ms: "Hari Raya", icon: "moon" }), pick("val", { name: "Valentine's", selling_weeks: 1, icon: "heart" })] }, EVENTS);
    expect(refused).toEqual([]);
    expect(festivals).toEqual([
      { key: "raya", year: 2027, name: "Hari Raya", names: { en: "Hari Raya", zh: "开斋节", ms: "Hari Raya" }, day1: "2027-03-10", sellingWeeks: 3, icon: "moon", blurb: { en: "Cookies sell.", zh: "饼干好卖。", ms: "Biskut laku." }, tentative: true, sourceEvent: "Hari Raya Puasa" },
      { key: "valentines-day", year: 2027, name: "Valentine's", names: { en: "Valentine's", zh: "Valentine's", ms: "Valentine's" }, day1: "2027-02-14", sellingWeeks: 1, icon: "heart", blurb: { en: "Cookies sell.", zh: "饼干好卖。", ms: "Biskut laku." }, tentative: false, sourceEvent: "Valentine's Day" },
    ]);
  });

  it("never takes a date that is not an event in the list", () => {
    expect(checkPicks({ festivals: [pick("made-up")] }, EVENTS).refused).toEqual([{ name: "x", reason: "not an event in the list" }]);
  });

  it("refuses a festival's extra day as its day 1 (2026: the Raya 'Holiday' is the day before)", () => {
    for (const uid of ["raya-hol", "cny2", "xmas-eve"]) expect(checkPicks({ festivals: [pick(uid)] }, EVENTS).festivals).toEqual([]);
  });

  it("checks Chinese New Year against the lunar calendar and Christmas against 25 December", () => {
    const wrong = [ev("cny", "Chinese New Year's Day", "2027-02-07"), ev("xmas", "Christmas Day", "2027-12-26")];
    const { festivals, refused } = checkPicks({ festivals: [pick("cny"), pick("xmas")] }, wrong);
    expect(festivals).toEqual([]);
    expect(refused.map((r) => r.reason)).toEqual(["Chinese New Year 2027-02-07 is not the lunar new year 2027-02-06", "Christmas on 2027-12-26"]);
  });

  it("takes Mid-Autumn only from the lunar calendar", () => {
    const { festivals } = checkPicks({ festivals: [pick("computed:mid-autumn:2027")] }, EVENTS);
    expect(festivals.map((f) => [f.key, f.day1, f.sourceEvent])).toEqual([["mid-autumn", "2027-09-15", "computed"]]);
    expect(checkPicks({ festivals: [pick("m")] }, [ev("m", "Mid-Autumn Festival", "2027-09-15")]).festivals).toEqual([]);
  });

  it("refuses Haji outside 66–71 days after Raya, and Deepavali outside mid-October to mid-November", () => {
    const moved = EVENTS.map((e) => (e.uid === "haji" ? { ...e, day: "2027-06-30" } : e.uid === "diwali" ? { ...e, day: "2027-12-01" } : e));
    const { festivals, refused } = checkPicks({ festivals: [pick("raya"), pick("haji"), pick("diwali")] }, moved);
    expect(festivals.map((f) => f.key)).toEqual(["raya"]);
    expect(refused.map((r) => r.reason)).toEqual(["Deepavali on 2027-12-01 is outside mid-October to mid-November", "Haji is 112 days after Raya, not 66–71"]);
  });

  it("refuses bad weeks, missing or long card lines and a second pick of the same festival; an unknown icon becomes the calendar", () => {
    const { festivals, refused } = checkPicks({ festivals: [
      pick("labour", { selling_weeks: 9 }), pick("diwali", { blurb_ms: "" }), pick("cny", { blurb_en: "x".repeat(161) }),
      pick("xmas", { icon: "rocket" }), pick("xmas"),
    ] }, EVENTS);
    expect(festivals.map((f) => [f.key, f.icon])).toEqual([["christmas", "calendar"]]);
    expect(refused.map((r) => r.reason)).toEqual([
      "selling weeks must be a whole number from 1 to 8", "a card line is missing in English, Chinese or Malay",
      "a card line is longer than 160 characters", "christmas 2027 is picked twice",
    ]);
  });

  it("refuses an answer without a festivals list", () => {
    expect(() => checkPicks({ dates: [] }, EVENTS)).toThrow("no festivals list");
  });

  it("makes stable codes from names", () => {
    expect(festivalSlug("Valentine's Day")).toBe("valentines-day");
    expect(festivalSlug("Hari Gawai Dayak (regional)")).toBe("hari-gawai-dayak-regional");
    expect(festivalSlug("中秋")).toBeNull();
  });
});

describe("the holiday list is read from Google's ICS file or its Calendar API", () => {
  it("reads an ICS file: folded lines, the tentative mark, observances and state holidays", () => {
    const ics = [
      "BEGIN:VCALENDAR", "X-WR-CALNAME:Holidays in Malaysia",
      "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20270310", "SUMMARY:Hari Raya Puasa (tentative)", "DESCRIPTION:Public holiday\\nDate is tentative and may", " change.", "UID:a@google.com", "END:VEVENT",
      "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20270214", "SUMMARY:Valentine's Day", "DESCRIPTION:Observance", "UID:b@google.com", "END:VEVENT",
      "BEGIN:VEVENT", "DTSTART;VALUE=DATE:20270601", "SUMMARY:Hari Gawai (regional holiday)", "DESCRIPTION:Public holiday in Sarawak", "UID:c@google.com", "END:VEVENT",
      "END:VCALENDAR",
    ].join("\r\n");
    expect(parseIcs(ics)).toEqual({ calendar: "Holidays in Malaysia", events: [
      { uid: "a@google.com", name: "Hari Raya Puasa", day: "2027-03-10", tentative: true, kind: "public" },
      { uid: "b@google.com", name: "Valentine's Day", day: "2027-02-14", tentative: false, kind: "observance" },
      { uid: "c@google.com", name: "Hari Gawai", day: "2027-06-01", tentative: false, kind: "regional" },
    ] });
    expect(() => parseIcs("<html>")).toThrow("not an ICS calendar");
  });

  it("reads the Calendar API's events list", () => {
    expect(parseCalendarApi({ summary: "Holidays in Malaysia", items: [{ id: "x", summary: "Diwali/Deepavali", description: "Public holiday", start: { date: "2027-10-28" } }, { summary: "no date" }] }))
      .toEqual({ calendar: "Holidays in Malaysia", events: [{ uid: "x", name: "Diwali/Deepavali", day: "2027-10-28", tentative: false, kind: "public" }] });
    expect(() => parseCalendarApi({ error: { code: 403 } })).toThrow("not a Calendar API events list");
  });
});
