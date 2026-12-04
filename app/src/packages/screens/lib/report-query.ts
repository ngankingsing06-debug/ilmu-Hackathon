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

export function reportPeriod(query: ReportQuery, today: string) {
  const days = query.days === "7" ? 7 : query.days === "56" ? 56 : 28;
  const month = today.slice(0, 7) + "-01";
  const fallback = { from: addDays(today, 1 - days), to: today };
  const range = query.range === "month" || query.range === "last-month" || query.range === "custom" ? query.range : String(days);
  const from = query.from ?? "";
  const to = query.to ?? "";
  if (range === "custom") {
    const period = { from, to };
    if (dateValid(from) && dateValid(to) && from <= to && to <= today && reportDays(period) <= 366)
      return { range, period, error: null };
    return { range: String(days), period: fallback, error: "Choose valid dates up to today, within 366 days." };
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
