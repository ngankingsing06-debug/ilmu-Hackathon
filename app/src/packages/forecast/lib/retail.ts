import { estimateDemand, unitsSold } from "./demand.js";
import type { ForecastOptions, ProductDay } from "./types.js";

/**
 * A shop's demand per day (ticket real-shop/08, spec M1a "Retail forecast for intermittent items").
 *
 * Every day in the 8 weeks before `asOf` that is not missing counts: a day without a sale of the item
 * is a 0, not a gap. Missing days (closed, never imported, out of stock) are left out.
 *
 * - A weekday on which the item sold on at least 1 in 4 of its known days takes its own 8-week mean
 *   (Sell-out days corrected, as in the bake plan).
 * - The other weekdays share one Croston/SBA rate over their days in date order: an item that sells
 *   now and then has no weekday shape worth learning, and one interval per weekday is too few.
 */
export interface DailyDemand {
  /** Expected units that day. */
  mean: number;
  /** Variance of that day's units: the weekday's sample variance, or the rate itself for Croston (Poisson). */
  variance: number;
  method: "mean" | "croston";
}

export interface RetailDemand {
  /** The demand on any date, by its weekday. */
  on(date: string): DailyDemand;
  /** Per weekday (0 = Sunday): how many known days, how many with a sale. */
  weekdays: { known: number; withSale: number; demand: DailyDemand }[];
  /** The days the Croston rate was taken over, and how many had a sale. */
  croston: { days: number; withSale: number; rate: number };
  /** Known days in the 8 weeks, and days left out as missing. */
  knownDays: number;
  missingDays: number;
}

const MS_PER_DAY = 86_400_000;
const WEEKS = 8;
/** Fewer than 1 sale in 4 days is intermittent (spec M1a). */
const FREQUENT = 1 / 4;
/** Croston's smoothing constant, and SBA's bias correction (1 − α/2). */
const ALPHA = 0.1;

const dayNumber = (date: string) => Date.parse(`${date}T00:00:00Z`) / MS_PER_DAY;
const weekdayOf = (n: number) => new Date(n * MS_PER_DAY).getUTCDay();

/**
 * Croston's method with the Syntetos–Boylan correction over a series of daily units. Started from the
 * series' own mean size and mean interval (a few weeks of history hold only a few intervals).
 */
export function crostonSba(series: number[]): number {
  const sales = series.filter((x) => x > 0);
  if (!sales.length) return 0;
  let size = sales.reduce((a, b) => a + b, 0) / sales.length;
  let interval = series.length / sales.length;
  let since: number | null = null;
  for (const x of series) {
    if (since !== null) since++;
    if (x <= 0) continue;
    if (since !== null) {
      size += ALPHA * (x - size);
      interval += ALPHA * (since - interval);
    }
    since = 0;
  }
  return (1 - ALPHA / 2) * (size / interval);
}

export function retailDemand(input: { history: ProductDay[]; asOf: string; missingDates?: string[]; options?: ForecastOptions }): RetailDemand {
  const asOf = dayNumber(input.asOf);
  const missing = new Set((input.missingDates ?? []).map(dayNumber));
  const byDay = new Map<number, ProductDay>();
  for (const d of input.history) byDay.set(dayNumber(d.date), d);

  // The 8 weeks before asOf, oldest first, known days only.
  const known: { n: number; day: ProductDay | null }[] = [];
  for (let n = asOf - 7 * WEEKS; n < asOf; n++) if (!missing.has(n)) known.push({ n, day: byDay.get(n) ?? null });

  const weekdays = [0, 1, 2, 3, 4, 5, 6].map((w) => {
    const days = known.filter((k) => weekdayOf(k.n) === w);
    const withSale = days.filter((k) => k.day && unitsSold(k.day) > 0).length;
    return { w, days, withSale, frequent: days.length > 0 && withSale / days.length >= FREQUENT };
  });

  const pool = known.filter((k) => !weekdays[weekdayOf(k.n)]!.frequent);
  const rate = crostonSba(pool.map((k) => (k.day ? unitsSold(k.day) : 0)));
  const croston: DailyDemand = { mean: rate, variance: rate, method: "croston" };

  const demand = weekdays.map(({ days, frequent }): DailyDemand => {
    if (!frequent) return croston;
    const selling = days.flatMap((k) => (k.day ? [k.day] : []));
    // Other weekdays show the usual shape of a day when every same weekday sold out.
    const others = known.filter((k) => k.day && weekdayOf(k.n) !== weekdayOf(days[0]!.n)).map((k) => k.day!);
    const values = days.map((k) => (k.day ? estimateDemand(k.day, selling.filter((s) => s !== k.day), input.options, others) : 0));
    const mean = values.reduce((a, b) => a + b, 0) / values.length;
    const variance = values.length > 1 ? values.reduce((a, v) => a + (v - mean) ** 2, 0) / (values.length - 1) : mean;
    return { mean, variance, method: "mean" };
  });

  return {
    on: (date) => demand[weekdayOf(dayNumber(date))]!,
    weekdays: weekdays.map((w, i) => ({ known: w.days.length, withSale: w.withSale, demand: demand[i]! })),
    croston: { days: pool.length, withSale: pool.filter((k) => k.day && unitsSold(k.day) > 0).length, rate },
    knownDays: known.length,
    missingDays: 7 * WEEKS - known.length,
  };
}

/** P(X ≤ k) for a Poisson(λ) count reaches `p` first at this k. */
function poissonQuantile(lambda: number, p: number): number {
  if (lambda <= 0) return 0;
  let k = 0;
  let term = Math.exp(-lambda);
  let cdf = term;
  while (cdf < p - 1e-12) {
    k++;
    term *= lambda / k;
    cdf += term;
  }
  return k;
}

/** z for the 90% service level (spec M1a: mean + 1.28σ). */
const Z90 = 1.28;

/**
 * The 90% point of total demand over some days (spec M1a "Service level"): the Poisson quantile when
 * every day is a Croston day (slow, lumpy items are not ordered at their average), otherwise the mean
 * plus 1.28 standard deviations (a Croston day adds its rate to the variance, as a Poisson count does).
 */
export function demandOver(days: DailyDemand[]): { level: number; mean: number; method: "poisson" | "normal" } {
  const mean = days.reduce((n, d) => n + d.mean, 0);
  if (days.every((d) => d.method === "croston")) return { level: poissonQuantile(mean, 0.9), mean, method: "poisson" };
  const variance = days.reduce((n, d) => n + d.variance, 0);
  return { level: mean + Z90 * Math.sqrt(variance), mean, method: "normal" };
}
