import { addDays, addUp, datesIn, inAny, summarise } from "./days.js";
import type { FestivalDemandInput, ItemDemand, ItemSales, TrendSource, UpliftSource } from "./types.js";

/** Normal weeks: the 12 weeks before last year's window (other festivals' windows left out). */
export const NORMAL_WEEKS = 12;
/** Recent weeks without last year's festival: the 8 weeks the Buy list's forecast reads. */
export const RECENT_WEEKS = 8;
/**
 * The trend compares the 26 weeks before `asOf` with the same weeks a year back. Festival weeks are left
 * out in both years, which leaves only 3 to 4 weeks of an 8-week span in Malaysia's busy autumn (Mid-Autumn,
 * Deepavali, Christmas): too few for a steady figure.
 */
export const TREND_WEEKS = 26;
/** An item's own uplift needs this many units on at least this many normal days; else its category's. */
export const MIN_NORMAL_UNITS = 20;
export const MIN_SELLING_DAYS = 10;
/**
 * The trend counts purchase lines (how often an item is bought), not units: one trade carton of 40 would
 * swing a units ratio. An item's own ratio is weighted against its category's as if the category added
 * this many lines (credibility weighting), and a category's against the shop's the same way; an item with at
 * least this many lines last year is mostly its own.
 */
export const TREND_WEIGHT = 200;
/** Sold in the window, and in normal weeks at most this share of the window's rate: a festival-only item. */
export const FESTIVAL_ONLY_SHARE = 0.05;
/** A trend outside this range is a data problem, not a year: held to it. */
export const TREND_LIMITS = [0.5, 2] as const;
/** Last year's window counts as in the history when at least half of its days were imported. */
export const MIN_WINDOW_COVERAGE = 0.5;
/** Weeks compare with the same weekday a year back. */
const YEAR = 364;

const sameCategory = (a: string | null, b: string | null) => a !== null && b !== null && a.trim().toLowerCase() === b.trim().toLowerCase();
const clamp = (x: number) => Math.min(TREND_LIMITS[1], Math.max(TREND_LIMITS[0], x));

/**
 * Expected demand per item in the coming festival window (ticket real-shop/16, grilling-log Q52):
 * normal-week demand × last year's festival uplift × this year's trend × the window's days, plus what the
 * Festival Kits will sell. Pure: every number from the series it is given.
 *
 * - Uplift: last year's window against the 12 weeks before it (other festivals left out), each weekday
 *   weighted the same. An item that sells too little to judge alone takes its category's; an item sold
 *   only in the window has no uplift: last year's window rate is its demand.
 * - Trend: purchase lines in the 26 weeks before `asOf` against the same weeks a year back (same weekdays;
 *   festival weeks left out in both years); an item's own ratio weighted against its category's, the
 *   category's against the whole shop's.
 * - Without last year's festival in the history: recent normal weeks × the Owner's uplift for the
 *   category (no trend: recent weeks already carry it), and the source says so.
 */
export function predictFestivalDemand(input: FestivalDemandInput): { inHistory: boolean; shopTrend: number | null; items: ItemDemand[] } {
  const all = [...input.items, ...(input.others ?? [])];
  const known = addUp(all.map((s) => s.days));
  const windows = input.festivalWindows;
  const normalBefore = (from: string, weeks: number) => datesIn({ from: addDays(from, -7 * weeks), to: addDays(from, -1) }).filter((d) => !inAny(d, windows));
  const recent = normalBefore(input.asOf, RECENT_WEEKS);
  const lastDates = input.lastYear ? datesIn(input.lastYear) : [];
  const inHistory = lastDates.length > 0 && lastDates.filter((d) => known.has(d)).length >= MIN_WINDOW_COVERAGE * lastDates.length;
  const normalDates = inHistory ? normalBefore(input.lastYear!.from, NORMAL_WEEKS) : [];
  const trendDates = normalBefore(input.asOf, TREND_WEEKS).filter((d) => !inAny(addDays(d, -YEAR), windows));
  const days = datesIn(input.thisYear).length;
  const kitDemand = input.kitDemand ?? (() => 0);

  const categorySeries = new Map<string, Map<string, number>>();
  const categoryOf = (category: string | null) => {
    if (category === null) return null;
    const key = category.trim().toLowerCase();
    let series = categorySeries.get(key);
    if (!series) categorySeries.set(key, (series = addUp(all.filter((s) => sameCategory(s.category, category)).map((s) => s.days))));
    return series;
  };
  const linesOf = (s: ItemSales) => s.lines ?? s.days;
  const paired = (series: ReadonlyMap<string, number>) => {
    let now = 0;
    let before = 0;
    for (const d of trendDates) {
      const a = series.get(d);
      const b = series.get(addDays(d, -YEAR));
      if (a === undefined || b === undefined) continue;
      now += a;
      before += b;
    }
    return { now, before };
  };
  const shrink = (own: { now: number; before: number }, parent: number) => (own.now + TREND_WEIGHT * parent) / (own.before + TREND_WEIGHT);
  const shop = paired(addUp(all.map(linesOf)));
  const shopTrend = shop.before > 0 && shop.now > 0 ? shop.now / shop.before : null;
  const categoryTrends = new Map<string, { trend: number; before: number }>();
  const categoryTrend = (category: string | null) => {
    if (category === null || shopTrend === null) return null;
    const key = category.trim().toLowerCase();
    let t = categoryTrends.get(key);
    if (!t) {
      const own = paired(addUp(all.filter((s) => sameCategory(s.category, category)).map(linesOf)));
      categoryTrends.set(key, (t = { trend: shrink(own, shopTrend), before: own.before }));
    }
    return t;
  };
  const trendOf = (item: ItemSales): { trend: number; trendSource: TrendSource } => {
    if (shopTrend === null) return { trend: 1, trendSource: "recent" };
    const own = paired(linesOf(item));
    const category = categoryTrend(item.category);
    const trend = clamp(shrink(own, category?.trend ?? shopTrend));
    return { trend, trendSource: own.before >= TREND_WEIGHT ? "item" : category && category.before >= TREND_WEIGHT ? "category" : "shop" };
  };
  const upliftOf = (series: ReadonlyMap<string, number>) => {
    const normal = summarise(series, normalDates);
    const window = summarise(series, lastDates);
    return normal && window && normal.units >= MIN_NORMAL_UNITS && normal.selling >= MIN_SELLING_DAYS && normal.mean > 0 ? window.mean / normal.mean : null;
  };

  const items = input.items.map((item: ItemSales): ItemDemand => {
    const kits = Math.max(0, kitDemand(item.id, input.thisYear));
    const finish = (d: Omit<ItemDemand, "id" | "name" | "category" | "days" | "fromSales" | "kits" | "expected" | "daily"> & { daily: number }): ItemDemand => {
      const fromSales = d.daily * days;
      return { id: item.id, name: item.name, category: item.category, ...d, days, fromSales, kits, expected: fromSales + kits, daily: days ? (fromSales + kits) / days : 0 };
    };

    if (!inHistory) {
      const r = summarise(item.days, recent);
      const owner = input.ownerUplift(item.category);
      const uplift = owner ?? 1;
      const base = r?.mean ?? 0;
      return finish({
        source: owner === null ? "none" : "owner", base, uplift, lastYearDaily: 0, lastYearSold: 0, trend: 1, trendSource: "recent",
        daily: base * uplift, dailyVariance: (r?.variance ?? 0) * uplift * uplift, after: base,
      });
    }

    const normal = summarise(item.days, normalDates);
    const window = summarise(item.days, lastDates);
    const category = categoryOf(item.category);
    let { trend, trendSource } = trendOf(item);
    const lastYearDaily = window?.mean ?? 0;
    const lastYearSold = window?.units ?? 0;
    const scaled = (daily: number) => (window && window.mean > 0 ? window.variance * (daily / window.mean) ** 2 : daily);

    if (normal && window && window.units > 0 && normal.mean <= FESTIVAL_ONLY_SHARE * window.mean) {
      const daily = window.mean * trend;
      return finish({ source: "festival-only", base: normal.mean, uplift: null, lastYearDaily, lastYearSold, trend, trendSource, daily, dailyVariance: scaled(daily), after: normal.mean * trend });
    }

    // An item new since last year (or whose normal weeks were never imported): its recent weeks, raised as
    // its category was last festival, with no trend (recent weeks already carry it).
    const lastYear = normal !== null && normal.units + lastYearSold > 0;
    const base = lastYear ? normal.mean : summarise(item.days, recent)?.mean ?? 0;
    if (!lastYear) [trend, trendSource] = [1, "recent"];
    let uplift = lastYear ? upliftOf(item.days) : null;
    let source: UpliftSource = "item";
    if (uplift === null && category) [uplift, source] = [upliftOf(category), "category"];
    if (uplift === null) {
      const owner = input.ownerUplift(item.category);
      [uplift, source] = owner === null ? [1, "none"] : [owner, "owner"];
    }
    const daily = base * uplift * trend;
    return finish({ source, base, uplift, lastYearDaily, lastYearSold, trend, trendSource, daily, dailyVariance: scaled(daily), after: base * trend });
  });
  return { inHistory, shopTrend: inHistory ? shopTrend : null, items };
}
