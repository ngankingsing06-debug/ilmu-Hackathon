/**
 * Deterministic sales for the demo bakery (no randomness: the same date always gives the same
 * day). Patterns planted on purpose, so the system has something true to find:
 *  - Kaya roll sells out around 15:42 on four Tuesdays (three of the last four);
 *  - after it sells out, most of those customers buy a Pandan roll instead (Substitution);
 *  - 60% of Coffee buns are bought together with an Egg tart (bundle);
 *  - Chocolate muffin drops from 30 to 20 a day from 2 Nov (long-term decline).
 */
export const PRODUCTS = [
  { name: "Kaya roll", category: "roll", price: 2.8, demand: 56, phase: 0.5, spare: 4 },
  { name: "Pandan roll", category: "roll", price: 2.5, demand: 30, phase: 0.3, spare: 16 },
  { name: "Coffee bun", category: "bun", price: 3.5, demand: 40, phase: 0.6, spare: 4 },
  { name: "Egg tart", category: "tart", price: 2.2, demand: 45, phase: 0.2, spare: 4 },
  { name: "Butter croissant", category: "pastry", price: 4.5, demand: 25, phase: 0.8, spare: 4 },
  { name: "Chocolate muffin", category: "muffin", price: 4.0, demand: 30, phase: 0.4, spare: 4 },
] as const;

export type ProductName = (typeof PRODUCTS)[number]["name"];

export const KAYA_SELL_OUT_DAYS = ["2026-10-27", "2026-11-03", "2026-11-17", "2026-11-24"];
const KAYA_ON_SELL_OUT_DAY = 38;
const MUFFIN_DECLINES_FROM = "2026-11-02";
const OPEN = 8 * 60;
const SPAN = 690; // sales spread from 08:00 to 19:30

const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const isWeekend = (date: string) => weekday(date) === 0 || weekday(date) === 6;

/** Units customers want of a product on a date. */
export function demandOn(product: ProductName, date: string): number {
  const p = PRODUCTS.find((x) => x.name === product)!;
  const base = product === "Chocolate muffin" && date >= MUFFIN_DECLINES_FROM ? 20 : p.demand;
  return isWeekend(date) ? Math.round(base * 1.3) : base;
}

/** Units baked of a product on a date. */
export function producedOn(product: ProductName, date: string): number {
  if (product === "Kaya roll" && KAYA_SELL_OUT_DAYS.includes(date)) return KAYA_ON_SELL_OUT_DAY;
  return demandOn(product, date) + PRODUCTS.find((x) => x.name === product)!.spare;
}

export interface DemoReceipt {
  id: string;
  minute: number;
  lines: { product: ProductName; quantity: number; unitPrice: number }[];
}

const price = (product: ProductName) => PRODUCTS.find((x) => x.name === product)!.price;

export function receiptsOn(date: string): DemoReceipt[] {
  const receipts: DemoReceipt[] = [];
  const sell = (product: ProductName, tag: string, k: number, minute: number, also?: ProductName) => {
    const lines = [{ product, quantity: 1, unitPrice: price(product) }];
    if (also) lines.push({ product: also, quantity: 1, unitPrice: price(also) });
    receipts.push({ id: `${date}-${tag}-${k}`, minute, lines });
  };

  let tartsWithBuns = 0;
  PRODUCTS.forEach((p, index) => {
    if (p.name === "Egg tart") return; // sold below: with Coffee buns, then on their own
    const wanted = demandOn(p.name, date);
    const baked = producedOn(p.name, date);
    for (let k = 0; k < wanted; k++) {
      const minute = OPEN + Math.floor(((k + p.phase) * SPAN) / wanted);
      if (k >= baked) {
        // Sold out: three in four of these customers take a Pandan roll instead, the rest leave.
        if (p.name === "Kaya roll" && k % 4 !== 3) sell("Pandan roll", `${index}s`, k, minute);
        continue;
      }
      const withTart = p.name === "Coffee bun" && k % 5 < 3;
      if (withTart) tartsWithBuns++;
      sell(p.name, String(index), k, minute, withTart ? "Egg tart" : undefined);
    }
  });
  const tartsAlone = demandOn("Egg tart", date) - tartsWithBuns;
  for (let k = 0; k < tartsAlone; k++) sell("Egg tart", "t", k, OPEN + Math.floor(((k + 0.2) * SPAN) / tartsAlone));
  return receipts.sort((a, b) => a.minute - b.minute || a.id.localeCompare(b.id));
}

const two = (n: number) => String(n).padStart(2, "0");

/** The day's sales as the POS would export them. */
export function posCsv(dates: string[], mapLine: (line: DemoReceipt["lines"][number]) => { product: string; unitPrice: number } = (line) => line): string {
  const rows = ["receipt_id,sold_at,product,quantity,unit_price"];
  for (const date of dates) {
    for (const r of receiptsOn(date)) {
      const soldAt = `${date}T${two(Math.floor(r.minute / 60))}:${two(r.minute % 60)}:00+08:00`;
      for (const l of r.lines) {
        const { product, unitPrice } = mapLine(l);
        rows.push(`${r.id},${soldAt},${product},${l.quantity},${unitPrice.toFixed(2)}`);
      }
    }
  }
  return rows.join("\n") + "\n";
}

export function datesBetween(from: string, to: string): string[] {
  const dates: string[] = [];
  for (let t = Date.parse(`${from}T00:00:00Z`); t <= Date.parse(`${to}T00:00:00Z`); t += 86_400_000) {
    dates.push(new Date(t).toISOString().slice(0, 10));
  }
  return dates;
}
