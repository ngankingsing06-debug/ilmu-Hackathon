import type { Receipt, SellOut, Substitution } from "../index.js";
import { weekdayOf } from "./dates.js";

interface Sale {
  minute: number;
  quantity: number;
}

export function substitutionsIn(input: {
  receipts: Receipt[];
  sellOuts: SellOut[];
  categories: Record<string, string>;
  closeMinute: number;
  minRatio?: number;
  minDays?: number;
}): Substitution[] {
  const { receipts, sellOuts, categories, closeMinute, minRatio = 1.3, minDays = 3 } = input;

  /** Every sale on a day that has receipts: date → product → sales. */
  const salesByDay = new Map<string, Map<string, Sale[]>>();
  const products = new Set<string>();
  for (const receipt of receipts) {
    const day = salesByDay.get(receipt.date) ?? new Map<string, Sale[]>();
    salesByDay.set(receipt.date, day);
    for (const line of receipt.lines) {
      products.add(line.product);
      const sales = day.get(line.product) ?? [];
      sales.push({ minute: receipt.minute, quantity: line.quantity });
      day.set(line.product, sales);
    }
  }

  /** Units of a product sold on a day after `from`, up to and including closing. */
  const unitsAfter = (date: string, product: string, from: number): number => {
    let units = 0;
    for (const sale of salesByDay.get(date)?.get(product) ?? []) {
      if (sale.minute > from && sale.minute <= closeMinute) units += sale.quantity;
    }
    return units;
  };

  /** The days each product sold out: product → date → earliest Sell-out minute. */
  const soldOut = new Map<string, Map<string, number>>();
  for (const { date, product, minute } of sellOuts) {
    const days = soldOut.get(product) ?? new Map<string, number>();
    soldOut.set(product, days);
    days.set(date, Math.min(minute, days.get(date) ?? Infinity));
  }

  const found: Substitution[] = [];
  for (const [from, sellOutDays] of soldOut) {
    const category = categories[from];
    if (category === undefined) continue;

    for (const to of products) {
      if (to === from || categories[to] !== category) continue;

      /** One ratio per Sell-out day on which `to` sold faster than usual. */
      const ratios: number[] = [];
      for (const [date, minute] of sellOutDays) {
        const weekday = weekdayOf(date);
        const usualDays = [...salesByDay.keys()].filter((day) => !sellOutDays.has(day) && weekdayOf(day) === weekday);
        if (usualDays.length === 0) continue;
        const usual = mean(usualDays.map((day) => unitsAfter(day, to, minute)));
        if (usual <= 0) continue;
        const ratio = unitsAfter(date, to, minute) / usual;
        if (ratio > minRatio) ratios.push(ratio);
      }

      if (ratios.length >= minDays) {
        found.push({ from, to, days: ratios.length, sellOutDays: sellOutDays.size, averageRatio: mean(ratios) });
      }
    }
  }

  return found.sort((x, y) => y.days - x.days || y.averageRatio - x.averageRatio);
}

function mean(values: number[]): number {
  let sum = 0;
  for (const value of values) sum += value;
  return sum / values.length;
}
