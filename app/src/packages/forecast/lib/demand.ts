import type { ForecastOptions, ProductDay } from "./types.js";

/** 8 pm. */
const DEFAULT_CLOSE_MINUTE = 20 * 60;
const DEFAULT_EARLY_MARGIN_MINUTES = 60;

/** Units sold on a day, optionally only up to and including a minute. */
export function unitsSold(day: ProductDay, upToMinute = Infinity): number {
  let sold = 0;
  for (const sale of day.sales) if (sale.minute <= upToMinute) sold += sale.quantity;
  return sold;
}

/**
 * F(T): over days that did NOT sell out, the mean of
 * (units sold up to and including minute T ÷ that day's total sold).
 * null when there is no such day with sales.
 */
export function shareSoldBy(days: ProductDay[], minute: number): number | null {
  let shares = 0;
  let count = 0;
  for (const day of days) {
    const total = unitsSold(day);
    if (total <= 0 || soldOutAt(day) !== null) continue;
    shares += unitsSold(day, minute) / total;
    count += 1;
  }
  return count === 0 ? null : shares / count;
}

/**
 * Minute of the sale at which cumulative units sold reached `produced`;
 * null when produced is null or the day did not sell out.
 */
export function soldOutAt(day: ProductDay): number | null {
  if (day.produced === null) return null;
  let sold = 0;
  for (const sale of [...day.sales].sort((a, b) => a.minute - b.minute)) {
    sold += sale.quantity;
    if (sold >= day.produced) return sale.minute;
  }
  return null;
}

/**
 * The Sell-out minute when the day sold out EARLY (at least `earlyMarginMinutes` before closing);
 * null when it did not sell out, or only did so in the last stretch before closing.
 */
export function earlySellOutAt(day: ProductDay, options: ForecastOptions = {}): number | null {
  const closeMinute = options.closeMinute ?? DEFAULT_CLOSE_MINUTE;
  const earlyMarginMinutes = options.earlyMarginMinutes ?? DEFAULT_EARLY_MARGIN_MINUTES;
  const minute = soldOutAt(day);
  return minute !== null && minute <= closeMinute - earlyMarginMinutes ? minute : null;
}

/**
 * True demand of a day: units sold, or sold ÷ F(soldOutAt) when the day sold out EARLY
 * (soldOutAt <= closeMinute − earlyMarginMinutes) and F is known and > 0.
 * `comparable` = other days of the same weekday; `fallback` (other weekdays) gives F when every
 * comparable day sold out too.
 */
export function estimateDemand(
  day: ProductDay,
  comparable: ProductDay[],
  options: ForecastOptions = {},
  fallback: ProductDay[] = [],
): number {
  const sold = unitsSold(day);
  const minute = earlySellOutAt(day, options);
  if (minute === null) return sold;
  const share = shareSoldBy(comparable, minute) ?? shareSoldBy(fallback, minute);
  return share !== null && share > 0 ? sold / share : sold;
}

/**
 * What an early Sell-out cost: true demand (sold ÷ F(soldOutAt), one decimal) minus what sold,
 * in whole units. null when the day did not sell out early or no ordinary day shows F.
 */
export function lostSales(
  day: ProductDay,
  comparable: ProductDay[],
  options: ForecastOptions = {},
): { soldOutAt: number; sold: number; demand: number; units: number } | null {
  const minute = earlySellOutAt(day, options);
  if (minute === null) return null;
  const share = shareSoldBy(comparable, minute);
  if (share === null || share <= 0) return null;
  const sold = unitsSold(day);
  const demand = Math.round((sold / share) * 10) / 10;
  return { soldOutAt: minute, sold, demand, units: Math.max(0, Math.round(demand - sold)) };
}
