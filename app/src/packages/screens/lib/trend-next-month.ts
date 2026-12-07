/**
 * Next month on the Reports trend's week and month charts (design pic/reports-trend/09-next-month.png, approved
 * 2026-12-07): the selection's forecast sales in RM for the rest of this month and next month, from the newest monthly
 * forecast (the one the Monthly buy plan uses) at today's selling prices; the same month last year; and the materials
 * the Monthly buy plan buys for next month. The chart spreads the months over their days (sales-trend-model.ts).
 */
import { BAKERY_TIME_ZONE, OWNER, type Db } from "../../db/index.js";
import { newestRun } from "../../monthly-forecast/index.js";
import { monthlyPlanScreens, nextMonth, scores } from "./monthly-plan.js";

export interface TrendNextMonth {
  /** YYYY-MM: the month after today's. */
  month: string;
  /** The newest forecast run that covers it; null when none is saved (the chart draws no forecast). */
  run: { asOf: string; wape: number | null } | null;
  /** RM forecast for the whole of this month and of next month, for the selection; null without a forecast. */
  thisMonth: number | null;
  next: number | null;
  /** RM the selection sold in the same month last year; null when nothing of that month is imported. */
  lastYear: number | null;
  /** What the Monthly buy plan buys for next month, for the selection; null when there is no plan. */
  materials: {
    cost: number; unpriced: number; packs: number; items: number; suppliers: number;
    /** The first order's day, its Supplier and lead days; late: that day has passed. */
    orderBy: string | null; supplier: string | null; leadDays: number | null; late: boolean;
  } | null;
}

const daysIn = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
const lastYearOf = (month: string) => `${Number(month.slice(0, 4)) - 1}${month.slice(4)}`;
const round2 = (x: number) => Math.round(x * 100) / 100;

export async function trendNextMonth(db: Db, today: string, scope: { productId: number | null; category: string | null }): Promise<TrendNextMonth> {
  const session = db.as(OWNER);
  const month = nextMonth(today), current = today.slice(0, 7), back = lastYearOf(month);
  const [run, sold] = await Promise.all([
    newestRun(session, month),
    session.query<{ revenue: string | null; receipts: number }>(
      `select sum(l.quantity * l.unit_price)::text as revenue, count(distinct r.id)::int as receipts
       from sales_receipts r join sales_lines l on l.receipt_id = r.id join products p on p.id = l.product_id
       where (r.sold_at at time zone '${BAKERY_TIME_ZONE}')::date between $1::date and ($1::date + interval '1 month' - interval '1 day')::date
         and ($2::bigint is null or p.id = $2) and ($3::text is null or p.category = $3)`,
      [`${back}-01`, scope.productId, scope.category],
    ),
  ]);
  const lastYear = sold[0] && sold[0].receipts > 0 ? round2(Number(sold[0].revenue ?? 0)) : null;
  if (!run) return { month, run: null, thisMonth: null, next: null, lastYear, materials: null };

  // Each product's newest forecast for this month and next, at its selling price; a product with no forecast for this
  // month takes next month's pro rata by days (as the Monthly buy plan's "sells before the 1st" does).
  const lines = await session.query<{ product_id: number; name: string; month: string; p50: string; price: string }>(
    `select distinct on (f.product_id, f.month) f.product_id, p.name, to_char(f.month, 'YYYY-MM') as month, f.p50::text, p.price::text
     from forecast_lines f join forecast_runs r on r.id = f.run_id join products p on p.id = f.product_id
     where f.month = any($1::date[]) and ($2::bigint is null or p.id = $2) and ($3::text is null or p.category = $3)
     order by f.product_id, f.month, r.as_of desc, r.id desc`,
    [[`${current}-01`, `${month}-01`], scope.productId, scope.category],
  );
  const rm = new Map<number, { now: number | null; next: number | null }>();
  for (const l of lines) {
    const x = rm.get(Number(l.product_id)) ?? { now: null, next: null };
    const value = Number(l.p50) * Number(l.price);
    if (l.month === current) x.now = value; else x.next = value;
    rm.set(Number(l.product_id), x);
  }
  let thisMonth = 0, next = 0;
  for (const x of rm.values()) {
    next += x.next ?? 0;
    thisMonth += x.now ?? ((x.next ?? 0) * daysIn(current)) / daysIn(month);
  }

  const names = new Set(lines.map((l) => l.name));
  const whole = scope.productId === null && scope.category === null;
  const plan = await monthlyPlanScreens(db, { today: () => today }).page(month);
  let materials: TrendNextMonth["materials"] = null;
  if (!plan.refused) {
    const groups = plan.suppliers
      .map((s) => ({ s, buying: s.buying.filter((l) => whole || names.has(l.product)) }))
      .filter((g) => g.buying.length > 0);
    const first = groups.filter((g) => g.s.orderBy !== null).sort((a, b) => a.s.orderBy!.localeCompare(b.s.orderBy!))[0]?.s ?? null;
    const buying = groups.flatMap((g) => g.buying);
    materials = {
      cost: round2(buying.reduce((n, l) => n + (l.cost ?? 0), 0)),
      unpriced: buying.filter((l) => l.cost === null).length,
      packs: buying.reduce((n, l) => n + l.packs, 0),
      items: buying.length,
      suppliers: groups.filter((g) => g.s.name !== null).length,
      orderBy: first?.orderBy ?? null, supplier: first?.name ?? null, leadDays: first?.leadDays ?? null, late: first?.late ?? false,
    };
  }
  return {
    month, run: { asOf: run.asOf, wape: scores(run.backtest).wape },
    thisMonth: round2(thisMonth), next: round2(next), lastYear, materials,
  };
}
