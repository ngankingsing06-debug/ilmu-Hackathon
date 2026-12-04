import { bakePlanFor } from "../../bake-plan/index.js";
import type { Session } from "../../db/index.js";
import { forecastProduct, lostSales, soldOutAt, type ProductForecast } from "../../forecast/index.js";
import { findBundles, findDeclines, findSubstitutions, type Bundle, type Decline, type Substitution } from "../../insights/index.js";
import { salesFor, type SalesEvidence } from "../../sales/index.js";

export function addDays(date: string, days: number): string {
  return new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Days in `range` with no POS import: unknown, not zero sales (review rounds 6–7, I-8 and I-1).
 * Before the first import nothing is known either, so only days from the first imported one on count.
 */
async function daysWithoutSales(sales: SalesEvidence, range: { from: string; to: string }): Promise<string[]> {
  const imported = new Set(await sales.datesWithSales(range));
  const first = [...imported].sort()[0];
  const missing: string[] = [];
  for (let d = first ?? range.to; first && d <= range.to; d = addDays(d, 1)) if (!imported.has(d)) missing.push(d);
  return missing;
}

export interface PlannedProduct {
  productId: number;
  product: string;
  planned: number;
  forecast: ProductForecast;
}

export interface Planning {
  /** Forecast every product for `date` and save the result as that day's Bake Plan (the Owner can still change it). */
  forecastDay(date: string): Promise<PlannedProduct[]>;
  planBakeDay(date: string): Promise<PlannedProduct[]>;
}

export interface InsightsReport {
  substitutions: Substitution[];
  declines: Decline[];
  bundles: Bundle[];
}

/** One early Sell-out on a date and what it cost (proposal §7: demand = sold ÷ F(soldOutAt)). */
export interface LostSale {
  product: string;
  date: string;
  /** Local time of the sale that emptied the shelf, "HH:MM". */
  soldOutAt: string;
  sold: number;
  demand: number;
  units: number;
  /** units × selling price, RM. */
  value: number;
}

export interface Insights {
  /** Findings from the 8 weeks of Sales Receipts before `asOf`. */
  report(input: { asOf: string }): Promise<InsightsReport>;
  /** Products that sold out early on `date`, with the units and RM they could still have sold. */
  lostSales(input: { date: string }): Promise<LostSale[]>;
  lostSalesRange(input: { from: string; to: string }): Promise<LostSale[]>;
}

const daysApart = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

export function planningFor(
  session: Session, { closeMinute, retail }: { closeMinute: number; retail?: boolean },
  sales: SalesEvidence = salesFor(session, { retail }),
): Planning {
  async function forecastDay(date: string): Promise<PlannedProduct[]> {
    if (session.actor.role !== "owner") throw new Error("Only the Owner can prepare a demand forecast");
    // 10 weeks back: 8 same weekdays for the base, 4 weeks for the trend, with room to spare.
    const range = { from: addDays(date, -70), to: addDays(date, -1) };
    const history = await sales.history(range);
    const missingDates = await daysWithoutSales(sales, range);
    const products = await session.query<{ id: number; name: string }>(`select id, name from products order by name`);
    const [festive] = await session.query<{ name: string; factor: number }>(`select name, factor from festive_days where day = $1`, [date]);

    const planned = products.map((p): PlannedProduct => {
      const forecast = forecastProduct({
        history: history.filter((d) => d.product === p.name).map(({ date, produced, producedIsEstimate, sales }) => ({ date, produced, producedIsEstimate, sales })),
        targetDate: date,
        retail,
        missingDates,
        festiveFactor: festive?.factor ?? 1,
        options: { closeMinute },
      });
      if (festive) forecast.reasons.push(`${date} is ${festive.name}.`);
      return { productId: p.id, product: p.name, planned: forecast.planned, forecast };
    });
    return planned;
  }

  return {
    forecastDay,
    async planBakeDay(date) {
      if (retail) throw new Error("Production is unavailable for retail stock");
      const planned = await forecastDay(date);
      await bakePlanFor(session).set(
        date,
        planned.map((p) => ({ productId: p.productId, planned: p.planned, reason: p.forecast.reasons.join(" ") })),
      );
      return planned;
    },
  };
}

export function insightsFor(
  session: Session, { closeMinute, retail }: { closeMinute: number; retail?: boolean },
  sales: SalesEvidence = salesFor(session, { retail }),
): Insights {
  async function lostSalesRange({ from, to }: { from: string; to: string }): Promise<LostSale[]> {
      // RM lost is money: Staff see units sold, never money (grilling-log Q28, review round 4, I5).
      if (session.actor.role !== "owner") throw new Error("Only the Owner sees what was lost in RM");
      const history = await sales.history({ from: addDays(from, -56), to });
      const prices = new Map(
        (await session.query<{ name: string; price: number }>(`select name, price from products`)).map((p) => [p.name, p.price]),
      );
      return history
        .filter((d) => d.date >= from && d.date <= to)
        .flatMap((d): LostSale[] => {
          if (soldOutAt(d) === null) return [];
          // The usual shape of a day comes from the same weekday in the weeks before.
          const sameWeekdays = history.filter((o) => o.product === d.product && o.date < d.date && daysApart(d.date, o.date) <= 56 && daysApart(d.date, o.date) % 7 === 0);
          const lost = lostSales(d, sameWeekdays, { closeMinute });
          if (!lost || lost.units === 0) return [];
          const value = Math.round(lost.units * (prices.get(d.product) ?? 0) * 100) / 100;
          return [{ product: d.product, date: d.date, soldOutAt: clock(lost.soldOutAt), sold: lost.sold, demand: lost.demand, units: lost.units, value }];
        });
  }

  return {
    async report({ asOf }) {
      const range = { from: addDays(asOf, -56), to: addDays(asOf, -1) };
      const history = await sales.history(range);
      const receipts = await sales.receipts(range);
      const sellOuts = history.flatMap((d) => {
        const minute = soldOutAt(d);
        return minute === null ? [] : [{ date: d.date, product: d.product, minute }];
      });
      const categories = Object.fromEntries(history.flatMap((d) => (d.category ? [[d.product, d.category] as const] : [])));
      return {
        substitutions: findSubstitutions({ receipts, sellOuts, categories, closeMinute }),
        declines: findDeclines({
          dailySold: history.map((d) => ({ date: d.date, product: d.product, sold: d.sales.reduce((n, s) => n + s.quantity, 0) })),
          sellOuts,
          asOf,
          missingDates: await daysWithoutSales(sales, range),
        }),
        bundles: findBundles({ receipts }),
      };
    },

    lostSales: ({ date }) => lostSalesRange({ from: date, to: date }),
    lostSalesRange,
  };
}
