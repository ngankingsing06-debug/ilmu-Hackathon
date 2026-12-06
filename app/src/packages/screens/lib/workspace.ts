import { addDays, type Bakery, type SalesEvidence } from "../../day/index.js";
import { BAKERY_TIME_ZONE, OWNER, type Db } from "../../db/index.js";
import type { OwnerReturnToSend } from "./types.js";
import type { OwnerMemory } from "./owner.js";
import { reportDays, reportPeriod, reportScope, type ReportPeriod, type ReportProduct, type ReportQuery, type ReportScope } from "./report-query.js";
import { reportSnapshot } from "./report-cache.js";
import { retailCatalog } from "./retail-demo.js";

export type Alerts = { kind: "out" | "low" | "expiry" | "expired" | "overstock" | "slow" | "bundle" | "return" | "order" | "draft" | "sync"; id?: number; subject: string; related?: string; value?: number; extra?: string; href: string };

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
      const details = retailCatalog(product.name);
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
         count(distinct r.id) filter (where matched)::int as receipts
       from sales_receipts r join sales_lines l on l.receipt_id = r.id join products p on p.id = l.product_id
       cross join lateral (select ($3::int is null or p.id = $3) and ($4::text is null or p.category = $4) as matched) selection
       where (r.sold_at at time zone '${BAKERY_TIME_ZONE}')::date between $1 and $2
       group by 1 order by 1 desc`, [period.from, period.to, scope?.productId ?? null, scope?.category ?? null]);

  // The forecast needs 70 days, the fixed insights need 56, and the selected lost-sales window
  // may need older evidence. Only read the extra part of that window separately.
  function reportEvidence(snapshot: ReturnType<typeof reportSnapshot>): SalesEvidence {
    const recent = { from: addDays(today, -69), to: today };
    const shared = () => snapshot.result("history", () => sales.historyWithReceipts(recent));
    const within = (date: string, window: ReportPeriod) => date >= window.from && date <= window.to;
    return {
      async history(window) {
        const older = window.from < recent.from
          ? snapshot.days("older history", { from: window.from, to: window.to < recent.from ? window.to : addDays(recent.from, -1) }, sales.history)
          : Promise.resolve([]);
        const current = window.to >= recent.from ? shared() : Promise.resolve(null);
        const [olderRows, currentRows] = await Promise.all([older, current]);
        return [...olderRows, ...(currentRows?.history.filter(row => within(row.date, window)) ?? [])];
      },
      async receipts(window) {
        // Outside the shared 70 days: read it, rather than cut the window short.
        if (window.from < recent.from || window.to > recent.to) return sales.receipts(window);
        return (await shared()).receipts.filter(row => within(row.date, window));
      },
      async datesWithSales(window) {
        // Check receipt dates independently of sale lines, including any receipt without lines.
        if (window.from < recent.from || window.to > recent.to) return sales.datesWithSales(window);
        return (await snapshot.result("receipt days", () => sales.datesWithSales(recent))).filter(date => within(date, window));
      },
      coveredUntil: () => snapshot.result("covered until", () => sales.coveredUntil()),
      stockOutDays: (window) => snapshot.result(`stock-out days:${window.from}:${window.to}`, () => sales.stockOutDays(window)),
    };
  }

  function fixedAnalytics(snapshot: ReturnType<typeof reportSnapshot>, evidence = reportEvidence(snapshot)) {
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
    const evidence = reportEvidence(snapshot);
    const insightsService = bakery.insights(OWNER, evidence);
    const [totals, core, waste, allLosses] = await Promise.all([
      snapshot.days("sales:" + scope.value, { from: previousPeriod.from, to: period.to }, (window) => dailySales(window, scope)),
      snapshot.result("core", async () => {
        const [items, tracked, analytics, evidenceDays] = await Promise.all([
          catalog(), orders.list(), fixedAnalytics(snapshot, evidence), evidence.datesWithSales(range),
        ]);
        return { items, tracked, ...analytics, evidenceDays };
      }),
      snapshot.result(`waste:${period.from}:${period.to}`, () => stock.wasteReport(period)),
      snapshot.days("losses", period, (window) => insightsService.lostSalesRange(window)),
    ]);
    const descendingTotals = totals.reverse();
    const daily = descendingTotals.filter(({ date }) => date >= period.from);
    const previous = descendingTotals.filter(({ date }) => date < period.from);
    const { items, tracked, insights, forecast, evidenceDays } = core;
    return {
      today, period, daily, previous, previousPeriod, products, scope, selection, items, waste, insights, evidenceDays: evidenceDays.length,
      forecast: forecast.map(({ product, planned, forecast }) => ({
        product, planned, evidence: forecast.earlySellOuts.of, early: forecast.earlySellOuts.count,
        typical: forecast.baseMedian, trend: forecast.trendFactor, festive: forecast.festiveFactor,
        reasons: forecast.reasons,
      })),
      losses: allLosses.filter(({ product }) => !scope.value || scopedNames.has(product)),
      orders: tracked.filter((order) => order.deliverOn >= period.from).map(({ id, supplier, deliverOn, status, total, paymentStatus }) => ({ id, supplier, deliverOn, status, total, paymentStatus })),
    };
  }

  async function reportVersion() {
    // The MVCC snapshot changes on committed mutations, including updates/deletes and stock
    // evidence changes. Read-only requests do not advance it.
    const [row] = await session.query<{ version: string }>("select pg_current_snapshot()::text as version");
    return `${today}:${row!.version}`;
  }

  return {
    catalog,
    async overview() {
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
    },
    async alerts() {
      const snapshot = reportSnapshot(db, await reportVersion());
      const evidence = reportEvidence(snapshot);
      const [items, { forecast, insights }, dataDays, purchaseOrders, claims] = await Promise.all([
        catalog(), fixedAnalytics(snapshot, evidence),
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
        if (order.status === "confirmed" || order.status === "sent" || (order.status === "received" && order.deliverOn >= addDays(today, -7))) alerts.push({ kind: "order", id: order.id, subject: order.supplier, extra: order.deliverOn, related: order.status === "confirmed" ? "Confirmed" : order.status === "sent" ? "Sent" : "Received", href: "/owner/orders" });
      }
      const latest = memory.posAttempts[0];
      if (!dataDays.includes(today)) alerts.push({ kind: "sync", subject: "Today’s POS export is missing", href: "/owner#pos" });
      if (latest?.error || latest?.result?.changedReceipts.length || latest?.result?.unknownProducts.length || latest?.result?.skipped.length) {
        alerts.push({ kind: "sync", subject: "Review the latest CSV import", extra: latest.error ?? latest.result?.unknownProducts.join(", "), href: "/owner/workspace?view=integrations" });
      }
      return alerts;
    },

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
