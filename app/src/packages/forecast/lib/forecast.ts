import { earlySellOutAt, estimateDemand, unitsSold } from "./demand.js";
import { retailDemand } from "./retail.js";
import type { ForecastOptions, ProductDay, ProductForecast } from "./types.js";

const MS_PER_DAY = 24 * 60 * 60 * 1000;
const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"] as const;

/** Same weekdays the base demand is taken over (proposal §7 ②: "the last 4–8 same weekdays"). */
const BASE_WEEKS = 8;
const TREND_WINDOW_DAYS = 14;
const TREND_MIN = 0.8;
const TREND_MAX = 1.2;
/** Same weekdays that count as evidence for baking more, and how many of them must have sold out early. */
const EVIDENCE_WEEKS = 4;
const SELL_OUTS_TO_RAISE = 3;
const DEFAULT_MAX_STEP = 0.2;

/** Day number (days since 1970-01-01) of a YYYY-MM-DD date, read as UTC so no timezone can shift it. */
function dayNumber(date: string): number {
  const [year, month, dayOfMonth] = date.split("-").map(Number);
  return Date.UTC(year ?? NaN, (month ?? NaN) - 1, dayOfMonth ?? NaN) / MS_PER_DAY;
}

function median(values: number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  const upper = sorted[middle] ?? 0;
  return sorted.length % 2 === 1 ? upper : ((sorted[middle - 1] ?? 0) + upper) / 2;
}

/**
 * Round up to whole units, ignoring binary floating-point dust:
 * 50 × 1.1 is 55.00000000000001 in a computer and must still plan 55, not 56.
 */
function wholeUnits(value: number): number {
  return Math.ceil(value - 1e-9);
}

/** A number for a reason sentence: whole when it is whole, otherwise one decimal. */
function show(value: number): string {
  return String(Math.round(value * 10) / 10);
}

/** Like `show`, but a slow item's 0.25 a day keeps two decimals. */
function small(value: number): string {
  return value < 1 ? String(Math.round(value * 100) / 100) : show(value);
}

/**
 * Trend factor: units sold over ALL days in the 14 days before the target ÷ the 14 days before that,
 * capped to 0.8–1.2; 1 when the earlier window has no sales. Says so in `reasons` when it is not 1.
 * Days with no POS import (`missing`) are unknown, so the windows are compared per day that has
 * sales data (review round 6, I-8).
 */
function trend(history: ProductDay[], target: number, reasons: string[], missing: Set<number>): number {
  let recent = 0;
  let earlier = 0;
  for (const day of history) {
    const daysBefore = target - dayNumber(day.date);
    if (daysBefore >= 1 && daysBefore <= TREND_WINDOW_DAYS) recent += unitsSold(day);
    else if (daysBefore > TREND_WINDOW_DAYS && daysBefore <= 2 * TREND_WINDOW_DAYS) earlier += unitsSold(day);
  }
  const knownDays = (from: number, to: number) => {
    let n = 0;
    for (let d = from; d <= to; d++) if (!missing.has(target - d)) n++;
    return n;
  };
  const recentDays = knownDays(1, TREND_WINDOW_DAYS);
  const earlierDays = knownDays(TREND_WINDOW_DAYS + 1, 2 * TREND_WINDOW_DAYS);
  if (earlier <= 0 || recentDays === 0 || earlierDays === 0) return 1;
  const ratio = recent / recentDays / (earlier / earlierDays);
  const factor = Math.min(TREND_MAX, Math.max(TREND_MIN, ratio));
  if (factor !== 1) {
    const capped = factor === ratio ? "" : ` (capped from ${Math.round(ratio * 100) / 100})`;
    reasons.push(
      `${show(recent)} sold in the last ${TREND_WINDOW_DAYS} days against ${show(earlier)} in the ${TREND_WINDOW_DAYS} days before: trend factor ${Math.round(factor * 100) / 100}${capped}.`,
    );
  }
  return factor;
}

/** How many of one product to put on the Bake Plan for `targetDate`, from its sales history. */
export function forecastProduct(input: {
  history: ProductDay[];
  targetDate: string;
  festiveFactor?: number;
  retail?: boolean;
  options?: ForecastOptions;
  /**
   * YYYY-MM-DD days whose POS sales were never imported. They are unknown, not days that sold
   * nothing: they are left out of the median, the evidence and the trend (review round 6, I-8).
   */
  missingDates?: string[];
  /**
   * A shop whose POS imports say which days they cover (ticket real-shop/08): every day in the 8 weeks
   * not in `missingDates` was open, so a day without a sale of this item counts as 0. Demand is the
   * 8-week mean, or a Croston/SBA rate for an item selling on fewer than 1 in 4 days; no trend factor.
   */
  zeroFill?: boolean;
}): ProductForecast {
  const options = input.options ?? {};
  const maxStep = options.maxStep ?? DEFAULT_MAX_STEP;
  const festiveFactor = input.festiveFactor ?? 1;
  const target = dayNumber(input.targetDate);
  const weekday = WEEKDAYS[new Date(target * MS_PER_DAY).getUTCDay()] ?? "day";
  const missingDates = [...new Set(input.missingDates ?? [])].sort();
  const missing = new Set(missingDates.map(dayNumber));
  const history = input.history.filter((day) => !missing.has(dayNumber(day.date)));
  const leftOut = missingDates.filter((d) => {
    const daysBefore = target - dayNumber(d);
    return daysBefore > 0 && daysBefore % 7 === 0 && daysBefore <= 7 * BASE_WEEKS;
  });

  // Calendar weeks, not rows: a week with no record leaves a gap instead of pulling in an older week.
  const withWeeksBack = history
    .map((day) => ({ day, daysBefore: target - dayNumber(day.date) }))
    .filter(({ daysBefore }) => daysBefore > 0 && daysBefore % 7 === 0 && daysBefore <= 7 * BASE_WEEKS)
    .sort((a, b) => a.daysBefore - b.daysBefore);
  const sameWeekdays = withWeeksBack.map(({ day }) => day);
  const model = input.zeroFill ? retailDemand({ history, asOf: input.targetDate, missingDates, options }) : null;

  if (model ? model.knownDays === 0 : sameWeekdays.length === 0) {
    return {
      demand: 0,
      planned: 0,
      baseMedian: 0,
      trendFactor: 1,
      festiveFactor,
      earlySellOuts: { count: 0, of: 0 },
      raisedBy: 0,
      reasons: [`No sales history on ${weekday}s before ${input.targetDate}: nothing to plan from.`],
    };
  }

  let baseMedian: number;
  let trendFactor = 1;
  const reasons: string[] = [];
  if (model) {
    const today = model.weekdays[new Date(target * MS_PER_DAY).getUTCDay()]!;
    baseMedian = today.demand.mean;
    reasons.push(today.demand.method === "mean"
      ? `Typical demand on the last ${today.known} ${weekday}s: ${small(baseMedian)} (mean; ${today.known - today.withSale} sold none).`
      : `Sells now and then (${model.croston.withSale} of ${model.croston.days} days): ${small(baseMedian)} a day (Croston/SBA).`);
    if (model.missingDays > 0) reasons.push(`${model.missingDays} of the last ${7 * BASE_WEEKS} days left out: closed, not imported or out of stock.`);
  } else {
    reasons.push(...leftOut.map((d) => `No POS sales were imported for ${d}: left out.`));
    // When every same weekday sold out, other recent weekdays still show the usual shape of a day.
    const otherWeekdays = history.filter((day) => {
      const daysBefore = target - dayNumber(day.date);
      return daysBefore > 0 && daysBefore % 7 !== 0 && daysBefore <= 7 * BASE_WEEKS;
    });
    const demands = sameWeekdays.map((day) =>
      estimateDemand(day, sameWeekdays.filter((other) => other !== day), options, otherWeekdays),
    );
    baseMedian = median(demands);
    reasons.push(
      `Typical demand on the last ${sameWeekdays.length} ${weekday}s: ${show(baseMedian)} (median, Sell-out days corrected).`,
    );
    trendFactor = trend(history, target, reasons, missing);
  }
  const demand = baseMedian * trendFactor;

  // Never decide from one day (proposal §7 ③): only the last few same weekdays are evidence.
  // A same weekday with no POS import is unknown, so the window reaches one week further back for
  // each one (a week with no record at all is still a gap: nothing was baked or sold).
  let evidenceWeeks = EVIDENCE_WEEKS;
  while (evidenceWeeks < BASE_WEEKS && leftOut.filter((d) => target - dayNumber(d) <= 7 * evidenceWeeks).length > evidenceWeeks - EVIDENCE_WEEKS) {
    evidenceWeeks++;
  }
  const lastWeeks = withWeeksBack.filter(({ daysBefore }) => daysBefore <= 7 * evidenceWeeks).map(({ day }) => day);
  const earlySellOuts = {
    count: lastWeeks.filter((day) => earlySellOutAt(day, options) !== null).length,
    of: lastWeeks.length,
  };
  const evidence = `${earlySellOuts.count} of the last ${earlySellOuts.of} ${weekday}s`;
  const producedLately = lastWeeks.flatMap((day) => (day.produced === null ? [] : [day.produced]));
  const estimated = lastWeeks.filter((day) => day.producedIsEstimate && day.produced !== null);
  if (estimated.length) {
    reasons.push(
      `Production on ${estimated.length} of the last ${lastWeeks.length} ${weekday}s is estimated from the usual ${show(median(estimated.map((d) => d.produced!)))} a day (before production was recorded).`,
    );
  }

  let toBake = demand;
  let raisedBy = 0;
  if (producedLately.length === 0) {
    reasons.push(input.retail
      ? `No stock availability recorded on the last ${earlySellOuts.of} ${weekday}s: plan follows recorded sales.`
      : `No production recorded on the last ${earlySellOuts.of} ${weekday}s: plan follows demand.`);
  } else {
    const usual = median(producedLately);
    const above = demand > usual + 1e-9;
    if (earlySellOuts.count >= SELL_OUTS_TO_RAISE && demand >= usual - 1e-9) {
      // On a Sell-out day what sold is only a floor for demand: when no ordinary day could measure
      // how much more it would sell, the plan still goes up one step.
      const step = usual * (1 + maxStep);
      toBake = above ? Math.min(demand, step) : step;
      raisedBy = usual > 0 ? toBake / usual - 1 : 0;
      // A shop has no bake plan: it keeps an amount on the shelf (review r4 nit).
      reasons.push(input.retail
        ? `Ran out early on ${evidence}: the usual ${show(usual)} on the shelf goes up ${Math.round(raisedBy * 100)}% to ${wholeUnits(toBake)}.`
        : `Sold out early on ${evidence}: plan raised ${Math.round(raisedBy * 100)}% (${show(usual)} → ${wholeUnits(toBake)}).`);
    } else if (above) {
      toBake = usual;
      reasons.push(input.retail
        ? `Demand ${show(demand)} is above the usual ${show(usual)} on the shelf, but it ran out early on only ${evidence}: kept at ${show(usual)}.`
        : `Demand ${show(demand)} is above the usual ${show(usual)}, but it sold out early on only ${evidence}: plan not raised.`);
    } else if (demand < usual) {
      reasons.push(input.retail
        ? `Demand ${show(demand)} is below the usual ${show(usual)} on the shelf: lowered to ${show(demand)}.`
        : `Demand ${show(demand)} is below the usual ${show(usual)}: plan lowered.`);
    }
  }

  // The festive factor comes last, after the cap: a festival is known in advance, not inferred from one day.
  const planned = wholeUnits(toBake * festiveFactor);
  if (festiveFactor !== 1) {
    reasons.push(`Festive factor ${show(festiveFactor)}: plan goes from ${wholeUnits(toBake)} to ${planned}.`);
  }

  return {
    demand,
    planned,
    baseMedian,
    trendFactor,
    festiveFactor,
    earlySellOuts,
    raisedBy,
    reasons,
  };
}
