import type { DayRange } from "./types.js";

const MS_PER_DAY = 86_400_000;

export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * MS_PER_DAY).toISOString().slice(0, 10);
export const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / MS_PER_DAY);
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

export function datesIn({ from, to }: DayRange): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}

export const inAny = (date: string, ranges: DayRange[]) => ranges.some((r) => r.from <= date && date <= r.to);

export interface Summary {
  /** Units a day, each weekday weighted the same when every weekday is there (else the plain mean). */
  mean: number;
  /** Sample variance of one day's units (the mean when there is one day). */
  variance: number;
  /** Known days, units sold on them, and days with a sale. */
  known: number;
  units: number;
  selling: number;
}

/**
 * Units a day over the known `dates` of a series. A window of 5 weeks with one weekday missing would
 * otherwise lean on the busy or quiet days it happens to hold, so each weekday counts the same.
 */
export function summarise(days: ReadonlyMap<string, number>, dates: string[]): Summary | null {
  const values: { w: number; units: number }[] = [];
  for (const d of dates) {
    const units = days.get(d);
    if (units !== undefined) values.push({ w: weekday(d), units });
  }
  if (!values.length) return null;
  const units = values.reduce((n, v) => n + v.units, 0);
  const plain = units / values.length;
  const byWeekday = [0, 1, 2, 3, 4, 5, 6].map((w) => values.filter((v) => v.w === w));
  const mean = byWeekday.every((g) => g.length)
    ? byWeekday.reduce((n, g) => n + g.reduce((s, v) => s + v.units, 0) / g.length, 0) / 7
    : plain;
  const variance = values.length > 1 ? values.reduce((n, v) => n + (v.units - plain) ** 2, 0) / (values.length - 1) : plain;
  return { mean, variance, known: values.length, units, selling: values.filter((v) => v.units > 0).length };
}

/** Several products' days added up: a day is known when any of them knows it. */
export function addUp(series: ReadonlyMap<string, number>[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const s of series) for (const [d, units] of s) out.set(d, (out.get(d) ?? 0) + units);
  return out;
}
