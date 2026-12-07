// Recipes by festival (pic/v3-customer/01, screens 1 and 2). Presentation only: the kits and their festival days
// come from the shop's Festival Kits (ticket real-shop/15).
import { localeTags, type Locale } from "../locale";

/** Each festival's name in English (translated on screen), as on the Owner's kits page. */
export const FESTIVAL_NAMES: Record<string, string> = { cny: "Chinese New Year", raya: "Hari Raya Aidilfitri", haji: "Hari Raya Haji", "mid-autumn": "Mid-Autumn Festival", deepavali: "Deepavali", christmas: "Christmas" };

/** A picture for each festival's chip. */
export const FESTIVAL_PICTURES: Record<string, string> = { cny: "🧧", raya: "🌙", haji: "🕌", "mid-autumn": "🥮", deepavali: "🪔", christmas: "🎄" };

export interface FestivalGroup<K> {
  festival: string;
  day: string;
  kits: K[];
}

/** The kits grouped by festival (and its day), soonest first; the kits keep the order they came in. */
export function kitsByFestival<K extends { festival: string; festivalDay: string }>(kits: K[]): FestivalGroup<K>[] {
  const groups = new Map<string, FestivalGroup<K>>();
  for (const k of kits) {
    const key = `${k.festivalDay} ${k.festival}`;
    const group = groups.get(key) ?? { festival: k.festival, day: k.festivalDay, kits: [] };
    group.kits.push(k);
    groups.set(key, group);
  }
  return [...groups.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/** "Sat 6 Feb": a festival's day (a plain date). */
export const festivalDate = (day: string, locale: Locale) =>
  new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));

/** "cake" for one, "cakes" for more: the kit's batch unit (to translate) for its count. */
export const batchUnitFor = (n: number, unit: "pieces" | "cakes") => (n === 1 ? (unit === "cakes" ? "cake" : "piece") : unit);
