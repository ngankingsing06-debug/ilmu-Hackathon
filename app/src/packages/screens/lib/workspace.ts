import { addDays, type Bakery, type SalesEvidence } from "../../day/index.js";
import { BAKERY_TIME_ZONE, OWNER, type Db } from "../../db/index.js";
import { sellingWindows, SHORT_NAME } from "../../festival-dates/index.js";
import { sampleCatalogDetails } from "../../sample-shop/index.js";
import type { OwnerReturnToSend } from "./types.js";
import type { OwnerMemory } from "./owner.js";
import { reportDays, reportPeriod, reportScope, type ReportPeriod, type ReportProduct, type ReportQuery, type ReportScope } from "./report-query.js";
import { reportResult, reportSalesEvidence, reportSnapshot, reportVersion as reportVersionOf, salesSnapshot } from "./report-cache.js";
import { retailCatalog } from "./retail-demo.js";
import { trendNextMonth } from "./trend-next-month.js";
/** Over this many days the trend has its week and month charts (LONG_RANGE in src/ui/owner/sales-trend-model.ts). */
const TREND_LONG_RANGE = 92;

export type Alerts = {
  kind: "out" | "low" | "expiry" | "expired" | "overstock" | "slow" | "bundle" | "return" | "order" | "draft" | "sync" | "supplier" | "pos";
  id?: number; subject: string; related?: string; value?: number; extra?: string; href: string;
  /** Several of one kind folded into one line by `bellAlerts`: how many, and their subjects. */
  count?: number; items?: string[];
};

/** What the bell carries: a step the Owner takes now. Insights and order status stay on the Actions page. */
const FOR_THE_BELL = new Set<Alerts["kind"]>(["out", "low", "expired", "expiry", "return", "draft", "sync", "supplier", "pos"]);

/**
 * The Owner's bell (review r2 nit: 21–25 unread at once): only what needs the Owner, and several of one kind as
 * one line naming them all ("Low stock: 12 items"), in the order the kinds first came.
 */
export function bellAlerts(alerts: Alerts[]): Alerts[] {
  const byKind = new Map<Alerts["kind"], Alerts[]>();
  for (const alert of alerts) {
    if (!FOR_THE_BELL.has(alert.kind)) continue;
    byKind.set(alert.kind, [...(byKind.get(alert.kind) ?? []), alert]);
  }
  return [...byKind.values()].map((same) =>
    same.length === 1 ? same[0]! : { kind: same[0]!.kind, subject: same[0]!.subject, count: same.length, items: same.map((a) => a.subject), href: same[0]!.href });
}

/** One day of the Reports trend; the screen's TrendDay (src/ui/owner/sales-trend-model.ts) has the same shape. */
type TrendDayRow = {
  date: string; revenue: number; receipts: number; units: number; tradeRevenue: number; tradeReceipts: number; tradeUnits: number;
  unmarkedTrade: number; bigReceipts: number; bigRevenue: number; bigTrade: number; largest: number;
};
type TrendCategoryRow = { date: string; category: string; revenue: number; tradeRevenue: number };
/** A receipt of at least this much (RM) is named when it explains a high day. */
const BIG_RECEIPT = 1000;
/** Postgres sums of numeric columns may arrive as text: every field but the date and category, as a number. */
/**
 * The festival whose selling weeks (festival-dates) the forecast's 7 days fall in, with last year's selling weeks of
 * the same festival and the 12 weeks before them less every festival's weeks, so the chart can say how last year's
 * weeks ran. The forecast does not multiply it in (see `festivalLift` in the trend model).
 */
export function trendFestival(today: string) {
  const year = Number(today.slice(0, 4));
  const windows = sellingWindows(year - 2, year + 1);
  const next = { from: addDays(today, 1), to: addDays(today, 7) };
  const coming = windows.find((w) => w.from <= next.to && w.to >= next.from);
  if (!coming) return null;
  const last = windows.filter((w) => w.festival === coming.festival && w.to < coming.from).at(-1);
  const normal: string[] = [];
  if (last) for (let d = addDays(last.from, -84); d < last.from; d = addDays(d, 1)) if (!windows.some((w) => d >= w.from && d <= w.to)) normal.push(d);
  return {
    name: SHORT_NAME[coming.festival], from: coming.from, to: coming.to, day1: coming.day1,
    lastYear: last && normal.length ? { from: last.from, to: last.to, normal } : null,
  };
}

function numbers<T extends { date: string }>(row: T): T {
  return Object.fromEntries(Object.entries(row).map(([key, value]) => [key, key === "date" || key === "category" ? value : Number(value)])) as T;
}

export function workspaceFor(db: Db, bakery: Bakery, today: string, memory: OwnerMemory, actionableReturns: () => Promise<OwnerReturnToSend[]>) {
  const session = db.as(OWNER);
  const stock = bakery.stock(OWNER);
  const sales = bakery.sales(OWNER);
  const orders = bakery.orders(OWNER);
  const range = { from: addDays(today, -55), to: today };

  async function catalog() {
    const [products, onHand, lots] = await Promise.all([
      session.query<{ id: number; name: string; item: string; category: string | null; unit: string; caseSize: number; safety: number; price: number; cost: number | null }>(
        `select p.id, p.name, i.name as item, p.category, i.unit, i.pack_size as "caseSize", i.buffer_quantity as safety,
                p.price, (select q.unit_price from supplier_prices q where q.supplier_id = i.default_supplier_id and q.ingredient_id = i.id order by q.quoted_on desc, q.id desc limit 1) as cost
         from products p join ingredients i on i.id = p.stock_item_id order by p.name`),
      stock.onHand(), stock.lots(),
    ]);
    const batches = new Map<string, Map<string, number>>();
    for (const lot of lots) {
      if (lot.remaining <= 0) continue;
      const dates = batches.get(lot.ingredient) ?? new Map<string, number>();
      const date = lot.expiryDate ?? "";
      dates.set(date, (dates.get(date) ?? 0) + lot.remaining);
      batches.set(lot.ingredient, dates);
    }
    return products.map((product) => {
      const details = sampleCatalogDetails(product.name) ?? retailCatalog(product.name);
      const batchesForItem = [...(batches.get(product.item) ?? [])].map(([date, count]) => ({ date, count })).sort((a, b) => (a.date || "9999").localeCompare(b.date || "9999"));
      const available = batchesForItem.filter((batch) => !batch.date || batch.date >= today).reduce((sum, batch) => sum + batch.count, 0);
      return { ...product, ...details, onHand: onHand[product.item] ?? 0, available, batches: batchesForItem };
    });
  }
  const dailySales = (period: ReportPeriod, scope?: ReportScope) =>
    session.query<{ date: string; units: number; revenue: number; receipts: number }>(
      `select (r.sold_at at time zone '${BAKERY_TIME_ZONE}')::date as date,
         coalesce(sum(l.quantity) filter (where matched), 0) as units,
         coalesce(sum(l.quantity * l.unit_price) filter (where matched), 0) as revenue,
         count(distinct r.id) filter (where matched and l.quantity > 0)::int as receipts
       from sales_receipts r join sales_lines l on l.receipt_id = r.id join products p on p.id = l.product_id
       cross join lateral (select ($3::int is null or p.id = $3) and ($4::text is null or p.category = $4) as matched) selection
       where (r.sold_at at time zone '${BAKERY_TIME_ZONE}')::date between $1 and $2
       group by 1 order by 1 desc`, [period.from, period.to, scope?.productId ?? null, scope?.category ?? null]);

  // The Reports trend (design result/prototypes/reports-trend): each day of the selected products, split into trade
  // orders and shop customers by sales_receipts.trade (marked by the POS, or more than 15 products), with the receipts
  // of RM 1,000 or more and the largest receipt, which explain a high day. A refund lowers revenue and packs on its
  // day and is not a receipt; a refund of a trade order is trade (review app r2 nit 14). A day with an import and no sale of the selection is 0, not missing.
  const trendDays = (period: ReportPeriod, scope?: ReportScope) =>
    session.query<TrendDayRow>(
      `with lines as (
         select r.id, (r.sold_at at time zone '${BAKERY_TIME_ZONE}')::date as date, coalesce(r.trade, o.trade) as trade, l.quantity, l.quantity * l.unit_price as value,
           ($3::int is null or p.id = $3) and ($4::text is null or p.category = $4) as matched
         from sales_receipts r join sales_lines l on l.receipt_id = r.id join products p on p.id = l.product_id
           left join sales_receipts o on o.id = l.refund_of_receipt_id
         where (r.sold_at at time zone '${BAKERY_TIME_ZONE}')::date between $1 and $2),
       receipts as (
         select id, date, max(trade) as trade,
           coalesce(sum(value) filter (where matched), 0) as value,
           coalesce(sum(quantity) filter (where matched), 0) as units,
           coalesce(bool_or(matched and quantity > 0), false) as sale,
           coalesce(sum(value) filter (where matched and quantity > 0), 0) as sold
         from lines group by id, date)
       select date, sum(value) as revenue, (count(*) filter (where sale))::int as receipts, sum(units) as units,
         coalesce(sum(value) filter (where trade is not null), 0) as "tradeRevenue",
         (count(*) filter (where sale and trade is not null))::int as "tradeReceipts",
         coalesce(sum(units) filter (where trade is not null), 0) as "tradeUnits",
         (count(*) filter (where sale and trade = 'lines'))::int as "unmarkedTrade",
         (count(*) filter (where sold >= ${BIG_RECEIPT}))::int as "bigReceipts",
         coalesce(sum(sold) filter (where sold >= ${BIG_RECEIPT}), 0) as "bigRevenue",
         (count(*) filter (where sold >= ${BIG_RECEIPT} and trade is not null))::int as "bigTrade",
         coalesce(max(sold), 0) as largest
       from receipts group by date order by date`, [period.from, period.to, scope?.productId ?? null, scope?.category ?? null]);
  // Revenue per category per day, every product (the category cards), and its trade part. No category is "".
  const trendCategories = (period: ReportPeriod) =>
    session.query<TrendCategoryRow>(
      `select (r.sold_at at time zone '${BAKERY_TIME_ZONE}')::date as date, coalesce(p.category, '') as category,
         sum(l.quantity * l.unit_price) as revenue,
         coalesce(sum(l.quantity * l.unit_price) filter (where coalesce(r.trade, o.trade) is not null), 0) as "tradeRevenue"
       from sales_receipts r join sales_lines l on l.receipt_id = r.id join products p on p.id = l.product_id
         left join sales_receipts o on o.id = l.refund_of_receipt_id
       where (r.sold_at at time zone '${BAKERY_TIME_ZONE}')::date between $1 and $2
       group by 1, 2 order by 1, 2`, [period.from, period.to]);

  // The days each POS import covers (migration 0025: a covered day with no receipt is a day the shop was closed),
  // and the last day imported. Undone imports cover nothing.
  const trendCover = async (window: ReportPeriod) => {
    const [covered, [last]] = await Promise.all([
      session.query<{ from: string; to: string }>(
        `select covers_from::text as "from", covers_to::text as "to" from pos_imports
         where undone_at is null and covers_to >= $1 and covers_from <= $2 order by covers_from`, [window.from, window.to]),
      session.query<{ day: string | null }>(
        `select greatest((select max(covers_to) from pos_imports where undone_at is null),
           (select max((sold_at at time zone '${BAKERY_TIME_ZONE}')::date) from sales_receipts where (sold_at at time zone '${BAKERY_TIME_ZONE}')::date <= $1))::text as day`, [today]),
    ]);
    return { covered, importedTo: last?.day ?? null };
  };

  // The weeks of sales, kept until a sales input changes (migration 0041): shared with Today and the Buy list.
  const reportEvidence = async () => reportSalesEvidence(await salesSnapshot(db, today), sales, today);

  function fixedAnalytics(snapshot: ReturnType<typeof reportSnapshot>, evidence: SalesEvidence) {
    return snapshot.result("fixed analytics", async () => {
      const tomorrow = addDays(today, 1);
      const [insights, forecast] = await Promise.all([
        bakery.insights(OWNER, evidence).report({ asOf: tomorrow }),
        bakery.planning(OWNER, evidence).forecastDay(tomorrow),
      ]);
      return { insights, forecast };
    });
  }

  async function readReport(query: ReportQuery, snapshot: ReturnType<typeof reportSnapshot>) {
    const selection = reportPeriod(query, today);
    const { period } = selection;
    const previousPeriod = { from: addDays(period.from, -reportDays(period)), to: addDays(period.from, -1) };
    const products = await snapshot.result("products", () => session.query<ReportProduct>("select id, name, category from products order by name"));
    const scope = reportScope(query.scope, products);
    const scopedNames = new Set(products.filter(({ id, category }) =>
      (scope.productId === null || scope.productId === id) && (scope.category === null || scope.category === category),
    ).map(({ name }) => name));
    const evidence = await reportEvidence();
    const insightsService = bakery.insights(OWNER, evidence);
    // The trend reads back to the earliest of: 8 weeks before today or before the range (forecast, usual weekday), and
    // the start of the previous period (Compare draws it each day, pic/reports-trend/07).
    const festival = trendFestival(today);
    const trendWindow = {
      from: [addDays(today, -56), addDays(period.from, -56), previousPeriod.from, ...(festival?.lastYear ? [festival.lastYear.normal[0]!] : [])].sort()[0]!,
      to: period.to,
    };
    const [totals, core, waste, allLosses, trendRows, categoryRows] = await Promise.all([
      snapshot.days("sales:" + scope.value, { from: previousPeriod.from, to: period.to }, (window) => dailySales(window, scope)),
      snapshot.result("core", async () => {
        const [items, tracked, analytics, evidenceDays] = await Promise.all([
          catalog(), orders.list(), fixedAnalytics(snapshot, evidence), evidence.datesWithSales(range),
        ]);
        return { items, tracked, ...analytics, evidenceDays };
      }),
      snapshot.result(`waste:${period.from}:${period.to}`, () => stock.wasteReport(period)),
      snapshot.days("losses", period, (window) => insightsService.lostSalesRange(window)),
      snapshot.days("trend:" + scope.value, trendWindow, (window) => trendDays(window, scope)),
      snapshot.days("trend categories", trendWindow, trendCategories),
    ]);
    const cover = await snapshot.result(`trend cover:${trendWindow.from}:${trendWindow.to}`, () => trendCover(trendWindow));
    // Next month on the week and month charts (pic/reports-trend/09): only a range long enough to have them that ends
    // today. Not kept in the snapshot: a forecast run saved later is not a report input that moves its version.
    const nextMonth = period.to === today && reportDays(period) > TREND_LONG_RANGE
      ? await trendNextMonth(db, today, { productId: scope.productId, category: scope.category }) : null;
    const descendingTotals = totals.reverse();
    const daily = descendingTotals.filter(({ date }) => date >= period.from);
    const previous = descendingTotals.filter(({ date }) => date < period.from);
    const { items, tracked, insights, forecast, evidenceDays } = core;
    return {
      today, period, daily, previous, previousPeriod, products, scope, selection, items, waste, insights, evidenceDays: evidenceDays.length,
      trend: { from: trendWindow.from, today, days: trendRows.map(numbers), categories: categoryRows.map(numbers), ...cover, festival, nextMonth },
      forecast: forecast.map(({ product, planned, forecast }) => ({
        product, planned, evidence: forecast.earlySellOuts.of, early: forecast.earlySellOuts.count,
        typical: forecast.baseMedian, trend: forecast.trendFactor, festive: forecast.festiveFactor,
        reasons: forecast.reasons,
      })),
      losses: allLosses.filter(({ product }) => !scope.value || scopedNames.has(product)),
      orders: tracked.filter((order) => order.deliverOn >= period.from).map(({ id, supplier, deliverOn, status, total, paymentStatus }) => ({ id, supplier, deliverOn, status, total, paymentStatus })),
    };
  }

  // Moves only when a committed write changed a report input (sales, imports and Undo, products, stock
  // movements, orders, prices: migration 0037). Other writes, such as the Owner's minutes beacon, keep the cache.
  const reportVersion = () => reportVersionOf(db, today);

  /** Everything that needs the Owner (the Actions page); without `insights`, none of the forecast's or the insights'. */
  async function collectAlerts({ insights: withInsights }: { insights: boolean }): Promise<Alerts[]> {
    const [snapshot, evidence] = await Promise.all([reportVersion().then((version) => reportSnapshot(db, version)), reportEvidence()]);
    const none: Awaited<ReturnType<typeof fixedAnalytics>> = { forecast: [], insights: { substitutions: [], declines: [], bundles: [] } };
    const [items, { forecast, insights }, dataDays, purchaseOrders, claims] = await Promise.all([
      catalog(), withInsights ? fixedAnalytics(snapshot, evidence) : none,
      evidence.datesWithSales({ from: addDays(today, -13), to: today }), orders.list(),
      actionableReturns(),
    ]);
    const projected = new Map(forecast.map((line) => [line.productId, line.planned]));
    const alerts: Alerts[] = [];
    for (const item of items) {
      if (item.available <= 0) alerts.push({ kind: "out", subject: item.name, href: "/owner/replenishment" });
      else if (item.available <= item.safety) alerts.push({ kind: "low", subject: item.name, value: item.available, extra: String(item.safety), href: "/owner/replenishment" });
      for (const batch of item.batches) {
        if (!batch.date || batch.date > addDays(today, 3)) continue;
        alerts.push({ kind: batch.date < today ? "expired" : "expiry", subject: item.name, value: batch.count, extra: batch.date, href: `/owner/workspace?view=catalog#product-${item.id}` });
      }
      const daily = projected.get(item.id) ?? 0;
      if (dataDays.length >= 7 && daily > 0 && item.available > item.safety + 14 * daily) {
        alerts.push({ kind: "overstock", subject: item.name, value: item.available, extra: String(daily), href: `/owner/workspace?view=catalog#product-${item.id}` });
      }
    }
    for (const signal of insights.declines) {
      const item = items.find((product) => product.name === signal.product);
      if (item && item.available > 0) alerts.push({ kind: "slow", subject: signal.product, value: signal.drop, href: "/owner/workspace?view=reports#signals" });
    }
    const availableNames = new Set(items.filter((item) => item.available > 0).map((item) => item.name));
    for (const signal of insights.bundles) {
      if (availableNames.has(signal.a) && availableNames.has(signal.b)) alerts.push({ kind: "bundle", subject: signal.a, related: signal.b, value: signal.support, href: "/owner/workspace?view=reports#baskets" });
    }
    for (const claim of claims) {
      alerts.push({ kind: "return", id: claim.id, subject: claim.ingredient, related: claim.supplier, value: claim.quantity, href: "/owner/messages" });
    }
    for (const order of purchaseOrders) {
      if (order.status === "draft" && order.lines.some((line) => line.quantity > 0)) alerts.push({ kind: "draft", subject: order.supplier, extra: order.deliverOn, href: "/owner/buy" });
      if (order.status === "confirmed" || order.status === "sent" || (order.status === "received" && order.deliverOn >= addDays(today, -7))) alerts.push({ kind: "order", id: order.id, subject: order.supplier, extra: order.deliverOn, related: order.status === "confirmed" ? "Confirmed" : order.status === "sent" ? "Sent" : "Received", href: `/owner/orders/${order.id}` });
    }
    // A Supplier who wrote after their order was placed (in the last 7 days) and no later order of theirs read it
    // ("tak dapat hantar"): the Owner reads it (build review r3, important 2).
    const wrote = await session.query<{ supplier_id: number; name: string; last: string }>(
      `select rs.supplier_id, s.name, max(m.id)::text as last
       from round_suppliers rs join suppliers s on s.id = rs.supplier_id
       join supplier_messages m on m.supplier_id = rs.supplier_id and m.direction = 'in' and m.id > rs.read_through
       where rs.status = 'ordered' and rs.decided_at >= $1::date - 7
         and rs.id = (select max(x.id) from round_suppliers x where x.supplier_id = rs.supplier_id)
       group by rs.supplier_id, s.name order by s.name`,
      [today],
    );
    for (const w of wrote) alerts.push({ kind: "supplier", id: Number(w.last), subject: w.name, href: `/owner/suppliers/${Number(w.supplier_id)}` });
    // A connected POS in trouble (design 43): refused twice, or not answering for 3 hours (pos-sync sets owner_told_at).
    const [pos] = await session.query<{ told: boolean; state: string }>(
      `select owner_told_at is not null as told, state from pos_connections where disconnected_at is null and first_imported_at is not null`,
    );
    if (pos?.told) alerts.push({ kind: "pos", subject: "Loyverse", related: pos.state === "refused" ? "refused" : "retrying", href: "/owner/workspace?view=connections" });
    const latest = memory.posAttempts[0];
    // With a connected POS, sales come in by themselves: no export to upload (design 40).
    if (!dataDays.includes(today) && !pos) alerts.push({ kind: "sync", subject: "Today’s POS export is missing", href: "/owner#pos" });
    if (latest?.error || latest?.result?.changedReceipts.length || latest?.result?.unknownProducts.length || latest?.result?.skipped.length) {
      alerts.push({ kind: "sync", subject: "Review the latest CSV import", extra: latest.error ?? latest.result?.unknownProducts.join(", "), href: "/owner/workspace?view=integrations" });
    }
    return alerts;
  }

  return {
    catalog,
    /**
     * Units sold per product over the last 28 days that have sales (ending on the last day with a receipt, so a
     * shop whose POS import is a few days behind still gets a rate). ILMU's facts (grilling-log Q63).
     */
    async sold() {
      const [last] = await session.query<{ day: string | null }>(
        `select max((sold_at at time zone '${BAKERY_TIME_ZONE}')::date)::text as day from sales_receipts`);
      if (!last?.day) return { to: null, days: 0, products: [] as { product: string; units: number }[] };
      const products = await session.query<{ product: string; units: number }>(
        `select p.name as product, sum(l.quantity)::float as units
         from sales_receipts r join sales_lines l on l.receipt_id = r.id join products p on p.id = l.product_id
         where (r.sold_at at time zone '${BAKERY_TIME_ZONE}')::date between $1 and $2
         group by p.name having sum(l.quantity) > 0 order by p.name`, [addDays(last.day, -27), last.day]);
      return { to: last.day, days: 28, products: products.map((p) => ({ product: p.product, units: Number(p.units) })) };
    },
    // Today's numbers (the week's sales, best sellers, stock risks, open orders) read only report inputs.
    overview: () => reportResult(db, today, "overview", async () => {
      const from = addDays(today, -6);
      const [daily, items, tracked, bestSellers] = await Promise.all([
        dailySales({ from, to: today }), catalog(), orders.list(),
        session.query<{ product: string; units: number }>(
          `select p.name as product, sum(l.quantity) as units
           from sales_receipts r join sales_lines l on l.receipt_id = r.id join products p on p.id = l.product_id
           where (r.sold_at at time zone '${BAKERY_TIME_ZONE}')::date between $1 and $2
           group by p.name having sum(l.quantity) > 0 order by units desc, p.name limit 3`, [from, today]),
      ]);
      const byDay = new Map(daily.map((day) => [day.date, day]));
      const week = Array.from({ length: 7 }, (_, index) => {
        const date = addDays(today, index - 6);
        return { date, units: byDay.get(date)?.units ?? null };
      });
      return {
        week, daily,
        bestSellers,
        stockRisks: items.filter((item) => item.available <= item.safety ||
          item.batches.some((batch) => batch.date && batch.date <= addDays(today, 3))).length,
        inbound: tracked.filter((order) => order.status === "confirmed" || order.status === "sent").length,
      };
    }),
    alerts: () => collectAlerts({ insights: true }),

    /**
     * The bell's alerts (`bellAlerts` of the Actions page's): it asks on every page the Owner opens, and carries
     * no insight (overstock, slow sellers, bundles), so it skips the forecast and the weeks of sales they need.
     */
    bell: async () => bellAlerts(await collectAlerts({ insights: false })),

    async reports(request: 7 | 28 | 56 | ReportQuery) {
      const query = typeof request === "number" ? { days: String(request) } : request;
      const version = await reportVersion();
      const data = await readReport(query, reportSnapshot(db, version));
      const latest = await reportVersion();
      // If a write finished while evidence was being read, assemble against the new snapshot.
      return latest === version ? data : readReport(query, reportSnapshot(db, latest));
    },

    async integration() {
      const products = await session.query<{ posName: string; stockName: string }>(
        `select p.name as "posName", i.name as "stockName"
         from products p join ingredients i on i.id = p.stock_item_id order by p.name`,
      );
      return { format: memory.posFormat, attempts: memory.posAttempts, products };
    },
  };
}

export type Workspace = ReturnType<typeof workspaceFor>;
export type CatalogRow = Awaited<ReturnType<Workspace["catalog"]>>[number];
export type Reports = Awaited<ReturnType<Workspace["reports"]>>;
