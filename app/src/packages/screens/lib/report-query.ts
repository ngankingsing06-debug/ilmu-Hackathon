import { addDays } from "../../day/index.js";

export type ReportPeriod = { from: string; to: string };
export type ReportQuery = { days?: string; range?: string; from?: string; to?: string; scope?: string };
export type ReportProduct = { id: number; name: string; category: string | null };
export type ReportScope = { productId: number | null; category: string | null; label: string; value: string };

const dayMs = 86_400_000;
const dayTime = (day: string) => Date.parse(day + "T00:00:00Z");
export const reportDays = (period: ReportPeriod) => (dayTime(period.to) - dayTime(period.from)) / dayMs + 1;
const dateValid = (date: string) => /^\d{4}-\d{2}-\d{2}$/.test(date) && Number.isFinite(dayTime(date))
  && new Date(dayTime(date)).toISOString().slice(0, 10) === date;

/** The day after the same date `months` earlier (the 31st of a shorter month is its last day): 1 month to 30 Nov is 31 Oct – 30 Nov. */
function monthsBack(today: string, months: number): string {
  const [y, m, d] = today.split("-").map(Number) as [number, number, number];
  const first = new Date(Date.UTC(y, m - 1 - months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  first.setUTCDate(Math.min(d, last));
  return addDays(first.toISOString().slice(0, 10), 1);
}

/** The ranges counted back from today by the calendar (pic/reports-trend/06): 1 month is the default. */
const CALENDAR: Record<string, number> = { "1m": 1, "6m": 6, "1y": 12 };

export function reportPeriod(query: ReportQuery, today: string) {
  // days=28 and days=56 still read (older links); the filters offer 7 days, 1 month, 6 months and 1 year.
  const days = query.days === "7" ? 7 : query.days === "56" ? 56 : query.days === "28" ? 28 : null;
  const month = today.slice(0, 7) + "-01";
  const calendar = query.range && Object.hasOwn(CALENDAR, query.range) ? query.range : days === null ? "1m" : null;
  const fallback = calendar ? { from: monthsBack(today, CALENDAR[calendar]!), to: today } : { from: addDays(today, 1 - days!), to: today };
  const preset = calendar ?? String(days);
  const range = query.range === "month" || query.range === "last-month" || query.range === "custom" ? query.range : preset;
  const from = query.from ?? "";
  const to = query.to ?? "";
  if (range === "custom") {
    const period = { from, to };
    if (dateValid(from) && dateValid(to) && from <= to && to <= today && reportDays(period) <= 366)
      return { range, period, error: null };
    return { range: preset, period: fallback, error: "Choose valid dates up to today, within 366 days." };
  }
  if (range === "month") return { range, period: { from: month, to: today }, error: null };
  if (range === "last-month") {
    const to = addDays(month, -1);
    return { range, period: { from: to.slice(0, 7) + "-01", to }, error: null };
  }
  return { range, period: fallback, error: null };
}

export function reportScope(value: string | undefined, products: ReportProduct[]): ReportScope {
  const match = products.find(({ id }) => value === "product:" + id);
  if (match) return { productId: match.id, category: null, value: value!, label: match.name };
  const matchCategory = products.find(({ category }) => category && "category:" + category === value)?.category;
  if (matchCategory) return { productId: null, category: matchCategory, label: matchCategory, value: value! };
  return { productId: null, category: null, label: "All products", value: "" };
}
