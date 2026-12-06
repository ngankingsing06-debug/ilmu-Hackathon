/**
 * Malaysian festivals the shop's sales follow, 2024-2027.
 *
 * Chinese New Year and Mid-Autumn are computed (lunar months placed by new moons and solar terms in
 * China time): month 1 is the lunar month containing the solar term Yushui (330°), month 8 the one
 * containing the autumn equinox (180°). Hari Raya Aidilfitri, Hari Raya Haji and Deepavali follow moon
 * sighting or a religious calendar, so they come from the gazetted list (research note
 * result/research/2026-12-05-datasets.md, section 5) and the Owner confirms them once (ticket 15).
 *
 * Shared by the sample shop (ticket 17, which re-exports it from sample-shop/festivals.ts), festival stock
 * (ticket 16) and the festival calendar (ticket 15). Pure: no database, no clock.
 */
import { newMoonOnOrBefore, solarTermDate } from "./lib/astronomy.js";

export type FestivalKey = "cny" | "raya" | "haji" | "mid-autumn" | "deepavali" | "christmas";

export interface Festival {
  festival: FestivalKey;
  name: string;
  /** Day 1 (Raya: the first of its two public-holiday days). */
  day1: string;
  source: string;
}

const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Day 1 of the first lunar month of `year`: the new moon on or before the solar term Yushui (330°). */
export function chineseNewYear(year: number): string {
  return newMoonOnOrBefore(solarTermDate(year, 330));
}

/** The 15th day of the 8th lunar month of `year`: month 8 starts with the new moon on or before the autumn equinox (180°). */
export function midAutumn(year: number): string {
  return addDays(newMoonOnOrBefore(solarTermDate(year, 180)), 14);
}

const GAZETTED_SOURCE: Record<number, string> = {
  2024: "gazetted list via timeanddate.com (secondary)",
  2025: "gazetted list via timeanddate.com (secondary)",
  2026: "gazetted list via Bank Muamalat's printed 2026 list (as planned)",
  2027: "gazetted list via FMM circular GI/15/2026 (subject to change)",
};

/** Raya day 1, Haji, Deepavali: research note table, section 5. */
const GAZETTED: Record<number, { raya: string; haji: string; deepavali: string }> = {
  2024: { raya: "2024-04-10", haji: "2024-06-17", deepavali: "2024-10-31" },
  2025: { raya: "2025-03-31", haji: "2025-06-07", deepavali: "2025-10-20" },
  2026: { raya: "2026-03-21", haji: "2026-05-27", deepavali: "2026-11-08" },
  2027: { raya: "2027-03-10", haji: "2027-05-17", deepavali: "2027-10-28" },
};

/** Every festival from `fromYear` to `toYear` (inclusive), by date. Refuses years the gazetted list does not cover. */
export function festivalCalendar(fromYear: number, toYear: number): Festival[] {
  const out: Festival[] = [];
  for (let year = fromYear; year <= toYear; year++) {
    const gazetted = GAZETTED[year];
    if (!gazetted) {
      throw new Error(`No gazetted Raya, Haji and Deepavali dates for ${year}: add them from the official list before using that year`);
    }
    const computed = "computed (new moon and solar term, China time); checked against the HKO lunar-date API in the research note";
    out.push(
      { festival: "cny", name: "Chinese New Year", day1: chineseNewYear(year), source: computed },
      { festival: "raya", name: "Hari Raya Aidilfitri", day1: gazetted.raya, source: GAZETTED_SOURCE[year]! },
      { festival: "haji", name: "Hari Raya Haji", day1: gazetted.haji, source: GAZETTED_SOURCE[year]! },
      { festival: "mid-autumn", name: "Mid-Autumn Festival", day1: midAutumn(year), source: computed },
      { festival: "deepavali", name: "Deepavali", day1: gazetted.deepavali, source: GAZETTED_SOURCE[year]! },
      { festival: "christmas", name: "Christmas", day1: `${year}-12-25`, source: "fixed date" },
    );
  }
  return out.sort((a, b) => a.day1.localeCompare(b.day1));
}

/**
 * The weeks before day 1 when home bakers buy for a festival: its selling window is
 * [day 1 − weeks × 7, day 1 − 1]. Team assumption for a Klang Valley baking-supplies shop (the sample
 * shop's model uses the same weeks); the Owner's own uplift rows (`festive_uplifts`) override it when
 * the festival is not in the sales history. Hari Raya Haji has no baking season of its own here.
 */
export const SELLING_WEEKS: Partial<Record<FestivalKey, number>> = { cny: 6, raya: 4, "mid-autumn": 4, deepavali: 3, christmas: 3 };

/** The short name the screens use ("CNY"), the same in every language the shop writes in. */
export const SHORT_NAME: Record<FestivalKey, string> = {
  cny: "CNY", raya: "Hari Raya", haji: "Hari Raya Haji", "mid-autumn": "Mid-Autumn", deepavali: "Deepavali", christmas: "Christmas",
};

export interface SellingWindow {
  festival: FestivalKey;
  day1: string;
  /** First and last day of the selling window (inclusive). */
  from: string;
  to: string;
}

/** The selling window of one festival day, or null for a festival without one. */
export function sellingWindow(f: Pick<Festival, "festival" | "day1">): SellingWindow | null {
  const weeks = SELLING_WEEKS[f.festival];
  return weeks ? { festival: f.festival, day1: f.day1, from: addDays(f.day1, -7 * weeks), to: addDays(f.day1, -1) } : null;
}

/**
 * Every selling window whose festival day 1 falls in `fromYear`..`toYear`, by date. Years the gazetted
 * list does not cover are skipped (never guessed): their Raya, Haji and Deepavali are unknown.
 */
export function sellingWindows(fromYear: number, toYear: number): SellingWindow[] {
  const out: SellingWindow[] = [];
  for (let year = fromYear; year <= toYear; year++) {
    if (!GAZETTED[year]) continue;
    for (const f of festivalCalendar(year, year)) {
      const w = sellingWindow(f);
      if (w) out.push(w);
    }
  }
  return out.sort((a, b) => a.from.localeCompare(b.from));
}

const NAMES: [FestivalKey, RegExp][] = [
  ["haji", /haji|aidiladha|adha|korban|qurban|哈芝|宰牲/i],
  ["cny", /\bcny\b|chinese new year|lunar new year|tahun baru cina|新年|春节|農曆|农历/i],
  ["raya", /raya|aidilfitri|fitri|lebaran|开斋|開齋/i],
  ["mid-autumn", /mid[- ]?autumn|mooncake|musim luruh|kuih bulan|中秋|月饼/i],
  ["deepavali", /deepavali|diwali|屠妖|排灯/i],
  ["christmas", /christmas|xmas|krismas|圣诞|聖誕/i],
];

/** Which festival an Owner's free-text season name ("CNY", "Raya 2027", "中秋") means; null when none. */
export function festivalKeyOf(name: string): FestivalKey | null {
  for (const [key, re] of NAMES) if (re.test(name)) return key;
  return null;
}
