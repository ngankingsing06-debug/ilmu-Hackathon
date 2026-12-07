import { bakePlanFor } from "../../bake-plan/index.js";
import type { Session } from "../../db/index.js";
import { demandOver, forecastProduct, lostSales, retailDemand, soldOutAt, type DailyDemand, type ProductDay, type ProductForecast } from "../../forecast/index.js";
import { findBundles, findDeclines, findSubstitutions, type BasketReceipt, type Bundle, type Decline, type Substitution } from "../../insights/index.js";
import { ordersFor, type Orders } from "../../purchasing/orders.js";
import { salesFor, type SalesEvidence } from "../../sales/index.js";
import { festivalSeasons, festivalStock, findSeason, type FestivalSeason, type FestivalStock, type ShopKitDemand } from "./festival.js";
import { addDays, daysWithoutReceipts, sameCategory, upliftOn, type Uplift } from "./retail-days.js";

export { addDays } from "./retail-days.js";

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

/** The season the Buy list's banner speaks of: the nearest festival with an uplift not over yet. */
export interface SeasonInfo {
  festival: string;
  /** The last day of its uplift: the season buy covers up to it. */
  until: string;
  /** Categories the uplift raises, as the Owner named them. */
  categories: string[];
  /** The factors asked (usually one, e.g. 1.8). */
  factors: number[];
  /** The Owner opened the season buy for it. */
  open: boolean;
}

export interface ReorderResult extends Awaited<ReturnType<Orders["suggest"]>> {
  /** The last day the POS imports cover: sales after it are projected ("based on sales to Tue"). */
  salesTo: string | null;
  season: SeasonInfo | null;
  /**
   * Festivals coming up (ticket real-shop/16): the calendar's within 8 weeks and every season with an
   * uplift; `open` when the season buy is open for it.
   */
  festivals: (FestivalSeason & { open: boolean })[];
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
  /**
   * Retail: the Reorder list (ticket real-shop/08, "one reorder calculation for the page and the push").
   * For each product with a stock item, and only those: the 90% point of its demand over its Supplier's
   * lead days plus order cycle from `from`, plus its buffer, less the projected stock (the ledger less
   * the forecast of the days between the last imported sales and `from`) and stock on the way, rounded
   * up to packs; saved as draft orders per Supplier, each arriving `today` + its lead days. With a season
   * buy open, the uplifted categories of that festival cover up to the end of its uplift instead.
   * `from`: the first day whose sales have not happened (default tomorrow: the Owner's evening; the
   * night run passes today).
   */
  reorder(input: { today: string; from?: string; season?: { festival: string } | null; now?: string }): Promise<ReorderResult>;
  /**
   * Retail (ticket real-shop/16): how much of each stocked item to have for a coming festival ("CNY", a
   * season's name or key): normal weeks × last year's uplift × this year's trend + Festival Kits, ordered by
   * item kind, less stock and stock on order, with one plain line each. Null when no such festival is
   * coming up. Owner only. With the season buy open, the Buy list orders the raised items' `orderUnits`.
   * `kitDemand(productId, window)`: units the Festival Kits will sell (ticket real-shop/15); 0 by default.
   */
  festivalStock(input: { today: string; festival: string; kitDemand?: ShopKitDemand }): Promise<FestivalStock | null>;
  /**
   * Retail: the projected stock of every product with a stock item, for the customer shop page (ticket
   * real-shop/11, spec "Availability"): the ledger, less the forecast sales of the days after the last
   * imported one up to and including `today`. `buffer` is one day's forecast (tomorrow's). Reservations for
   * online orders are not in it: the database subtracts those live. Owner only.
   */
  projectedStock(input: { today: string }): Promise<ProjectedStock[]>;
}

export interface ProjectedStock {
  productId: number;
  product: string;
  /** What the ledger says is on hand. */
  onHand: number;
  /** Forecast sales since the last covered day, not in the ledger yet. */
  soldSince: number;
  projected: number;
  /** One day's forecast. */
  buffer: number;
  /** The last day the POS imports cover; null when nothing was imported. */
  salesTo: string | null;
}

/** A Supplier without an order cycle set at setup is ordered from weekly (spec M1a). */
const DEFAULT_CYCLE_DAYS = 7;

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
  /**
   * Owner only. The receipts basket mining reads (ticket real-shop/10): every receipt in the 3 years before
   * `asOf`, as products the customer chose (lines at RM 0.00, a POS bundle's parts, left out; refunds taken
   * off) and whether it is a trade receipt. Pass them to insights' `findPairRules`.
   */
  baskets(input: { asOf: string }): Promise<BasketReceipt[]>;
}

const daysApart = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);
const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;

/** A product's days of history, without its name and category. */
function byProduct(history: Awaited<ReturnType<ReturnType<typeof salesFor>["history"]>>): Map<string, ProductDay[]> {
  const out = new Map<string, ProductDay[]>();
  for (const { product, date, produced, producedIsEstimate, sales } of history) {
    const days = out.get(product) ?? [];
    days.push({ date, produced, producedIsEstimate, sales });
    out.set(product, days);
  }
  return out;
}

const SHORT_DAY = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).replace(",", "");

/**
 * Per stock item, the day the projection starts: the later of the day after the last imported sale and the day
 * after its latest shelf count (the opening count or a later one). A count already shows every sale before it,
 * so the days up to it never come off the counted shelf a second time (build review round 1, gap 3).
 */
async function projectionStarts(session: Session, salesTo: string | null, from: string): Promise<(stockItemId: number) => string> {
  if (salesTo === null) return () => from;
  const floor = [addDays(salesTo, 1), addDays(from, -70)].sort().at(-1)!;
  const counted = new Map(
    (await session.query<{ item: number; day: string }>(
      `select ingredient_id as item, max((occurred_at at time zone 'Asia/Kuala_Lumpur')::date)::text as day
       from stock_movements where (lower(note) = 'opening count' or lower(note) like '%stock count') and delivery_line_id is null and sale_line_id is null group by ingredient_id`,
    )).map((r) => [Number(r.item), r.day]),
  );
  return (item) => {
    const day = counted.get(item);
    const after = day ? addDays(day, 1) : floor;
    return after > floor ? (after > from ? from : after) : floor;
  };
}

/** `evidence`: the sales reads to use (the Owner's cached reports pass theirs); by default read from `session`. */
export function planningFor(
  session: Session, { closeMinute, retail }: { closeMinute: number; retail?: boolean },
  evidence?: SalesEvidence,
): Planning {
  const sales = evidence ?? salesFor(session, { retail });
  /** Uplift rows that touch the days from `from` to `to`. */
  const upliftsBetween = async (from: string, to: string) =>
    (await session.query<Uplift>(
      `select festival, category, from_day as from, to_day as to, factor from festive_uplifts where to_day >= $1 and from_day <= $2 order by from_day, id`,
      [from, to],
    )).map((u) => ({ ...u, factor: Number(u.factor) }));

  async function forecastDay(date: string): Promise<PlannedProduct[]> {
    if (session.actor.role !== "owner") throw new Error("Only the Owner can prepare a demand forecast");
    // 10 weeks back: 8 same weekdays for the base, 4 weeks for the trend, with room to spare.
    const range = { from: addDays(date, -70), to: addDays(date, -1) };
    const history = byProduct(await sales.history(range));
    const missingDates = retail ? await daysWithoutReceipts(sales, range) : await daysWithoutSales(sales, range);
    const stockOuts = retail ? await sales.stockOutDays(range) : new Map<string, string[]>();
    const uplifts = retail ? await upliftsBetween(date, date) : [];
    const products = await session.query<{ id: number; name: string; category: string | null }>(`select id, name, category from products order by name`);
    const [festive] = await session.query<{ name: string; factor: number }>(`select name, factor from festive_days where day = $1`, [date]);

    const planned = products.map((p): PlannedProduct => {
      const uplift = upliftOn(uplifts, p.category, date);
      const forecast = forecastProduct({
        history: history.get(p.name) ?? [],
        targetDate: date,
        retail,
        zeroFill: retail,
        missingDates: [...missingDates, ...(stockOuts.get(p.name) ?? [])],
        festiveFactor: (festive?.factor ?? 1) * uplift,
        options: { closeMinute },
      });
      if (festive) forecast.reasons.push(`${date} is ${festive.name}.`);
      if (uplift !== 1) forecast.reasons.push(`${p.category} has your ×${uplift} uplift for ${uplifts.find((u) => sameCategory(u.category, p.category))!.festival}.`);
      return { productId: p.id, product: p.name, planned: forecast.planned, forecast };
    });
    return planned;
  }

  return {
    forecastDay,

    festivalStock: ({ today, festival, kitDemand }) => festivalStock(session, { closeMinute, today, festival, kitDemand }),

    async projectedStock({ today }) {
      if (session.actor.role !== "owner") throw new Error("Only the Owner reads the projected stock");
      const from = addDays(today, 1);
      const range = { from: addDays(from, -70), to: addDays(from, -1) };
      const sales = salesFor(session, { retail: true });
      const history = byProduct(await sales.history(range));
      const missing = await daysWithoutReceipts(sales, range);
      const stockOuts = await sales.stockOutDays(range);
      const salesTo = await sales.coveredUntil();
      const items = await session.query<{ productId: number; product: string; category: string | null; onHand: number; stockItemId: number }>(
        `select p.id as "productId", p.name as product, p.category, p.stock_item_id as "stockItemId",
                coalesce((select sum(m.quantity) from stock_movements m where m.ingredient_id = p.stock_item_id), 0) as "onHand"
         from products p where p.stock_item_id is not null order by p.name`,
      );
      const startOf = await projectionStarts(session, salesTo, from);
      const projectFrom = salesTo === null ? from : [addDays(salesTo, 1), addDays(from, -70)].sort().at(-1)!;
      const uplifts = await upliftsBetween(projectFrom, from);
      const festive = new Map(
        (await session.query<{ day: string; factor: number }>(`select day, factor from festive_days where day >= $1 and day <= $2`, [projectFrom, from])).map((f) => [f.day, Number(f.factor)]),
      );
      return items.map((item) => {
        const model = retailDemand({ history: history.get(item.product) ?? [], asOf: from, missingDates: [...missing, ...(stockOuts.get(item.product) ?? [])], options: { closeMinute } });
        const on = (day: string) => model.on(day).mean * (festive.get(day) ?? 1) * upliftOn(uplifts, item.category, day);
        let soldSince = 0;
        for (let day = startOf(Number(item.stockItemId)); day < from; day = addDays(day, 1)) soldSince += on(day);
        const onHand = Number(item.onHand);
        return { productId: Number(item.productId), product: item.product, onHand, soldSince, projected: onHand - soldSince, buffer: Math.max(0, on(from)), salesTo };
      });
    },

    async reorder({ today, from = addDays(today, 1), season = null, now }) {
      if (session.actor.role !== "owner") throw new Error("Only the Owner can make the Reorder list");
      const range = { from: addDays(from, -70), to: addDays(from, -1) };
      const sales = evidence ?? salesFor(session, { retail: true });
      const history = byProduct(await sales.history(range));
      const missing = await daysWithoutReceipts(sales, range);
      const stockOuts = await sales.stockOutDays(range);
      const salesTo = await sales.coveredUntil();
      // Only linked products are reordered: 500 POS products without a stock item never reach the list.
      const items = await session.query<{ productId: number; product: string; item: string; stockItemId: number; category: string | null; supplierId: number | null; lead: number | null; cycle: number | null }>(
        `select p.id as "productId", p.name as product, i.name as item, i.id as "stockItemId", p.category, s.id as "supplierId", s.lead_days as lead, s.order_cycle_days as cycle
         from products p join ingredients i on i.id = p.stock_item_id left join suppliers s on s.id = i.default_supplier_id
         order by p.name`,
      );
      // The projected stock: sales since the last covered day are not in the ledger yet (spec "Night run" 1).
      const projectFrom = salesTo === null ? from : [addDays(salesTo, 1), addDays(from, -70)].sort().at(-1)!;
      const startOf = await projectionStarts(session, salesTo, from);
      const uplifts = await upliftsBetween(projectFrom, "9999-12-31");
      const festive = new Map(
        (await session.query<{ day: string; factor: number }>(`select day, factor from festive_days where day >= $1`, [projectFrom])).map((f) => [f.day, Number(f.factor)]),
      );

      // The season buy for a festival in the calendar (ticket real-shop/16): its raised items order what the
      // festival stock list says (first order, shelf cap); the rest stay on their cycle.
      const seasons = await festivalSeasons(session, { from });
      const chosen = season ? findSeason(seasons, season.festival) : null;
      const festivalPlan = chosen?.key ? await festivalStock(session, { closeMinute, today, festival: chosen.festival }) : null;
      const planned = new Map((festivalPlan?.items ?? []).filter((i) => i.raised).map((i) => [i.productId, i]));
      const limits: Record<string, number> = {};

      const retailDemandLines: { date: string; productId: number; quantity: number }[] = [];
      const projected: { date: string; productId: number; quantity: number }[] = [];
      const notes: Record<string, string> = {};
      const deliverOn = new Map<number, string>();
      let to = from;
      let firstDelivery: string | null = null;
      for (const item of items) {
        const model = retailDemand({ history: history.get(item.product) ?? [], asOf: from, missingDates: [...missing, ...(stockOuts.get(item.product) ?? [])], options: { closeMinute } });
        const factor = (day: string) => (festive.get(day) ?? 1) * upliftOn(uplifts, item.category, day);
        const on = (day: string): DailyDemand => {
          const d = model.on(day);
          const f = factor(day);
          return { mean: d.mean * f, variance: d.variance * f * f, method: d.method };
        };
        const lead = item.lead ?? 1;
        const cycle = item.cycle ?? DEFAULT_CYCLE_DAYS;
        for (let day = startOf(Number(item.stockItemId)); day < from; day = addDays(day, 1)) projected.push({ date: day, productId: item.productId, quantity: on(day).mean });
        const arrives = addDays(today, lead);
        if (item.supplierId !== null) deliverOn.set(item.supplierId, arrives);
        if (firstDelivery === null || arrives < firstDelivery) firstDelivery = arrives;
        const fest = planned.get(item.productId);
        if (fest) {
          for (const line of fest.firstLines) retailDemandLines.push({ ...line, productId: item.productId });
          notes[item.item] = fest.note;
          if (fest.order.shelfCap !== null) limits[item.item] = fest.order.shelfCap;
          const last = fest.firstLines.at(-1)?.date ?? from;
          if (last > to) to = last;
          continue;
        }
        let end = addDays(from, lead + cycle - 1);
        const seasonRow = season ? uplifts.filter((u) => u.festival === season.festival && sameCategory(u.category, item.category)).sort((a, b) => b.to.localeCompare(a.to))[0] : undefined;
        if (seasonRow && seasonRow.to > end) end = seasonRow.to;
        const days: DailyDemand[] = [];
        for (let day = from; day <= end; day = addDays(day, 1)) {
          const d = on(day);
          days.push(d);
          retailDemandLines.push({ date: day, productId: item.productId, quantity: d.mean });
        }
        // Order up to the 90% point (spec M1a "Service level"): the part above the mean is kept for the last day.
        const total = demandOver(days);
        if (total.level > total.mean) retailDemandLines.push({ date: end, productId: item.productId, quantity: total.level - total.mean });
        const uplift = seasonRow ? Math.max(...uplifts.filter((u) => u.festival === seasonRow.festival && sameCategory(u.category, item.category)).map((u) => u.factor)) : 1;
        notes[item.item] = seasonRow && seasonRow.to >= addDays(from, lead + cycle - 1)
          ? `${seasonRow.festival} season buy to ${SHORT_DAY(seasonRow.to)} with your ×${uplift} uplift, 90% sure`
          : `${days.length} days (${lead} to delivery + ${cycle} to the next order), 90% sure`;
        if (end > to) to = end;
      }
      // Online orders (ticket real-shop/11): what is held for them is not in the ledger yet either. Each is
      // counted once: by its reservation until the POS import that contains its ring-up, by the POS line after.
      const held = await session.query<{ product_id: number; held: number }>(`select product_id, held from online_reserved($1::timestamptz)`, [now ?? `${today}T00:00:00+08:00`]);
      for (const h of held) projected.push({ date: addDays(from, -1), productId: Number(h.product_id), quantity: Number(h.held) });
      const result = await ordersFor(session).suggest({
        from, to, deliverOn: firstDelivery ?? addDays(today, 1), retailDemand: retailDemandLines, projected, notes, deliverOnFor: (id) => deliverOn.get(id), limits,
      });
      // The banner (screen 17): the nearest festival whose uplift is not over yet.
      const upcoming = uplifts.filter((u) => u.to >= from).sort((a, b) => a.to.localeCompare(b.to));
      const festival = upcoming[0]?.festival;
      const rows = upcoming.filter((u) => u.festival === festival);
      return {
        ...result,
        salesTo,
        season: festival === undefined ? null : {
          festival,
          until: rows.map((u) => u.to).sort().at(-1)!,
          categories: [...new Set(rows.map((u) => u.category))],
          factors: [...new Set(rows.map((u) => u.factor))].sort((a, b) => a - b),
          open: season?.festival === festival,
        },
        festivals: seasons.map((f) => ({ ...f, open: chosen?.festival === f.festival })),
      };
    },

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

    async baskets({ asOf }) {
      // A POS bundle's parts are its RM 0.00 lines: prices are the Owner's to read.
      if (session.actor.role !== "owner") throw new Error("Only the Owner sees what sells together");
      const receipts = await salesFor(session, { retail }).receipts({ from: addDays(asOf, -3 * 365), to: addDays(asOf, -1) });
      // Each online order counts once (ticket real-shop/11): the order itself is a basket, and its lines are
      // taken off the POS receipt that rang it up. What else is on that receipt (items the customer added at
      // the counter) stays a normal receipt. Items bought as a published set are left out of the order's
      // basket, so a set cannot prove itself.
      const online = await session.query<{ order_number: string; day: string; receipt: string | null; receipt_day: string | null; product: string; quantity: number; in_set: boolean }>(
        `select o.order_number, (o.paid_at at time zone 'Asia/Kuala_Lumpur')::date as day, r.pos_receipt_id as receipt,
                (r.sold_at at time zone 'Asia/Kuala_Lumpur')::date as receipt_day, p.name as product, l.quantity, l.set_id is not null as in_set
         from online_orders o
         join online_order_lines l on l.order_id = o.id
         join products p on p.id = l.product_id
         left join sales_receipts r on r.id = o.pos_receipt_id
         where o.status in ('picked_up', 'handed_over') and o.paid_at is not null
         order by o.id, l.id`,
      );
      const taken = new Map<string, Map<string, number>>();
      const orders = new Map<string, { date: string; products: Set<string> }>();
      for (const l of online) {
        if (l.receipt !== null) {
          const key = `${l.receipt} ${l.receipt_day}`;
          const off = taken.get(key) ?? new Map<string, number>();
          off.set(l.product, (off.get(l.product) ?? 0) + Number(l.quantity));
          taken.set(key, off);
        }
        if (l.day >= asOf) continue;
        const order = orders.get(l.order_number) ?? { date: l.day, products: new Set<string>() };
        if (!l.in_set) order.products.add(l.product);
        orders.set(l.order_number, order);
      }
      const baskets: BasketReceipt[] = [];
      for (const r of receipts) {
        const off = taken.get(`${r.id} ${r.date}`);
        const products = r.lines.filter((l) => !r.free.includes(l.product) && l.quantity - (off?.get(l.product) ?? 0) > 0).map((l) => l.product);
        if (products.length || !off) baskets.push({ id: r.id, date: r.date, trade: r.trade, products });
      }
      for (const [orderNumber, order] of orders) if (order.products.size) baskets.push({ id: orderNumber, date: order.date, trade: false, products: [...order.products] });
      return baskets;
    },
  };
}
