// How Owner screens write money, times and amounts. Presentation only.

const MONEY = new Intl.NumberFormat("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** "RM 1,195.20": with thousands separators (build review round 1). */
export const rm = (n: number) => `RM ${MONEY.format(n)}`;
/** "1,195.20": the amount alone, for a sentence that writes "RM {due}" itself. */
export const money = (n: number) => MONEY.format(n);

/** "15:42" → "3:42 pm". */
export function clock12(hhmm: string): string {
  const [h, m] = hhmm.split(":").map(Number) as [number, number];
  return `${h % 12 === 0 ? 12 : h % 12}:${String(m).padStart(2, "0")} ${h < 12 ? "am" : "pm"}`;
}

/** Minutes after midnight → "8am", "12pm". */
export const hourLabel = (minute: number) => {
  const h = Math.floor(minute / 60);
  return `${h % 12 === 0 ? 12 : h % 12}${h < 12 ? "am" : "pm"}`;
};

/**
 * 6 pcs → "6", 2.5 kg → "2.5 kg", 1.235 kg → "1.24 kg". Pieces are whole: a part-egg short is one
 * more egg to buy (r4 nit 8). kg and l show at most 2 decimals (r5 nit 4).
 */
export const amount = (n: number, unit: string) => (unit === "pcs" || !unit ? `${Number.isInteger(n) ? n : Math.ceil(n - 1e-9)}` : `${Number(n.toFixed(2))} ${unit}`);

export const percent = (share: number) => `${Math.round(share * 100)}%`;

/** The last sentence of the planner's reasons: what it decided. */
export const decision = (reason: string) => reason.split(/(?<=\.)\s+(?=[A-Z0-9])/).at(-1)?.trim() ?? reason;

/** Big numbers on Today: whole ringgit, "RM 1,126". */
export const rmWhole = (n: number) => `RM ${Math.round(n).toLocaleString("en-MY")}`;

export const orderCode = (id: number) => `PO-${String(id).padStart(4, "0")}`;
export const returnCode = (id: number) => `RT-${String(id).padStart(4, "0")}`;
