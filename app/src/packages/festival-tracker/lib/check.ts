/**
 * What code checks in ILMU's picks before anything is saved (research note 2026-12-07, "代码必须检查的要点"). ILMU
 * names list events by their id and writes words; it never gives a date: every date is the list's own (or the
 * code's, for Mid-Autumn). Pure.
 */
import { chineseNewYear, festivalKeyOf, midAutumn } from "../../festival-dates/index.js";
import type { HolidayEvent } from "./events.js";

export const ICONS = ["tree", "lantern", "moon", "lamp", "heart", "cake", "gift", "star", "calendar"] as const;
export type FestivalIcon = (typeof ICONS)[number];

export interface Blurb { en: string; zh: string; ms: string }

export interface TrackedFestival {
  key: string;
  year: number;
  name: string;
  /** The name on the card in each language (`en` is `name`). */
  names: Blurb;
  day1: string;
  sellingWeeks: number;
  icon: FestivalIcon;
  blurb: Blurb;
  tentative: boolean;
  /** The list's event the date came from ("computed" for Mid-Autumn). */
  sourceEvent: string;
}

export interface Refusal { name: string; reason: string }

const BLURB_MAX = 160;
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

/** A stable code for a festival the code does not know: "Valentine's Day" → "valentines-day". */
export function festivalSlug(name: string): string | null {
  const slug = name.toLowerCase().replace(/['’]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/, "");
  return /^[a-z][a-z0-9-]{1,39}$/.test(slug) ? slug : null;
}

/** Mid-Autumn of each year: in no holiday list, so the code adds it from the lunar calendar for ILMU to consider. */
export function computedEvents(fromYear: number, toYear: number): HolidayEvent[] {
  const out: HolidayEvent[] = [];
  for (let year = fromYear; year <= toYear; year++) {
    out.push({ uid: `computed:mid-autumn:${year}`, name: "Mid-Autumn Festival", day: midAutumn(year), tentative: false, kind: "computed" });
  }
  return out;
}

// A day the list adds around a festival is never its day 1 ("Hari Raya Puasa Holiday" is the day before in 2026).
const NOT_DAY_ONE = /\b(holiday|eve|day 2|second day|2nd day|replacement)\b/i;

const text = (value: unknown) => (typeof value === "string" ? value.replace(/\s+/g, " ").trim() : "");

/**
 * ILMU's answer (`{ festivals: [{ event_uid, name, name_zh, name_ms, selling_weeks, icon, blurb_en, blurb_zh, blurb_ms }] }`) checked
 * against the events it was given: what may be saved, and what was refused and why.
 */
export function checkPicks(answer: unknown, events: HolidayEvent[]): { festivals: TrackedFestival[]; refused: Refusal[] } {
  const picks = (answer as { festivals?: unknown })?.festivals;
  if (!Array.isArray(picks)) throw new Error("ILMU's answer has no festivals list");
  const byUid = new Map(events.map((e) => [e.uid, e]));
  const festivals: TrackedFestival[] = [];
  const refused: Refusal[] = [];
  for (const raw of picks as Record<string, unknown>[]) {
    const ev = byUid.get(text(raw?.event_uid));
    const name = text(raw?.name).slice(0, 80) || ev?.name || text(raw?.event_uid) || "(no name)";
    const refuse = (reason: string) => refused.push({ name, reason });
    if (!ev) { refuse("not an event in the list"); continue; }
    const year = Number(ev.day.slice(0, 4));
    const known = ev.kind === "computed" ? ev.uid.split(":")[1]! : festivalKeyOf(ev.name);
    if (known && ev.kind !== "computed" && NOT_DAY_ONE.test(ev.name)) { refuse(`"${ev.name}" is not the festival's first day`); continue; }
    if (known === "cny" && ev.day !== chineseNewYear(year)) { refuse(`Chinese New Year ${ev.day} is not the lunar new year ${chineseNewYear(year)}`); continue; }
    if (known === "christmas" && ev.day.slice(5) !== "12-25") { refuse(`Christmas on ${ev.day}`); continue; }
    if (known === "mid-autumn" && ev.kind !== "computed") { refuse("Mid-Autumn comes from the lunar calendar, not the list"); continue; }
    if (known === "deepavali" && (ev.day.slice(5) < "10-15" || ev.day.slice(5) > "11-15")) { refuse(`Deepavali on ${ev.day} is outside mid-October to mid-November`); continue; }
    const key = known ?? festivalSlug(ev.name);
    if (!key) { refuse("no code can be made from its name"); continue; }
    const weeks = Number(raw.selling_weeks);
    if (!Number.isInteger(weeks) || weeks < 1 || weeks > 8) { refuse("selling weeks must be a whole number from 1 to 8"); continue; }
    const blurb = { en: text(raw.blurb_en), zh: text(raw.blurb_zh), ms: text(raw.blurb_ms) };
    if (!blurb.en || !blurb.zh || !blurb.ms) { refuse("a card line is missing in English, Chinese or Malay"); continue; }
    if (Object.values(blurb).some((b) => b.length > BLURB_MAX)) { refuse(`a card line is longer than ${BLURB_MAX} characters`); continue; }
    if (festivals.some((f) => f.key === key && f.year === year)) { refuse(`${key} ${year} is picked twice`); continue; }
    const icon = (ICONS as readonly string[]).includes(text(raw.icon)) ? (text(raw.icon) as FestivalIcon) : "calendar";
    // A name missing in Chinese or Malay shows the English one: the card still reads.
    const names = { en: name, zh: text(raw.name_zh).slice(0, 80) || name, ms: text(raw.name_ms).slice(0, 80) || name };
    festivals.push({ key, year, name, names, day1: ev.day, sellingWeeks: weeks, icon, blurb, tentative: ev.tentative, sourceEvent: ev.kind === "computed" ? "computed" : ev.name });
  }
  // Hari Raya Haji comes 66–71 days after Hari Raya Aidilfitri of the same year.
  for (const haji of festivals.filter((f) => f.key === "haji")) {
    const raya = festivals.find((f) => f.key === "raya" && f.year === haji.year);
    const gap = raya ? daysBetween(raya.day1, haji.day1) : null;
    if (gap !== null && (gap < 66 || gap > 71)) {
      festivals.splice(festivals.indexOf(haji), 1);
      refused.push({ name: haji.name, reason: `Haji is ${gap} days after Raya, not 66–71` });
    }
  }
  return { festivals, refused };
}

/** The selling window of a tracked festival: the weeks before day 1. */
export function windowOf(f: Pick<TrackedFestival, "day1" | "sellingWeeks">): { from: string; to: string } {
  return { from: addDays(f.day1, -7 * f.sellingWeeks), to: addDays(f.day1, -1) };
}
