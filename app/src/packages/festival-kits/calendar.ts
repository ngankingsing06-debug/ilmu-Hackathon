/**
 * The shop's festival calendar (ticket real-shop/15): Chinese New Year and Mid-Autumn computed from the lunar
 * calendar, Christmas fixed, and Hari Raya Aidilfitri, Hari Raya Haji and Deepavali from the gazetted list
 * until the Owner confirms each date once (moon sighting can move it). The dates themselves come from the
 * `festival-dates` package; this file adds the Owner's confirmations and the alert 8 weeks ahead. Pure: the
 * clock is passed in as `today`.
 */
import { chineseNewYear, festivalCalendar, midAutumn, type FestivalKey } from "../festival-dates/index.js";

export type { FestivalKey };

/** How long before a festival's day 1 the Owner is alerted (and Festival Kits are suggested). */
export const ALERT_WEEKS = 8;

/** The Owner's one-time confirmation of a gazetted (moon-sighted) date, possibly moved a day. */
export interface Confirmation {
  festival: FestivalKey;
  year: number;
  day1: string;
  by: string;
  at: string;
}

export interface FestivalDay {
  festival: FestivalKey;
  year: number;
  name: string;
  day1: string;
  how: "computed" | "gazetted" | "fixed";
  source: string;
  confirmed: { by: string; at: string } | null;
  /** A gazetted date nobody has confirmed yet. */
  needsConfirming: boolean;
}

export interface FestivalAlert extends FestivalDay {
  daysLeft: number;
  weeksLeft: number;
}

export const FESTIVAL_NAMES: Record<FestivalKey, string> = {
  cny: "Chinese New Year",
  raya: "Hari Raya Aidilfitri",
  haji: "Hari Raya Haji",
  "mid-autumn": "Mid-Autumn Festival",
  deepavali: "Deepavali",
  christmas: "Christmas",
};

const MOON_SIGHTED: FestivalKey[] = ["raya", "haji", "deepavali"];
const COMPUTED = "computed from the lunar calendar (new moon and solar term, China time)";

const days = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** Every festival of `year`, by date. A moon-sighted festival missing from the gazetted list appears once the Owner enters it. */
export function festivalYear(year: number, confirmations: Confirmation[] = []): FestivalDay[] {
  let gazetted: { festival: FestivalKey; day1: string; source: string }[] = [];
  try {
    gazetted = festivalCalendar(year, year).filter((f) => MOON_SIGHTED.includes(f.festival));
  } catch {
    // Past the gazetted list: only what the Owner enters.
  }
  const confirmed = (festival: FestivalKey) => confirmations.find((c) => c.festival === festival && c.year === year);
  const out: FestivalDay[] = [
    { festival: "cny", day1: chineseNewYear(year), how: "computed", source: COMPUTED },
    { festival: "mid-autumn", day1: midAutumn(year), how: "computed", source: COMPUTED },
    { festival: "christmas", day1: `${year}-12-25`, how: "fixed", source: "fixed date" },
  ].map((f) => ({ ...f, festival: f.festival as FestivalKey, year, name: FESTIVAL_NAMES[f.festival as FestivalKey], how: f.how as FestivalDay["how"], confirmed: null, needsConfirming: false }));
  for (const festival of MOON_SIGHTED) {
    const listed = gazetted.find((g) => g.festival === festival);
    const mine = confirmed(festival);
    if (!listed && !mine) continue;
    out.push({
      festival, year, name: FESTIVAL_NAMES[festival], day1: mine?.day1 ?? listed!.day1, how: "gazetted",
      source: mine ? (listed && listed.day1 !== mine.day1 ? `confirmed by ${mine.by} (gazetted ${listed.day1})` : `confirmed by ${mine.by}`) : listed!.source,
      confirmed: mine ? { by: mine.by, at: mine.at } : null, needsConfirming: !mine,
    });
  }
  return out.sort((a, b) => a.day1.localeCompare(b.day1) || a.festival.localeCompare(b.festival));
}

/** The festivals from `today` (inclusive) to the end of next year, soonest first. */
export function upcomingFestivals(today: string, confirmations: Confirmation[] = []): FestivalDay[] {
  const year = Number(today.slice(0, 4));
  return [...festivalYear(year, confirmations), ...festivalYear(year + 1, confirmations)].filter((f) => f.day1 >= today);
}

/** Festivals whose day 1 is at most 8 weeks away and not yet here: the Owner's alert and the time to suggest kits. */
export function festivalAlerts(today: string, confirmations: Confirmation[] = []): FestivalAlert[] {
  return upcomingFestivals(today, confirmations).flatMap((f) => {
    const daysLeft = days(today, f.day1);
    return daysLeft > 0 && daysLeft <= ALERT_WEEKS * 7 ? [{ ...f, daysLeft, weeksLeft: Math.ceil(daysLeft / 7) }] : [];
  });
}
