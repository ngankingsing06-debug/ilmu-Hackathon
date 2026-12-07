import { localeTags, translate, type Locale } from "./locale";

const DAY = 86_400_000;
const midnight = (iso: string) => new Date(`${iso}T00:00:00`).getTime();
const todayIso = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/**
 * An expiry or due date as people say it (UI polish): "Expired", "Today", "in 3 days" for the next two weeks,
 * "8 Dec" later this year, "Sep 2027" beyond. Never "2027-09-01".
 */
export function whenLabel(iso: string, locale: Locale, today: string = todayIso()): string {
  const days = Math.round((midnight(iso) - midnight(today)) / DAY);
  if (days < 0) return translate(locale, "Expired");
  if (days === 0) return translate(locale, "Today");
  if (days === 1) return translate(locale, "Tomorrow");
  if (days <= 14) return translate(locale, "in {count} days", { count: days });
  const d = new Date(`${iso}T00:00:00`);
  const sameYear = d.getFullYear() === new Date(`${today}T00:00:00`).getFullYear();
  return new Intl.DateTimeFormat(localeTags[locale], sameYear ? { day: "numeric", month: "short" } : { month: "short", year: "numeric" }).format(d)
    .replace(/\bSept\b/, "Sep"); // en-GB writes "Sept"; every other month is three letters
}

/** How soon, for colouring: "past", "soon" (within 7 days) or "later". */
export function howSoon(iso: string, today: string = todayIso()): "past" | "soon" | "later" {
  const days = Math.round((midnight(iso) - midnight(today)) / DAY);
  return days < 0 ? "past" : days <= 7 ? "soon" : "later";
}
