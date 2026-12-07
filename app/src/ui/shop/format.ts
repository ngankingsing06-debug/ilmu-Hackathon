// How the customer shop and the Staff "Online" tab write money, times and days. Presentation only.
import { localeTags, translate, type Locale } from "../locale";
import type { Arrives, Band } from "../../packages/customer-shop/index";

const ZONE = "Asia/Kuala_Lumpur";

const MONEY = new Intl.NumberFormat("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** "RM 1,195.20": with thousands separators (build review round 1). */
export const rm = (n: number) => `RM ${MONEY.format(n)}`;
/** "12.90": a price in a product row, where the column is narrow and every price is in ringgit (pic/v3-customer/02). */
export const plainMoney = (n: number) => MONEY.format(n);

/** "2026-12-07T11:00:00.000Z" → "7:00 pm" (Malaysia time). */
export const timeOf = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(localeTags[locale], { hour: "numeric", minute: "2-digit", hour12: true, timeZone: ZONE }).format(new Date(iso)).toLowerCase();

/** "16:00" → "4:00 pm". */
export const clockOf = (hhmm: string, locale: Locale) => timeOf(`2026-01-01T${hhmm}:00+08:00`, locale);

const dayIn = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);

/** "today", "tomorrow", or "Thu 10 Dec": the day of `iso` (a time, or a plain date) seen from `now`. */
export function dayOf(iso: string, now: Date, locale: Locale): string {
  const day = iso.length === 10 ? iso : dayIn(new Date(iso));
  const today = dayIn(now);
  const tomorrow = dayIn(new Date(now.getTime() + 86_400_000));
  if (day === today) return translate(locale, "today");
  if (day === tomorrow) return translate(locale, "tomorrow");
  return new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${day}T00:00:00Z`));
}

export const weekdayOf = (weekday: number, locale: Locale) =>
  new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2026, 0, 4 + weekday)));

export function serviceName(option: { kind: string; carrier?: string; service: string }, t: (text: string) => string): string {
  if (option.kind === "lalamove") {
    return t(option.service === "CAR" ? "Lalamove car" : option.service === "MOTORCYCLE" ? "Lalamove motorcycle" : "Lalamove");
  }
  const carrier = option.carrier?.trim();
  return carrier && !option.service.toLowerCase().includes(carrier.toLowerCase()) ? `${carrier} · ${option.service}` : option.service;
}

export function arrivesWords(arrives: Arrives, locale: Locale, now: Date): string {
  if (arrives.kind === "days") {
    return translate(locale, "Usually {min}–{max} working days", { min: arrives.min, max: arrives.max });
  }
  const time = timeOf(arrives.at, locale);
  if (arrives.kind === "today") return translate(locale, "Arrives today, about {time}", { time });
  return translate(locale, "Arrives {day}, about {time}", { day: dayOf(arrives.at, now, locale), time });
}

const BAND_WORDS = { in_stock: "In stock", few: "Few left", same_day: "Same day only", back: "Back {day}", out: "Sold out" } as const;

/** The availability band in words: never a count. */
export function bandWords(band: Band, backOn: string | null, locale: Locale): string {
  if (band === "back" && backOn) {
    const day = new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", timeZone: "UTC" }).format(new Date(`${backOn}T00:00:00Z`));
    return translate(locale, BAND_WORDS.back, { day });
  }
  const key = BAND_WORDS[band === "back" ? "out" : band];
  return translate(locale, key);
}

/**
 * A set's evidence line in the reader's language. It is stored in English when the set is published
 * ("6 in 10 receipts with the first item also have the second; across the shop, 2 in 10 do."); the numbers
 * are read back out of it and worded again with the items' names.
 */
export function evidenceWords(stored: string, a: string, b: string, locale: Locale): string {
  const m = /^(\d+) in (10|100) receipts .*; across the shop, (\d+) in (10|100) do\.$/.exec(stored.trim());
  if (!m) return stored;
  const share = (n: string, of: string) => translate(locale, of === "10" ? "{n} in 10" : "{n} in 100", { n });
  return translate(locale, "{c} receipts with {a} also have {b}; across the shop, {base} do.", { c: share(m[1]!, m[2]!), a, b, base: share(m[3]!, m[4]!) });
}
