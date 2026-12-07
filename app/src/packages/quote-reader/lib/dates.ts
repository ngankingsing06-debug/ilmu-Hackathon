/** Whether some words hold a given date, read from today ("Tuesday", "5/12", "5 Dec", "下个星期二", "lead time 7 hari"). */
import { normalise, saysArrival } from "./words.js";

export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
const weekdayOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();

export function realDate(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return false;
  const [y, m, d] = text.split("-").map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d!));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m! - 1 && date.getUTCDate() === d;
}

/** Day/month written with digits ("5/12", "05-12-2026"): read day first, as in Malaysia. */
const DAY_MONTH = /\b(\d{1,2})[/.-](\d{1,2})(?:[/.-]\d{2,4})?\b/g;
const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const MONTH_NAME = /\b(\d{1,2})\s*(jan|feb|mac|mar|apr|may|mei|jun|jul|aug|ogos|sep|oct|okt|nov|dec|dis)[a-z]*\b/gi;
const MALAY_MONTH: Record<string, string> = { mac: "mar", mei: "may", ogos: "aug", okt: "oct", dis: "dec" };
const CHINESE_DATE = /(?:\d{4}年)?(\d{1,2})月(\d{1,2})[日号]/g;
const WEEKDAYS: [RegExp, number][] = [
  [/\b(sunday|sun|ahad)\b/, 0], [/\b(monday|mon|isnin)\b/, 1], [/\b(tuesday|tue|tues|selasa)\b/, 2],
  [/\b(wednesday|wed|rabu)\b/, 3], [/\b(thursday|thu|thurs|khamis)\b/, 4], [/\b(friday|fri|jumaat)\b/, 5], [/\b(saturday|sat|sabtu)\b/, 6],
];
const CHINESE_WEEKDAY = /(下个?|下下个?)?(?:星期|礼拜|周)([一二三四五六日天])/g;
const CHINESE_DAYS: Record<string, number> = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5, 六: 6, 日: 0, 天: 0 };

/** The next such weekday after today (1–7 days ahead). */
const nextWeekday = (today: string, weekday: number) => addDays(today, ((weekday - weekdayOf(today) + 7) % 7) || 7);
/** That weekday in the calendar week after this one (weeks start on Monday): "下个星期二". */
const weekdayNextWeek = (today: string, weekday: number) => {
  const monday = addDays(today, -((weekdayOf(today) + 6) % 7) + 7);
  return addDays(monday, (weekday + 6) % 7);
};

/**
 * The words hold this date: every date the words name must be it. A weekday is the next such day after today
 * ("next Tuesday" may also be the one a week later); "下个星期二" is Tuesday of next calendar week; "5/12",
 * "5 Dec" and "12月5日" match day and month; "tomorrow"/"esok"/"明天" is today + 1; "lusa"/"后天" + 2;
 * "lead time 7 hari" today + 7. Words with none of these hold no date.
 */
export function saysDate(evidence: string, value: string, today: string): boolean {
  const words = normalise(evidence);
  const [, m, d] = value.split("-").map(Number);
  const checks: boolean[] = [];
  for (const match of words.matchAll(DAY_MONTH)) checks.push(Number(match[1]) === d && Number(match[2]) === m);
  for (const match of words.matchAll(MONTH_NAME)) {
    const name = match[2]!.toLowerCase().slice(0, 4);
    const month = MONTHS.indexOf(MALAY_MONTH[name] ?? name.slice(0, 3)) + 1;
    checks.push(Number(match[1]) === d && month === m);
  }
  for (const match of words.matchAll(CHINESE_DATE)) checks.push(Number(match[1]) === m && Number(match[2]) === d);
  for (const [pattern, weekday] of WEEKDAYS) {
    if (!pattern.test(words)) continue;
    const next = nextWeekday(today, weekday);
    checks.push(value === next || (/\bnext\b|\bdepan\b/.test(words) && value === addDays(next, 7)));
  }
  for (const match of words.matchAll(CHINESE_WEEKDAY)) {
    const weekday = CHINESE_DAYS[match[2]!]!;
    checks.push(match[1] === undefined ? value === nextWeekday(today, weekday) : match[1].startsWith("下下") ? value === addDays(weekdayNextWeek(today, weekday), 7) : value === weekdayNextWeek(today, weekday));
  }
  if (/\b(tomorrow|esok|besok)\b|明天|明日/.test(words)) checks.push(value === addDays(today, 1));
  if (/\blusa\b|后天/.test(words)) checks.push(value === addDays(today, 2));
  const lead = /(?:lead time|dalam|within|in)\s*(\d{1,2})\s*(?:hari|days?)|(\d{1,2})\s*(?:hari|days?|天)\s*(?:lagi|later|后|後|到)/.exec(words);
  if (lead) checks.push(value === addDays(today, Number(lead[1] ?? lead[2])));
  return checks.length > 0 && checks.every(Boolean);
}

/** How far ahead an arrival can sensibly be (days). */
const ARRIVAL_HORIZON_DAYS = 60;
const pad = (n: number) => String(n).padStart(2, "0");
/** Day and month as the next such date from today (this year, or next year when it has passed). */
const dayMonth = (today: string, d: number, m: number) => {
  const year = Number(today.slice(0, 4));
  const date = `${year}-${pad(m)}-${pad(d)}`;
  return realDate(date) ? (date < today ? `${year + 1}-${pad(m)}-${pad(d)}` : date) : null;
};

/** The dates some words could name, from today: every reading of each date word (checked by `saysDate` after). */
function candidates(words: string, today: string): string[] {
  const out: (string | null)[] = [];
  for (const m of words.matchAll(DAY_MONTH)) out.push(dayMonth(today, Number(m[1]), Number(m[2])));
  for (const m of words.matchAll(MONTH_NAME)) {
    const name = m[2]!.toLowerCase().slice(0, 4);
    out.push(dayMonth(today, Number(m[1]), MONTHS.indexOf(MALAY_MONTH[name] ?? name.slice(0, 3)) + 1));
  }
  for (const m of words.matchAll(CHINESE_DATE)) out.push(dayMonth(today, Number(m[2]), Number(m[1])));
  for (const [pattern, weekday] of WEEKDAYS) if (pattern.test(words)) out.push(nextWeekday(today, weekday), addDays(nextWeekday(today, weekday), 7));
  for (const m of words.matchAll(CHINESE_WEEKDAY)) {
    const weekday = CHINESE_DAYS[m[2]!]!;
    out.push(nextWeekday(today, weekday), weekdayNextWeek(today, weekday), addDays(weekdayNextWeek(today, weekday), 7));
  }
  for (const n of [1, 2]) out.push(addDays(today, n));
  const lead = /(?:lead time|dalam|within|in)\s*(\d{1,2})\s*(?:hari|days?)|(\d{1,2})\s*(?:hari|days?|天)\s*(?:lagi|later|后|後|到)/.exec(words);
  if (lead) out.push(addDays(today, Number(lead[1] ?? lead[2])));
  return [...new Set(out.filter((d): d is string => d !== null))];
}

/**
 * The arrival day a Supplier's message gives, read by code ("hantar Rabu", "星期三送到", "can deliver 8/12",
 * "esok sampai"): a clause with arrival words and exactly one day that every date word in it agrees on, from
 * today to 60 days ahead. Two clauses naming different days, or one naming two, give no day: never a guess.
 */
export function arrivalIn(text: string, today: string): { date: string; words: string } | null {
  const clauses = text.normalize("NFKC").split(/\r?\n|[,，。；;!！?？]+|\.(?=\s|$)/).map((c) => c.trim()).filter(Boolean);
  const found = new Map<string, string>();
  for (const clause of clauses) {
    if (!saysArrival(clause)) continue;
    const words = normalise(clause);
    const days = candidates(words, today).filter((d) => d >= today && d <= addDays(today, ARRIVAL_HORIZON_DAYS) && saysDate(clause, d, today));
    if (days.length === 1) found.set(days[0]!, clause);
    else if (days.length > 1) return null;
  }
  if (found.size !== 1) return null;
  const [date, words] = [...found][0]!;
  return { date, words };
}
