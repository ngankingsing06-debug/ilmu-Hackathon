/** How dates, quantities and money read in a message on a Supplier's phone. */

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"] as const;
const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

interface Day {
  year: number;
  month: number;
  day: number;
  /** Whole days since 1970-01-01, counted in UTC so no time zone can shift a date. */
  epochDay: number;
}

function parseDay(value: string, what: string): Day {
  const match = ISO_DAY.exec(value);
  if (match) {
    const year = Number(match[1]);
    const month = Number(match[2]);
    const day = Number(match[3]);
    const utc = new Date(Date.UTC(year, month - 1, day));
    // Date.UTC rolls 2026-02-30 over to March; a real date survives the round trip.
    if (utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day) {
      return { year, month, day, epochDay: utc.getTime() / MS_PER_DAY };
    }
  }
  throw new Error(`${what} must be a real date written as YYYY-MM-DD; got "${value}"`);
}

/** "2026-12-02" → "2 Dec 2026". Throws when `value` is not a real YYYY-MM-DD date. */
export function formatDate(value: string, what: string): string {
  const { year, month, day } = parseDay(value, what);
  return `${day} ${MONTHS[month - 1]} ${year}`;
}

/**
 * Whole days since 1970-01-01 for a YYYY-MM-DD date, counted in UTC. Subtract two of these to
 * get the whole days between two dates. Throws when `value` is not a real YYYY-MM-DD date.
 */
export function epochDay(value: string, what: string): number {
  return parseDay(value, what).epochDay;
}

/** 50 → "50", 12.5 → "12.5". At most 3 decimals. Throws unless the quantity is a positive number. */
export function formatQuantity(quantity: number, what: string): string {
  if (!Number.isFinite(quantity) || quantity <= 0) {
    throw new Error(`${what} must be a positive number; got ${quantity}`);
  }
  return String(Number(quantity.toFixed(3)));
}

/** Money is compared and subtracted in whole sen so 18.5 − 17.2 is exactly 1.30. */
export function toSen(amount: number): number {
  return Math.round(amount * 100);
}

/** 320 sen → "RM 3.20". */
export function formatSen(sen: number): string {
  return `RM ${(sen / 100).toFixed(2)}`;
}

/** How a price is said for a unit in a message: "each" for pieces, "per kg", "per litre". */
export function perUnit(unit: string): string {
  return unit === "pcs" ? "each" : unit === "l" ? "per litre" : `per ${unit}`;
}
