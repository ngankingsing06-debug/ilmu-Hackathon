import type { ProductDay } from "../index.js";

/** One product on one day. Each sale is `[minute after local midnight, quantity]`. */
export function day(date: string, produced: number | null, sales: [number, number][]): ProductDay {
  return { date, produced, sales: sales.map(([minute, quantity]) => ({ minute, quantity })) };
}
