import type { QuoteField, QuoteReading } from "../index.js";

const FIELDS: QuoteField[] = ["unitPrice", "quantity", "deliveryFee", "freeDeliveryFrom", "minimumQuantity", "arrivesOn", "validUntil"];
/** Fields a Supplier often leaves out on purpose: their absence is not something to ask about. */
const OPTIONAL: QuoteField[] = ["quantity", "freeDeliveryFrom"];
const DATES: QuoteField[] = ["arrivesOn", "validUntil"];
/** How far ahead a delivery or a price can sensibly be (days). */
const HORIZON_DAYS = 60;

const words = (s: string) => s.normalize("NFKC").toLowerCase().replace(/\s+/g, " ").trim();
const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

function realDate(text: string): boolean {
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
const WEEKDAYS: [RegExp, number][] = [
  [/\b(sunday|sun|ahad|minggu)\b/i, 0], [/\b(monday|mon|isnin)\b/i, 1], [/\b(tuesday|tue|tues|selasa)\b/i, 2],
  [/\b(wednesday|wed|rabu)\b/i, 3], [/\b(thursday|thu|thurs|khamis)\b/i, 4], [/\b(friday|fri|jumaat)\b/i, 5], [/\b(saturday|sat|sabtu)\b/i, 6],
];

/**
 * The words hold this date: a weekday is the next such day after today; "5/12" and "5 Dec" match
 * day and month; "tomorrow" / "esok" is today + 1. Words with none of these hold no date.
 */
function saysDate(evidence: string, value: string, today: string): boolean {
  const [, m, d] = value.split("-").map(Number);
  const checks: boolean[] = [];
  for (const match of evidence.matchAll(DAY_MONTH)) checks.push(Number(match[1]) === d && Number(match[2]) === m);
  for (const match of evidence.matchAll(MONTH_NAME)) {
    const name = match[2]!.toLowerCase().slice(0, 4);
    const month = MONTHS.indexOf(MALAY_MONTH[name] ?? name.slice(0, 3)) + 1;
    checks.push(Number(match[1]) === d && month === m);
  }
  for (const [pattern, weekday] of WEEKDAYS) {
    if (!pattern.test(evidence)) continue;
    const ahead = ((weekday - new Date(`${today}T00:00:00Z`).getUTCDay() + 7) % 7) || 7;
    checks.push(value === addDays(today, ahead));
  }
  if (/\b(tomorrow|esok|besok)\b/i.test(evidence)) checks.push(value === addDays(today, 1));
  return checks.length > 0 && checks.every(Boolean);
}

/**
 * Dates written with "/" or "-" ("5/12", "05-12-2026"). A dot is left out on purpose: "8.90" is how
 * Suppliers write a price without "RM", and reading it as day 8 of month 90 dropped real prices.
 */
const SLASH_DATE = /\b(\d{1,2})[/-](\d{1,2})(?:[/-]\d{2,4})?\b/g;

/** The numbers written in some words (dates left out, so "5/12" is never a price of 12): "RM1,234.50" → 1234.5, "RM9.60/pcs" → 9.6, "8.90" → 8.9. */
function numbersIn(text: string): number[] {
  return (text.replace(SLASH_DATE, " ").replace(/(\d),(\d{3})/g, "$1$2").match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
}

/** The words hold this value: the number is written in them, or a fee of 0 is said to be free. */
function says(evidence: string, field: QuoteField, value: number): boolean {
  if (field === "deliveryFee" && value === 0 && /free|percuma|免/i.test(evidence)) return true;
  return numbersIn(evidence).some((n) => Math.abs(n - value) < 0.005);
}

/** A number the field can hold, or null. */
function number(field: QuoteField, value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  const ok =
    field === "deliveryFee" ? value >= 0 && value <= 10_000
    : field === "freeDeliveryFrom" ? value > 0 && value <= 1_000_000
    : value > 0 && value <= 100_000;
  return ok ? value : null;
}

export function parse(reply: string, context: { text: string; today: string }): QuoteReading | null {
  let raw: unknown;
  try {
    raw = JSON.parse(reply);
  } catch {
    return null;
  }
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const message = words(context.text);
  const reading: QuoteReading = {
    unitPrice: null, quantity: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null, arrivesOn: null, validUntil: null,
    evidence: {},
    missing: [],
  };
  for (const field of FIELDS) {
    const entry = (raw as Record<string, unknown>)[field];
    const { value, evidence } = (entry && typeof entry === "object" ? entry : {}) as { value?: unknown; evidence?: unknown };
    // The model must quote the words a value came from, and they must be in the message: no guessing.
    const backed = typeof evidence === "string" && words(evidence) !== "" && message.includes(words(evidence));
    let kept: number | string | null = null;
    if (backed && DATES.includes(field)) {
      kept = typeof value === "string" && realDate(value) && value >= context.today && value <= addDays(context.today, HORIZON_DAYS)
        && saysDate(evidence as string, value, context.today) ? value : null;
    } else if (backed) {
      const n = number(field, value);
      kept = n !== null && says(evidence as string, field, n) ? n : null;
    }
    (reading as unknown as Record<QuoteField, number | string | null>)[field] = kept;
    if (kept !== null) reading.evidence[field] = (evidence as string).trim();
    else if (!OPTIONAL.includes(field)) reading.missing.push(field);
  }
  return reading;
}
