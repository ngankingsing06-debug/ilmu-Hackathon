// Dates and times on the Quotes screens, in the reader's language. Presentation only.
import { localeTags, type Locale } from "../locale";
import { dayLabel } from "../thumbs";

const TIME_ZONE = "Asia/Kuala_Lumpur";

/** "29 Nov" (no weekday). */
export const dayShort = (iso: string, locale: Locale) =>
  new Intl.DateTimeFormat(locale === "en" ? "en-GB" : localeTags[locale], { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));

/** "Tue, 1 Dec". */
export const dayWeek = (iso: string, locale: Locale) => dayLabel(iso, locale);

/** A timestamp → "9:20 pm" in the shop's time zone. */
export function timeOf(at: string | null, locale: Locale): string {
  if (!at) return "";
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat(locale === "en" ? "en-MY" : localeTags[locale], { hour: "numeric", minute: "2-digit", timeZone: TIME_ZONE }).format(d).toLowerCase();
}

/** Days between two ISO dates. */
export const daysApart = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);

/** "1,234.50", "1234.5" and "16,90" all read as numbers; anything else is NaN. */
export function parseAmount(raw: string): number | null {
  const s = raw.trim().replace(/^RM\s*/i, "").replace(/\s/g, "");
  if (s === "") return null;
  if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return Number(s.replace(/,/g, ""));
  if (/^\d+,\d{1,2}$/.test(s)) return Number(s.replace(",", "."));
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : Number.NaN;
}
