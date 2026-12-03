/**
 * The Stockvia retail API (docs/retail-api.md) on the RotiPilot backend. Every read returns the
 * projection the frontend's contracts (src/retail/contracts.ts) describe; every command runs through
 * the backend modules as the signed-in Actor, so Postgres still refuses Staff what they may not do.
 *
 * Only what the backend really does is advertised in the session (`sections`, `actions`): the
 * frontend hides everything else instead of showing screens with nothing behind them.
 */
import { createHash } from "node:crypto";
import { negotiationMessage } from "../../packages/agent/index";
import { OWNER, STAFF, type Actor, type Session } from "../../packages/db/index";
import { addDays } from "../../packages/day/index";
import { DEMO_SHOP } from "../../packages/demo-shop/index";
import { compareQuotes } from "../../packages/purchasing/index";
import { ShopError, type ShopOrder, type ShopProduct, type ShopQuote, type ShopSupplier } from "../../packages/shop/index";
import type { Lot } from "../../packages/stock/index";
import type { Commands, RetailSession, Section } from "../contracts";
import { remember, type ShopStore } from "./stores";

export type Role = "owner" | "staff";

/** A refusal the frontend shows as it is (service.ts reads `{error:{code,message,fields}}`). */
export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly fields: Record<string, string> = {}) {
    super(message);
  }
}

export interface Ctx {
  shop: ShopStore;
  role: Role;
  visitor: string;
}

const actorOf = (role: Role): Actor => (role === "owner" ? OWNER : STAFF);

const OWNER_SECTIONS: Section[] = ["dashboard", "products", "inventory", "sales", "insights", "purchasing", "orders", "suppliers", "reports", "settings"];
const STAFF_SECTIONS: Section[] = ["products", "inventory", "settings"];
const OWNER_ACTIONS = [
  "signOut", "saveProduct", "archiveProduct", "adjustStock", "importSales", "saveSupplier", "saveQuote", "saveOrder", "draftOrderFromQuote",
  "transitionOrder", "receiveOrder", "draftMessage", "exportReport", "viewQuotes", "viewSalesOverview", "viewSalesBreakdown", "viewTradingSignals",
  "viewRiskSummary", "viewIntegrations", "viewSyncRuns", "viewPurchasePlans", "approvePurchasePlan", "repricePurchasePlan",
];
const STAFF_ACTIONS = ["signOut", "adjustStock"];

export function sessionFor(ctx: Ctx, csrfToken: string): RetailSession {
  const owner = ctx.role === "owner";
  return {
    workspace: {
      id: "northline-demo", name: DEMO_SHOP.name, currency: DEMO_SHOP.currency, locale: "en-MY", businessDate: ctx.shop.today,
      timeZone: DEMO_SHOP.timeZone, businessType: DEMO_SHOP.businessType,
    },
    user: { id: `${ctx.visitor}:${ctx.role}`, name: owner ? "Shop owner (demo)" : "Shop staff (demo)", role: owner ? "Owner" : "Staff" },
    sections: owner ? OWNER_SECTIONS : STAFF_SECTIONS,
    actions: owner ? OWNER_ACTIONS : STAFF_ACTIONS,
    csrfToken,
  };
}

// --- small helpers ---------------------------------------------------------------------------

const round2 = (n: number) => Math.round(n * 100) / 100;
const round1 = (n: number) => Math.round(n * 10) / 10;
const nonNeg = (n: number) => Math.max(0, round2(n));
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const orderCode = (id: number) => `PO-${1000 + id}`;

function parseId(value: string | null | undefined, label = "record"): number {
  const text = (value ?? "").replace(/^PO-/, "");
  const n = Number(text);
  if (!Number.isInteger(n) || n <= 0) throw new ApiError(404, "NOT_FOUND", `This ${label} does not exist.`);
  return value?.startsWith("PO-") ? n - 1000 : n;
}

function ownerOnly(ctx: Ctx) {
  if (ctx.role !== "owner") throw new ApiError(403, "FORBIDDEN", "Your account does not have access to this operation.");
}

type Page<T> = { items: T[]; nextCursor: string | null; previousCursor: string | null; total: number };

/** Offset cursors over a list the server already filtered and sorted (stable order, ids last). */
function page<T>(all: T[], params: URLSearchParams): Page<T> {
  const limit = Math.min(100, Math.max(1, Number(params.get("limit")) || 25));
  const cursor = params.get("cursor");
  const start = cursor && /^o\d{1,6}$/.test(cursor) ? Math.min(Number(cursor.slice(1)), all.length) : 0;
  const items = all.slice(start, start + limit);
  return {
    items,
    nextCursor: start + limit < all.length ? `o${start + limit}` : null,
    previousCursor: start > 0 ? `o${Math.max(0, start - limit)}` : null,
    total: all.length,
  };
}

const matches = (q: string | null, ...fields: (string | null | undefined)[]) =>
  !q?.trim() || fields.some((f) => f?.toLowerCase().includes(q.trim().toLowerCase()));

function dateRange(params: URLSearchParams, fallbackDays: number, today: string) {
  const from = params.get("from");
  const to = params.get("to");
  const range = { from: from && ISO.test(from) ? from : addDays(today, -fallbackDays + 1), to: to && ISO.test(to) ? to : today };
  if (range.from > range.to) throw new ApiError(422, "INVALID_RANGE", "The start date must be on or before the end date.");
  return range;
}

const session = (ctx: Ctx, role: Role = ctx.role): Session => ctx.shop.db.as(actorOf(role));

// --- shared projections (memoised until the next change) --------------------------------------

interface StockLine {
  product: ShopProduct;
  onHand: number;
  available: number;
  incoming: number;
  lots: Lot[];
  nextExpiry: string | null;
  /** Average units sold a day over the last 28 days with a POS import. */
  dailyRate: number;
  status: "In stock" | "Low stock" | "Out of stock" | "Overstock";
}

const products = (ctx: Ctx) => remember(ctx.shop, `products:${ctx.role}`, () => ctx.shop.store.shop(actorOf(ctx.role)).products());
const suppliers = (ctx: Ctx) => remember(ctx.shop, "suppliers", () => ctx.shop.store.shop(OWNER).suppliers());
const quotes = (ctx: Ctx) => remember(ctx.shop, "quotes", () => ctx.shop.store.shop(OWNER).quotes());
const orders = (ctx: Ctx) => remember(ctx.shop, "orders", () => ctx.shop.store.shop(OWNER).orders());

/**
 * Stock per product. The ledger is the Owner's (migration 0005): Staff get the derived levels and
 * lot dates, the way their use-first list already does, never the movements or their value.
 */
function stockLines(ctx: Ctx): Promise<StockLine[]> {
  return remember(ctx.shop, `stock:${ctx.role}`, async () => {
    const [list, lots, open, rates] = await Promise.all([
      products(ctx),
      ctx.shop.store.stock(OWNER).batches(),
      orders(ctx),
      remember(ctx.shop, "rates", async () => {
        const today = ctx.shop.today;
        const rows = await session(ctx, "owner").query<{ name: string; sold: number; days: number }>(
          `with days as (select count(distinct (r.sold_at at time zone '${DEMO_SHOP.timeZone}')::date) as n from sales_receipts r
                         where (r.sold_at at time zone '${DEMO_SHOP.timeZone}')::date between $1 and $2)
           select p.name, coalesce(sum(l.quantity), 0) as sold, (select n from days) as days
           from products p left join sales_lines l on l.product_id = p.id
             and l.receipt_id in (select id from sales_receipts r where (r.sold_at at time zone '${DEMO_SHOP.timeZone}')::date between $1 and $2)
           group by p.name`,
          [addDays(today, -28), addDays(today, -1)],
        );
        return new Map(rows.map((r) => [r.name, r.days > 0 ? r.sold / r.days : 0]));
      }),
    ]);
    const incoming = new Map<number, number>();
    for (const o of open) {
      if (o.status !== "confirmed" && o.status !== "sent") continue;
      for (const l of o.lines) if (l.productId !== null) incoming.set(l.productId, (incoming.get(l.productId) ?? 0) + Math.max(0, l.ordered - l.received));
    }
    return list.map((product): StockLine => {
      const own = lots.filter((l) => l.ingredient === product.name && l.remaining > 0);
      const onHand = round2(own.reduce((n, l) => n + l.remaining, 0));
      const available = nonNeg(onHand);
      const dailyRate = rates.get(product.name) ?? 0;
      const expiries = own.map((l) => l.expiryDate).filter((d): d is string => d !== null).sort();
      const status = available <= 0 ? "Out of stock"
        : available <= product.safetyStock ? "Low stock"
        : dailyRate > 0 && available > dailyRate * 60 && available > product.safetyStock * 3 ? "Overstock"
        : "In stock";
      return { product, onHand, available, incoming: round2(incoming.get(product.id) ?? 0), lots: own, nextExpiry: expiries[0] ?? null, dailyRate, status };
    });
  });
}

const imageOf = (p: { imageUrl: string | null }) => p.imageUrl ?? undefined;

function inventoryRow(ctx: Ctx, s: StockLine) {
  const owner = ctx.role === "owner";
  return {
    productId: String(s.product.id), sku: s.product.sku, productName: s.product.name, unit: s.product.unitLabel, available: s.available,
    incoming: s.incoming, ...(owner && s.product.costPrice !== null ? { value: round2(s.available * s.product.costPrice) } : {}),
    status: s.status, nextExpiry: s.nextExpiry, imageUrl: imageOf(s.product), minimum: s.product.safetyStock,
    ...(s.product.packaging ? { packaging: s.product.packaging } : {}), ...(s.product.brand ? { brand: s.product.brand } : {}),
    ...(s.dailyRate > 0 ? { daysRemaining: round1(s.available / s.dailyRate) } : {}),
  };
}

function productRow(ctx: Ctx, p: ShopProduct, stock?: StockLine) {
  return {
    id: String(p.id), version: p.version, name: p.name, sku: p.sku, barcode: p.barcode, brand: p.brand, category: p.category, unit: p.unitLabel,
    sellingPrice: p.sellingPrice, ...(ctx.role === "owner" && p.costPrice !== null ? { costPrice: p.costPrice } : {}),
    available: stock?.available ?? 0, minimum: p.safetyStock, active: p.active, imageUrl: imageOf(p),
    ...(p.packaging ? { packaging: p.packaging } : {}), source: "stockvia" as const, editable: ctx.role === "owner",
  };
}

/** The 8-week analyses (insights package): substitutions, declines, bundles. */
const insightsReport = (ctx: Ctx) => remember(ctx.shop, "insights", () => ctx.shop.store.insights(OWNER).report({ asOf: ctx.shop.today }));
const outlook = (ctx: Ctx, days: number) => remember(ctx.shop, `outlook:${days}`, () => ctx.shop.store.planning(OWNER).demandOutlook({ date: ctx.shop.today, days }));
const reorder = (ctx: Ctx) => remember(ctx.shop, "reorder", () => ctx.shop.store.planning(OWNER).previewReorder({ date: ctx.shop.today }));

interface SaleRow { id: string; receipt: string; date: string; soldAt: Date; total: number; itemCount: number }

/** Receipt ids are the POS number on its day (migration 0011): the API id is the row id. */
function salesRows(ctx: Ctx, range: { from: string; to: string }): Promise<SaleRow[]> {
  return remember(ctx.shop, `sales:${range.from}:${range.to}`, () =>
    session(ctx, "owner").query<SaleRow>(
      `select r.id::text as id, r.pos_receipt_id as receipt, (r.sold_at at time zone '${DEMO_SHOP.timeZone}')::date as date, r.sold_at as "soldAt",
              sum(l.quantity * l.unit_price) as total, count(l.id)::int as "itemCount"
       from sales_receipts r join sales_lines l on l.receipt_id = r.id
       where (r.sold_at at time zone '${DEMO_SHOP.timeZone}')::date between $1 and $2
       group by r.id order by r.sold_at desc, r.id desc`,
      [range.from, range.to],
    ),
  );
}

function dailyTrend(ctx: Ctx, range: { from: string; to: string }) {
  return remember(ctx.shop, `trend:${range.from}:${range.to}`, async () => {
    const rows = await session(ctx, "owner").query<{ date: string; revenue: number; transactions: number }>(
      `select (r.sold_at at time zone '${DEMO_SHOP.timeZone}')::date as date, sum(l.quantity * l.unit_price) as revenue, count(distinct r.id)::int as transactions
       from sales_receipts r join sales_lines l on l.receipt_id = r.id
       where (r.sold_at at time zone '${DEMO_SHOP.timeZone}')::date between $1 and $2 group by 1 order by 1`,
      [range.from, range.to],
    );
    const out: { date: string; revenue: number; transactions: number }[] = [];
    for (let d = range.from; d <= range.to; d = addDays(d, 1)) {
      const row = rows.find((r) => r.date === d);
      out.push({ date: d, revenue: round2(row?.revenue ?? 0), transactions: row?.transactions ?? 0 });
    }
    return out.slice(-90);
  });
}

interface MovementRow { id: number; product: string; sku: string; unit: string; image: string | null; quantity: number; kind: string; note: string | null; at: Date; expiry: string | null; delivery: number | null; actorNote: string | null }

const movementType = (m: MovementRow) =>
  m.kind === "sold" ? "sale"
  : m.kind === "received" ? (m.delivery !== null ? "receipt" : "stock-in")
  : m.kind === "waste" ? (/expir/i.test(m.note ?? "") ? "expired" : "damaged")
  : m.kind === "consumed" ? "stock-out"
  : "adjustment";

function movements(ctx: Ctx): Promise<MovementRow[]> {
  return remember(ctx.shop, "movements", () =>
    session(ctx, "owner").query<MovementRow>(
      `select m.id, p.name as product, coalesce(p.sku, 'SKU-' || p.id) as sku, coalesce(p.unit_label, i.unit) as unit, p.image_url as image,
              m.quantity, m.kind, m.note, m.occurred_at as at, m.expiry_date as expiry, m.delivery_line_id as delivery
       from stock_movements m join ingredients i on i.id = m.ingredient_id join products p on p.ingredient_id = i.id
       order by m.occurred_at desc, m.id desc`,
    ),
  );
}

const localDate = (at: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: DEMO_SHOP.timeZone }).format(at);

function movementRow(m: MovementRow) {
  const type = movementType(m);
  return {
    id: String(m.id), productName: m.product, sku: m.sku, quantity: m.quantity, unit: m.unit, date: localDate(m.at), type,
    note: m.note ?? (type === "sale" ? "POS sale" : ""), imageUrl: m.image ?? undefined,
    details: { occurredAt: m.at.toISOString(), ...(m.expiry ? { batchCode: `EXP ${m.expiry}` } : {}) },
  };
}

const ORDER_STATUS: Record<ShopOrder["status"], string> = { draft: "Draft", confirmed: "Confirmed", sent: "Ordered", received: "Received", cancelled: "Cancelled" };

function orderStatus(o: ShopOrder) {
  if (o.status === "sent" && o.lines.some((l) => l.received > 0)) return "Partially Received";
  return ORDER_STATUS[o.status];
}

function orderRow(o: ShopOrder) {
  return {
    id: orderCode(o.id), version: o.version, supplierId: String(o.supplierId), supplierName: o.supplier, status: orderStatus(o),
    createdOn: o.createdOn, expectedOn: o.expectedOn, ...(o.total !== null ? { total: nonNeg(o.total) } : {}),
  };
}

function allowedActions(o: ShopOrder) {
  if (o.status === "draft") return ["edit", "confirm", "cancel"];
  if (o.status === "confirmed") return ["order", "return-to-draft", "cancel"];
  if (o.status === "sent") return o.lines.some((l) => l.received > 0) ? ["receive"] : ["receive", "cancel"];
  return [];
}

// --- reads -----------------------------------------------------------------------------------

type Reader = (ctx: Ctx, params: URLSearchParams) => Promise<unknown>;

const forOwner = (read: Reader): Reader => async (ctx, params) => {
  ownerOnly(ctx);
  return read(ctx, params);
};

async function findProduct(ctx: Ctx, id: string | null) {
  const productId = parseId(id, "product");
  const p = (await products(ctx)).find((x) => x.id === productId);
  if (!p) throw new ApiError(404, "NOT_FOUND", "This product does not exist.");
  return p;
}

async function forecastRows(ctx: Ctx, params: URLSearchParams) {
  const horizon = [7, 14, 30].includes(Number(params.get("horizon"))) ? Number(params.get("horizon")) : 7;
  const [out, stock] = await Promise.all([outlook(ctx, horizon), stockLines(ctx)]);
  const only = params.get("productId");
  return stock
    .filter((s) => s.product.active && (!only || String(s.product.id) === only) && matches(params.get("q"), s.product.name, s.product.sku))
    .map((s) => {
      const o = out.find((x) => x.product === s.product.name);
      const history = o?.history ?? [];
      const observed = history.slice(-horizon).reduce((n, h) => n + h.sold, 0);
      const base = {
        id: String(s.product.id), productId: String(s.product.id), sku: s.product.sku, productName: s.product.name, unit: s.product.unitLabel,
        horizonDays: horizon, observedUnits: nonNeg(observed), imageUrl: imageOf(s.product),
        ...(s.product.brand ? { brand: s.product.brand } : {}), ...(s.product.packaging ? { packaging: s.product.packaging } : {}),
        available: s.available, incoming: s.incoming, safetyStock: s.product.safetyStock,
      };
      if (!o || o.knownDays < 14 || history.length < 14) {
        return { ...base, result: { status: "insufficient-data" as const, reason: "Fewer than 14 days of POS sales were imported: the forecast needs at least two weeks." } };
      }
      // The forecast is a median of same weekdays × trend (forecast package); the band shows ±20%,
      // the trend cap the forecast itself allows (0.8–1.2).
      let cumulative = 0;
      let stockoutOn: string | null = null;
      const series = o.days.map((d) => {
        cumulative += d.demand;
        if (stockoutOn === null && cumulative > s.available) stockoutOn = d.date;
        return { date: d.date, units: round1(d.demand), low: round1(d.demand * 0.8), high: round1(d.demand * 1.2) };
      });
      const demand = round1(o.days.reduce((n, d) => n + d.demand, 0));
      return {
        ...base,
        result: {
          status: "ready" as const, demand, low: round1(demand * 0.8), high: round1(demand * 1.2), stockoutOn,
          rationale: o.days[0]?.reasons.slice(0, 3).join(" ") || "Median of recent same weekdays × trend.", generatedOn: ctx.shop.today, source: "analytics" as const,
          historicalSeries: history.slice(-28).map((h) => ({ date: h.date, units: h.sold })), forecastSeries: series,
        },
      };
    });
}

async function riskRows(ctx: Ctx) {
  const [stock, outlook7] = await Promise.all([stockLines(ctx), outlook(ctx, 7)]);
  const today = ctx.shop.today;
  const rows: {
    id: string; productId: string; productName: string; sku: string; batchId?: string; risk: string; riskCode: "supply" | "expiry" | "expired" | "overstock" | "slow";
    severity: "high" | "medium" | "low"; expectedOn: string | null; reason: string; action: string; imageUrl?: string; source: "analytics"; exposure?: number; daysRemaining?: number; promotionEligible?: boolean;
  }[] = [];
  const days = (a: string, b: string) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);
  for (const s of stock) {
    if (!s.product.active) continue;
    const p = s.product;
    const base = { productId: String(p.id), productName: p.name, sku: p.sku, imageUrl: imageOf(p), source: "analytics" as const };
    const cost = ctx.role === "owner" ? p.costPrice : null;
    for (const lot of s.lots) {
      if (lot.expiryDate === null) continue;
      const left = days(today, lot.expiryDate);
      const exposure = cost !== null ? { exposure: round2(lot.remaining * cost) } : {};
      if (left < 0) {
        rows.push({ ...base, ...exposure, id: `expired-${lot.id}`, batchId: String(lot.id), risk: "Expired stock on hand", riskCode: "expired", severity: "high", expectedOn: lot.expiryDate,
          reason: `${lot.remaining} ${p.unitLabel} expired on ${lot.expiryDate} and must not be sold.`, action: "Take it off the shelf and record it as expired waste." });
      } else if (left <= 7) {
        const sellable = s.dailyRate * left;
        rows.push({ ...base, ...exposure, id: `expiry-${lot.id}`, batchId: String(lot.id), risk: "Expiring soon", riskCode: "expiry", severity: left <= 3 ? "high" : "medium",
          expectedOn: lot.expiryDate, daysRemaining: left, promotionEligible: true,
          reason: `${lot.remaining} ${p.unitLabel} expire on ${lot.expiryDate}; at ${round1(s.dailyRate)} a day about ${Math.floor(sellable)} will sell by then.`,
          action: sellable >= lot.remaining ? "Move this lot to the front so it sells first." : "Put the lot on offer or ask the Supplier about a return before it expires." });
      }
    }
    const o = outlook7.find((x) => x.product === p.name);
    let cumulative = 0;
    let runsOut: string | null = null;
    for (const d of o?.days ?? []) {
      cumulative += d.demand;
      if (runsOut === null && cumulative > s.available + s.incoming) runsOut = d.date;
    }
    if (s.available <= 0) {
      rows.push({ ...base, id: `out-${p.id}`, risk: "Out of stock", riskCode: "supply", severity: "high", expectedOn: today,
        reason: s.incoming > 0 ? `Nothing on the shelf; ${s.incoming} ${p.unitLabel} are on order.` : "Nothing on the shelf and nothing on order.",
        action: s.incoming > 0 ? "Chase the open purchase order." : "Order now from Purchasing." });
    } else if (runsOut !== null) {
      const left = days(today, runsOut);
      rows.push({ ...base, id: `stockout-${p.id}`, risk: "Stockout forecast", riskCode: "supply", severity: left <= 2 ? "high" : "medium", expectedOn: runsOut, daysRemaining: left,
        reason: `Expected sales of ${round1(cumulative)} ${p.unitLabel} in 7 days are more than the ${s.available} on hand and ${s.incoming} on order.`,
        action: "Review the replenishment suggestion in Purchasing." });
    } else if (s.status === "Overstock") {
      rows.push({ ...base, id: `over-${p.id}`, risk: "Overstock", riskCode: "overstock", severity: "low", expectedOn: null, promotionEligible: true,
        ...(s.dailyRate > 0 ? { daysRemaining: round1(s.available / s.dailyRate) } : {}),
        ...(cost !== null ? { exposure: round2(s.available * cost) } : {}),
        reason: `${s.available} ${p.unitLabel} on hand is more than 60 days of sales at ${round1(s.dailyRate)} a day.`,
        action: "Pause orders for this item and consider a bundle or offer." });
    }
  }
  const rank = { high: 0, medium: 1, low: 2 };
  return rows.sort((a, b) => rank[a.severity] - rank[b.severity] || (a.expectedOn ?? "9999").localeCompare(b.expectedOn ?? "9999") || a.id.localeCompare(b.id));
}

async function replenishmentRows(ctx: Ctx) {
  const [plan, stock, out] = await Promise.all([reorder(ctx), stockLines(ctx), outlook(ctx, 7)]);
  const short = new Map(plan.shortBeforeDelivery.map((s) => [s.ingredient, s]));
  return plan.orders.flatMap((o) =>
    o.lines.filter((l) => l.quantity > 0).map((l) => {
      const s = stock.find((x) => x.product.name === l.ingredient);
      const p = s?.product;
      const o7 = out.find((x) => x.product === l.ingredient);
      let cumulative = 0;
      let stockoutOn: string | null = null;
      for (const d of o7?.days ?? []) {
        cumulative += d.demand;
        if (stockoutOn === null && s && cumulative > s.available + s.incoming) stockoutOn = d.date;
      }
      const gap = short.get(l.ingredient);
      const priority: "urgent" | "soon" | "monitor" = gap || (s && s.available <= (p?.safetyStock ?? 0)) ? "urgent" : stockoutOn ? "soon" : "monitor";
      return {
        id: String(p?.id ?? l.id), version: `${ctx.shop.today}:${l.quantity}`, productId: String(p?.id ?? l.id), productName: l.ingredient,
        suggestedQuantity: l.quantity, unit: p?.unitLabel ?? l.unit,
        reason: gap ? `${l.explanation} Runs short by ${gap.short} before this delivery (from ${gap.firstShortOn}).` : l.explanation,
        priority, dueOn: o.deliverOn, imageUrl: p ? imageOf(p) : undefined,
        ...(s ? { available: s.available, incoming: s.incoming, safetyStock: p!.safetyStock } : {}),
        demand: round1(cumulative), stockoutOn,
      };
    }),
  ).sort((a, b) => ({ urgent: 0, soon: 1, monitor: 2 })[a.priority] - ({ urgent: 0, soon: 1, monitor: 2 })[b.priority] || a.productName.localeCompare(b.productName));
}

function quoteRow(q: ShopQuote, image?: string) {
  return {
    id: String(q.id), version: q.version, supplierId: String(q.supplierId), supplierName: q.supplier, productId: String(q.productId), productName: q.product,
    unitCost: q.unitCost, minimum: q.minimum, packSize: q.packSize, deliveryFee: q.deliveryFee, discount: q.discount, leadDays: q.leadDays, recordedOn: q.quotedOn, imageUrl: image,
  };
}

/** What a quote would really sell: at least the need and the minimum, in whole packs. */
const quoteQuantity = (q: ShopQuote, need: number) => Math.ceil(Math.max(need, q.minimum) / q.packSize - 1e-9) * q.packSize;

function supplierRow(s: ShopSupplier) {
  return { id: String(s.id), version: s.version, name: s.name, contact: s.contact, email: s.email, phone: s.phone, active: s.active, whatsapp: s.whatsapp };
}

/**
 * Purchase plans (the AI purchasing assistant, grilling-log Q39): every Reorder line is priced with
 * compareQuotes over that product's recorded quotations, and the lines are grouped by the Supplier
 * whose quote wins (cheapest total that still arrives in time). One plan per Supplier.
 *
 * `version` is a fingerprint of what the Owner sees (quantities, quotes and their versions) plus the
 * quantities the Owner changed, so approving re-checks exactly the reviewed plan (409 if it moved).
 */
type Amounts = Record<string, number>;

function encodeAmounts(amounts: Amounts) {
  return Buffer.from(JSON.stringify(Object.entries(amounts).sort())).toString("base64url");
}

function decodeAmounts(text: string): Amounts {
  try {
    const pairs = JSON.parse(Buffer.from(text, "base64url").toString("utf8")) as unknown;
    if (!Array.isArray(pairs) || pairs.length > 30) return {};
    return Object.fromEntries(pairs.filter((p): p is [string, number] => Array.isArray(p) && typeof p[0] === "string" && typeof p[1] === "number" && p[1] > 0 && p[1] <= 1e6));
  } catch {
    return {};
  }
}

async function purchasePlans(ctx: Ctx, amounts: Amounts = {}) {
  const today = ctx.shop.today;
  const [lines, list, supplierList, catalog] = await Promise.all([replenishmentRows(ctx), quotes(ctx), suppliers(ctx), products(ctx)]);
  type PlanLine = {
    productId: string; productName: string; sku: string; brand?: string; packaging?: string; imageUrl?: string; quantity: number; unit: string; available?: number;
    incoming?: number; safetyStock?: number; demand?: number; stockoutOn: string | null; supplier: string; quoteId: string; quoteVersion: string; quoteState: "confirmed" | "expired";
    quoteExpiresOn?: string; unitCost: number; total: number; reason: string; quote: ShopQuote; saving: number;
  };
  const chosen: PlanLine[] = [];
  const unquoted: string[] = [];
  for (const line of lines) {
    const p = catalog.find((x) => String(x.id) === line.productId);
    const own = list.filter((q) => String(q.productId) === line.productId);
    if (!p || !own.length) {
      unquoted.push(line.productName);
      continue;
    }
    const need = amounts[line.productId] ?? line.suggestedQuantity;
    const neededBy = line.dueOn ?? addDays(today, 2);
    const label = (q: ShopQuote) => `${q.supplier} (quote ${q.id})`;
    const result = compareQuotes({
      need: { item: p.name, unit: p.unitLabel, quantity: need, neededBy, today },
      quotes: own.map((q) => ({ supplier: label(q), unitPrice: q.unitCost, deliveryFee: q.deliveryFee - q.discount, minimumQuantity: quoteQuantity(q, need), arrivesOn: addDays(today, q.leadDays), validUntil: q.validUntil ?? addDays(today, 30) })),
    });
    const best = result.recommended ?? result.options[0]!;
    const quote = own.find((q) => label(q) === best.supplier)!;
    // Savings against buying the same need from the item's usual Supplier, when they quoted.
    const usual = result.options.find((o) => own.find((q) => label(q) === o.supplier)?.supplierId === p.supplierId);
    const why = result.recommended ? result.reason.replace(/ \(quote \d+\)/g, "") : `No quotation arrives by ${neededBy}; the soonest is shown.`;
    chosen.push({
      productId: line.productId, productName: p.name, sku: p.sku, ...(p.brand ? { brand: p.brand } : {}), ...(p.packaging ? { packaging: p.packaging } : {}), imageUrl: imageOf(p),
      quantity: best.quantity, unit: p.unitLabel, available: line.available, incoming: line.incoming, safetyStock: line.safetyStock, demand: line.demand, stockoutOn: line.stockoutOn,
      supplier: quote.supplier, quoteId: String(quote.id), quoteVersion: quote.version, quoteState: best.validUntil < today ? "expired" : "confirmed", quoteExpiresOn: best.validUntil,
      unitCost: quote.unitCost, total: round2(best.quantity * quote.unitCost), reason: `${line.reason} ${why}`,
      quote, saving: usual && usual.supplier !== best.supplier ? Math.max(0, round2(usual.total - best.total)) : 0,
    });
  }
  const bySupplier = new Map<number, PlanLine[]>();
  for (const line of chosen) bySupplier.set(line.quote.supplierId, [...(bySupplier.get(line.quote.supplierId) ?? []), line]);
  return [...bySupplier].map(([supplierId, group]) => {
    const supplier = supplierList.find((x) => x.id === supplierId)!;
    const subtotal = round2(group.reduce((n, l) => n + l.total, 0));
    const delivery = Math.max(...group.map((l) => l.quote.deliveryFee));
    const discount = Math.max(...group.map((l) => l.quote.discount));
    const lead = Math.max(...group.map((l) => l.quote.leadDays));
    const own = Object.fromEntries(Object.entries(amounts).filter(([id]) => group.some((l) => l.productId === id)));
    const fingerprint = createHash("sha256").update(JSON.stringify([today, group.map((l) => [l.productId, l.quoteId, l.quoteVersion, l.quantity])])).digest("base64url").slice(0, 16);
    const risks = [
      ...group.filter((l) => l.stockoutOn !== null && l.stockoutOn < addDays(today, lead)).map((l) => `${l.productName} is expected to run out on ${l.stockoutOn}, before this delivery.`),
      ...group.filter((l) => l.quoteState === "expired").map((l) => `${l.productName}: the quotation expired on ${l.quoteExpiresOn}. Ask ${supplier.name} for a new price.`),
      ...(unquoted.length ? [`No quotation recorded for ${unquoted.join(", ")}: not in any plan.`] : []),
    ];
    return {
      id: `PP-${supplierId}`, version: `${fingerprint}.${encodeAmounts(own)}`, status: "review" as const,
      guidance: `${group.length} item${group.length === 1 ? "" : "s"} from the Reorder list, priced from ${supplier.name}'s recorded quotations${supplier.isContract ? " (contract Supplier)" : ""}.`,
      lines: group.map(({ quote: _q, saving: _s, productId, ...l }) => ({ id: productId, productId, ...l })),
      subtotal, delivery, discount, total: nonNeg(subtotal + delivery - discount),
      ...(group.some((l) => l.saving > 0) ? { estimatedSavings: round2(group.reduce((n, l) => n + l.saving, 0)) } : {}),
      expectedOn: addDays(today, lead), transport: `${supplier.name} delivers (${lead} day${lead === 1 ? "" : "s"})`,
      paymentArrangement: supplier.isContract ? "Contract terms" : "As agreed with the Supplier: record payment on the order",
      risks,
    };
  }).sort((a, b) => a.id.localeCompare(b.id));
}

async function planFor(ctx: Ctx, id: string, version: string) {
  const [fingerprint, encoded = ""] = version.split(".");
  const amounts = decodeAmounts(encoded);
  const plan = (await purchasePlans(ctx, amounts)).find((p) => p.id === id);
  if (!plan) throw new ApiError(404, "NOT_FOUND", "This purchase plan is no longer needed: stock or orders changed. Refresh the plans.");
  if (!plan.version.startsWith(`${fingerprint}.`)) throw new ApiError(409, "STALE_PLAN", "The plan changed since you reviewed it (stock, quotes or quantities). Review it again.");
  return plan;
}

async function dashboard(ctx: Ctx, params: URLSearchParams) {
  const days = [7, 14, 30].includes(Number(params.get("days"))) ? Number(params.get("days")) : 7;
  const today = ctx.shop.today;
  const [stock, trend, open, risks, plan, moves] = await Promise.all([
    stockLines(ctx), dailyTrend(ctx, { from: addDays(today, -days + 1), to: today }), orders(ctx), riskRows(ctx), replenishmentRows(ctx), movements(ctx),
  ]);
  const todayRow = trend.find((t) => t.date === today);
  // Today is still open (the POS export so far): compare with yesterday up to the same time of day.
  const [sameTime] = await remember(ctx.shop, "same-time-yesterday", () =>
    session(ctx, "owner").query<{ revenue: number | null }>(
      `with cutoff as (select max((sold_at at time zone '${DEMO_SHOP.timeZone}')::time) as t from sales_receipts
                       where (sold_at at time zone '${DEMO_SHOP.timeZone}')::date = $1)
       select sum(l.quantity * l.unit_price) as revenue from sales_lines l join sales_receipts r on r.id = l.receipt_id
       where (r.sold_at at time zone '${DEMO_SHOP.timeZone}')::date = $2 and (r.sold_at at time zone '${DEMO_SHOP.timeZone}')::time <= (select t from cutoff)`,
      [today, addDays(today, -1)],
    ),
  );
  const best = await remember(ctx.shop, `best:${days}`, () =>
    session(ctx, "owner").query<{ id: number; units: number }>(
      `select l.product_id as id, sum(l.quantity) as units from sales_lines l join sales_receipts r on r.id = l.receipt_id
       where (r.sold_at at time zone '${DEMO_SHOP.timeZone}')::date between $1 and $2 group by 1 order by 2 desc, 1 limit 8`,
      [addDays(today, -days + 1), today],
    ),
  );
  const priorities = [
    ...risks.filter((r) => r.severity === "high").slice(0, 4).map((r) => ({ id: r.id, title: `${r.productName}: ${r.risk}`, description: r.action, section: "insights" as const, source: "analytics" as const })),
    ...plan.filter((r) => r.priority === "urgent").slice(0, 3).map((r) => ({ id: `reorder-${r.id}`, title: `Reorder ${r.productName}`, description: `Suggested ${r.suggestedQuantity} ${r.unit} for delivery by ${r.dueOn}.`, section: "purchasing" as const, source: "analytics" as const })),
    ...open.filter((o) => o.status === "sent" && o.expectedOn <= addDays(today, 1)).slice(0, 2).map((o) => ({ id: `receive-${o.id}`, title: `Receive ${orderCode(o.id)} from ${o.supplier}`, description: `Expected ${o.expectedOn}. Count the goods and record expiry dates.`, section: "orders" as const, source: "analytics" as const })),
  ].slice(0, 15);
  return {
    salesToday: round2(todayRow?.revenue ?? 0),
    salesChange: todayRow && todayRow.revenue > 0 && (sameTime?.revenue ?? 0) > 0 ? round2((todayRow.revenue - sameTime!.revenue!) / sameTime!.revenue!) : null,
    inventoryValue: round2(stock.reduce((n, s) => n + s.available * (s.product.costPrice ?? 0), 0)),
    activeProducts: stock.filter((s) => s.product.active).length,
    openOrders: open.filter((o) => o.status === "draft" || o.status === "confirmed" || o.status === "sent").length,
    lowStock: stock.filter((s) => s.product.active && (s.status === "Low stock" || s.status === "Out of stock")).length,
    chart: trend,
    watchlist: stock.filter((s) => s.product.active && s.status !== "In stock").sort((a, b) => a.available / Math.max(1, a.product.safetyStock) - b.available / Math.max(1, b.product.safetyStock)).slice(0, 8).map((s) => inventoryRow(ctx, s)),
    priorities,
    bestSellers: best.flatMap((b) => {
      const s = stock.find((x) => x.product.id === b.id);
      return s ? [{ productId: String(b.id), name: s.product.name, units: b.units, unit: s.product.unitLabel, imageUrl: imageOf(s.product), ...(s.product.brand ? { brand: s.product.brand } : {}), ...(s.product.packaging ? { packaging: s.product.packaging } : {}) }] : [];
    }),
    activity: moves.filter((m) => m.kind !== "sold").slice(0, 8).map(movementRow),
  };
}

async function report(ctx: Ctx, params: URLSearchParams) {
  const kind = params.get("kind") ?? "sales";
  const today = ctx.shop.today;
  const range = dateRange(params, 30, today);
  if (kind === "sales") {
    const [trend, lines] = await Promise.all([
      dailyTrend(ctx, range),
      session(ctx, "owner").query<{ id: number; name: string; category: string; units: number; revenue: number; cost: number | null }>(
        `select p.id, p.name, coalesce(p.category, 'General') as category, sum(l.quantity) as units, sum(l.quantity * l.unit_price) as revenue,
                sum(l.quantity) * (select sp.unit_price from supplier_prices sp where sp.ingredient_id = p.ingredient_id
                                   order by (sp.supplier_id = (select default_supplier_id from ingredients where id = p.ingredient_id)) desc nulls last, sp.quoted_on desc limit 1) as cost
         from sales_lines l join sales_receipts r on r.id = l.receipt_id join products p on p.id = l.product_id
         where (r.sold_at at time zone '${DEMO_SHOP.timeZone}')::date between $1 and $2 group by p.id order by revenue desc, p.id`,
        [range.from, range.to],
      ),
    ]);
    const revenue = round2(lines.reduce((n, l) => n + l.revenue, 0));
    const cost = round2(lines.reduce((n, l) => n + (l.cost ?? 0), 0));
    const transactions = trend.reduce((n, t) => n + t.transactions, 0);
    const categories = new Map<string, number>();
    for (const l of lines) categories.set(l.category, (categories.get(l.category) ?? 0) + l.revenue);
    return {
      metrics: [
        { id: "revenue", label: "Net sales", value: revenue, unit: "currency", basis: "actual" },
        { id: "gross-profit", label: "Gross profit (at latest buying price)", value: round2(revenue - cost), unit: "currency", basis: "estimate" },
        { id: "margin", label: "Gross margin", value: revenue > 0 ? round2((revenue - cost) / revenue) : 0, unit: "ratio", basis: "estimate" },
        { id: "transactions", label: "Transactions", value: transactions, unit: "count", basis: "actual" },
      ],
      rows: page(lines.map((l) => ({ id: String(l.id), label: l.name, quantity: l.units, value: round2(l.revenue), status: null, basis: "actual" as const })), params),
      trend, period: range,
      categoryRevenue: [...categories].map(([category, r]) => ({ category, revenue: round2(r) })).sort((a, b) => b.revenue - a.revenue),
    };
  }
  if (kind === "inventory") {
    const stock = await stockLines(ctx);
    const value = round2(stock.reduce((n, s) => n + s.available * (s.product.costPrice ?? 0), 0));
    const waste = await ctx.shop.store.stock(OWNER).wasteReport(range);
    return {
      metrics: [
        { id: "value", label: "Inventory value (at buying price)", value, unit: "currency", basis: "estimate" },
        { id: "low", label: "Low or out of stock", value: stock.filter((s) => s.status === "Low stock" || s.status === "Out of stock").length, unit: "count", basis: "actual" },
        { id: "waste", label: "Waste in period", value: round2(waste.reduce((n, w) => n + (w.value ?? 0), 0)), unit: "currency", basis: "actual" },
      ],
      rows: page(stock.map((s) => ({ id: String(s.product.id), label: s.product.name, quantity: s.available, value: round2(s.available * (s.product.costPrice ?? 0)), status: s.status, basis: "actual" as const })), params),
      trend: [], period: range,
    };
  }
  if (kind === "purchasing") {
    const list = (await orders(ctx)).filter((o) => o.createdOn >= range.from && o.createdOn <= range.to);
    const spend = round2(list.filter((o) => o.status !== "cancelled" && o.status !== "draft").reduce((n, o) => n + (o.total ?? 0), 0));
    return {
      metrics: [
        { id: "orders", label: "Purchase orders", value: list.length, unit: "count", basis: "actual" },
        { id: "spend", label: "Committed spend", value: spend, unit: "currency", basis: "actual" },
      ],
      rows: page(list.map((o) => ({ id: orderCode(o.id), label: `${orderCode(o.id)} · ${o.supplier}`, quantity: o.lines.reduce((n, l) => n + l.ordered, 0), value: o.total, status: orderStatus(o), basis: "actual" as const })), params),
      trend: [], period: range,
    };
  }
  throw new ApiError(501, "NOT_AVAILABLE", "This report is not available on the connected service yet.");
}

const reads: Record<string, Reader> = {
  dashboard: forOwner(dashboard),

  async products(ctx, params) {
    const [list, stock] = await Promise.all([products(ctx), stockLines(ctx)]);
    const status = params.get("status");
    return page(
      list
        .filter((p) => matches(params.get("q"), p.name, p.sku, p.barcode, p.brand) && (!params.get("category") || p.category === params.get("category")) && (!params.get("brand") || p.brand === params.get("brand")))
        .filter((p) => !status || (status === "Active" ? p.active : status === "Archived" || status === "Inactive" ? !p.active : true))
        .map((p) => productRow(ctx, p, stock.find((s) => s.product.id === p.id))),
      params,
    );
  },

  async product(ctx, params) {
    const p = await findProduct(ctx, params.get("id"));
    return productRow(ctx, p, (await stockLines(ctx)).find((s) => s.product.id === p.id));
  },

  async productOptions(ctx, params) {
    return page((await products(ctx)).filter((p) => p.active && matches(params.get("q"), p.name, p.sku, p.barcode)).map((p) => ({ id: String(p.id), label: `${p.name} · ${p.sku}` })), params);
  },

  async inventory(ctx, params) {
    const status = params.get("status");
    return page(
      (await stockLines(ctx))
        .filter((s) => s.product.active && (!status || s.status === status) && matches(params.get("q"), s.product.name, s.product.sku, s.product.barcode))
        .map((s) => inventoryRow(ctx, s)),
      params,
    );
  },

  async batches(ctx, params) {
    const today = ctx.shop.today;
    const id = params.get("id");
    const rows = (await stockLines(ctx)).flatMap((s) =>
      s.lots.map((lot) => ({
        id: String(lot.id), code: `LOT-${s.product.sku.slice(-3)}-${lot.id}`, productId: String(s.product.id), productName: s.product.name, sku: s.product.sku,
        quantity: nonNeg(lot.remaining), unit: s.product.unitLabel, expiresOn: lot.expiryDate, receivedOn: localDate(lot.occurredAt), imageUrl: imageOf(s.product),
        ...(s.product.brand ? { brand: s.product.brand } : {}), ...(s.product.packaging ? { packaging: s.product.packaging } : {}),
        condition: lot.expiryDate !== null && lot.expiryDate < today ? ("expired" as const) : ("sellable" as const),
      })),
    );
    return page(
      rows
        .filter((b) => (!id || b.id === id) && matches(params.get("q"), b.productName, b.sku, b.code))
        .sort((a, b) => (a.expiresOn ?? "9999").localeCompare(b.expiresOn ?? "9999") || a.productName.localeCompare(b.productName) || a.id.localeCompare(b.id)),
      params,
    );
  },

  movements: forOwner(async (ctx, params) => {
    const range = dateRange(params, 3650, ctx.shop.today);
    const kind = params.get("kind") ?? params.get("status");
    return page(
      (await movements(ctx))
        .map((m) => ({ m, row: movementRow(m) }))
        .filter(({ m, row }) => row.date >= range.from && row.date <= range.to && (!kind || row.type === kind) && matches(params.get("q"), m.product, m.sku, m.note))
        .map(({ row }) => row),
      params,
    );
  }),

  sales: forOwner(async (ctx, params) => {
    const rows = await salesRows(ctx, dateRange(params, 30, ctx.shop.today));
    return page(rows.filter((r) => matches(params.get("q"), r.receipt)).map((r) => ({ id: r.id, date: r.date, discount: 0, total: nonNeg(r.total), channel: `POS · ${r.receipt}`, itemCount: r.itemCount })), params);
  }),

  sale: forOwner(async (ctx, params) => {
    const id = parseId(params.get("id"), "receipt");
    const lines = await session(ctx, "owner").query<{ id: number; receipt: string; date: string; name: string; sku: string; unit: string; quantity: number; price: number; image: string | null; brand: string; packaging: string | null }>(
      `select l.id, r.pos_receipt_id as receipt, (r.sold_at at time zone '${DEMO_SHOP.timeZone}')::date as date, p.name, coalesce(p.sku, 'SKU-' || p.id) as sku,
              coalesce(p.unit_label, 'pcs') as unit, l.quantity, l.unit_price as price, p.image_url as image, p.brand, p.packaging
       from sales_lines l join sales_receipts r on r.id = l.receipt_id join products p on p.id = l.product_id where r.id = $1 order by l.id`,
      [id],
    );
    if (!lines.length) throw new ApiError(404, "NOT_FOUND", "This receipt does not exist.");
    const total = round2(lines.reduce((n, l) => n + l.quantity * l.price, 0));
    return {
      id: String(id), date: lines[0]!.date, discount: 0, total, channel: `POS · ${lines[0]!.receipt}`, itemCount: lines.length,
      lines: lines.map((l) => ({ id: String(l.id), productName: l.name, sku: l.sku, quantity: l.quantity, unit: l.unit, unitPrice: l.price, total: round2(l.quantity * l.price),
        imageUrl: l.image ?? undefined, ...(l.packaging ? { packaging: l.packaging } : {}), ...(l.brand ? { brand: l.brand } : {}) })),
    };
  }),

  salesOverview: forOwner(async (ctx, params) => {
    const days = [1, 7, 30].includes(Number(params.get("days"))) ? Number(params.get("days")) : 7;
    const trend = await dailyTrend(ctx, { from: addDays(ctx.shop.today, -days + 1), to: ctx.shop.today });
    const revenue = round2(trend.reduce((n, t) => n + t.revenue, 0));
    const transactions = trend.reduce((n, t) => n + t.transactions, 0);
    return { revenue, transactions, ...(transactions ? { averageReceipt: round2(revenue / transactions) } : {}), discounts: 0, trend };
  }),

  salesBreakdown: forOwner(async (ctx, params) => {
    const range = dateRange(params, 30, ctx.shop.today);
    const byCategory = params.get("kind") === "categories";
    const rows = await session(ctx, "owner").query<{ id: number; label: string; sku: string; brand: string; packaging: string | null; image: string | null; unit: string; quantity: number; revenue: number }>(
      byCategory
        ? `select 0 as id, coalesce(p.category, 'General') as label, null as sku, '' as brand, null as packaging, null as image, null as unit,
                  sum(l.quantity) as quantity, sum(l.quantity * l.unit_price) as revenue
           from sales_lines l join sales_receipts r on r.id = l.receipt_id join products p on p.id = l.product_id
           where (r.sold_at at time zone '${DEMO_SHOP.timeZone}')::date between $1 and $2 group by 2 order by revenue desc, label`
        : `select p.id, p.name as label, coalesce(p.sku, 'SKU-' || p.id) as sku, p.brand, p.packaging, p.image_url as image, coalesce(p.unit_label, 'pcs') as unit,
                  sum(l.quantity) as quantity, sum(l.quantity * l.unit_price) as revenue
           from sales_lines l join sales_receipts r on r.id = l.receipt_id join products p on p.id = l.product_id
           where (r.sold_at at time zone '${DEMO_SHOP.timeZone}')::date between $1 and $2 group by p.id order by revenue desc, p.id`,
      [range.from, range.to],
    );
    return page(rows.filter((r) => matches(params.get("q"), r.label, r.sku)).map((r) => ({
      id: byCategory ? r.label : String(r.id), label: r.label, quantity: r.quantity, revenue: nonNeg(r.revenue),
      ...(byCategory ? {} : { sku: r.sku, unit: r.unit, imageUrl: r.image ?? undefined, ...(r.brand ? { brand: r.brand } : {}), ...(r.packaging ? { packaging: r.packaging } : {}) }),
    })), params);
  }),

  integrations: forOwner(async (ctx) => {
    const last = ctx.shop.runs[0]?.finishedAt ?? `${ctx.shop.today}T12:30:00+08:00`;
    return {
      connections: [{ id: "pos-csv", kind: "pos" as const, name: "POS CSV export", status: "connected" as const, access: "read" as const, lastSuccessfulSync: new Date(last).toISOString() }],
      stockSource: "stockvia" as const,
    };
  }),

  syncRuns: forOwner(async (ctx, params) =>
    page(ctx.shop.runs.map((r) => ({
      id: r.id, kind: "csv" as const, state: "complete" as const, startedAt: r.startedAt, finishedAt: r.finishedAt, imported: r.imported, duplicates: r.duplicates, unmapped: r.unmapped,
      detail: `${r.imported} receipts imported, ${r.duplicates} already imported, ${r.unmapped} unknown products.`,
      diagnostics: { skipped: r.skipped, changed: r.changed, ...(r.coverage ? { coverage: r.coverage } : {}), issues: r.issues.slice(0, 100) },
    })), params)),

  async suppliers(ctx, params) {
    ownerOnly(ctx);
    const status = params.get("status");
    return page((await suppliers(ctx)).filter((s) => matches(params.get("q"), s.name, s.contact, s.email) && (!status || (status === "Active") === s.active)).map(supplierRow), params);
  },

  async supplier(ctx, params) {
    ownerOnly(ctx);
    const id = parseId(params.get("id"), "Supplier");
    const s = (await suppliers(ctx)).find((x) => x.id === id);
    if (!s) throw new ApiError(404, "NOT_FOUND", "This Supplier does not exist.");
    return supplierRow(s);
  },

  supplierOptions: forOwner(async (ctx, params) => page((await suppliers(ctx)).filter((s) => s.active && matches(params.get("q"), s.name)).map((s) => ({ id: String(s.id), label: s.name })), params)),

  quotes: forOwner(async (ctx, params) => {
    const [list, catalog] = await Promise.all([quotes(ctx), products(ctx)]);
    const id = params.get("id");
    const productId = params.get("productId");
    return page(
      list
        .filter((q) => (params.get("kind") !== "supplier-history" || String(q.supplierId) === id) && (!productId || String(q.productId) === productId))
        .filter((q) => matches(params.get("q"), q.product, q.supplier, catalog.find((p) => p.id === q.productId)?.sku))
        .map((q) => quoteRow(q, imageOf(catalog.find((p) => p.id === q.productId) ?? { imageUrl: null }))),
      params,
    );
  }),

  comparison: forOwner(async (ctx, params) => {
    const product = await findProduct(ctx, params.get("productId"));
    const need = Number(params.get("quantity"));
    if (!(need > 0 && need <= 1e6)) throw new ApiError(422, "INVALID_QUANTITY", "Enter a quantity above 0.", { quantity: "Enter a quantity above 0." });
    const today = ctx.shop.today;
    const [list, supplierList] = await Promise.all([quotes(ctx), suppliers(ctx)]);
    const own = list.filter((q) => q.productId === product.id);
    // Needed by the earliest a Supplier could deliver plus two days of slack: a slower quote is shown, not recommended.
    const neededBy = addDays(today, Math.min(...own.map((q) => q.leadDays), 1) + 2);
    const result = compareQuotes({
      need: { item: product.name, unit: product.unitLabel, quantity: need, neededBy, today },
      // The comparison's total is quantity × price + fee: a discount is a smaller fee, a pack the minimum it must buy.
      quotes: own.map((q) => ({ supplier: `${q.supplier}#${q.id}`, unitPrice: q.unitCost, deliveryFee: q.deliveryFee - q.discount, minimumQuantity: quoteQuantity(q, need), arrivesOn: addDays(today, q.leadDays), validUntil: q.validUntil ?? addDays(today, 30) })),
    });
    const quoteOf = (supplier: string) => own.find((q) => `${q.supplier}#${q.id}` === supplier)!;
    return {
      productId: String(product.id), requestedQuantity: need,
      recommendedQuoteId: result.recommended ? String(quoteOf(result.recommended.supplier).id) : null,
      rationale: result.reason.replace(/#\d+/g, ""),
      items: result.options.map((o) => {
        const q = quoteOf(o.supplier);
        return {
          quoteId: String(q.id), quoteVersion: q.version, supplierName: q.supplier, supplierId: String(q.supplierId), quantity: o.quantity, unitCost: q.unitCost,
          deliveryFee: q.deliveryFee, discount: q.discount, total: nonNeg(o.total), arrivesOn: o.arrivesOn, onTime: o.arrivesOn <= neededBy,
          minimum: q.minimum, packSize: q.packSize, isContract: supplierList.find((s) => s.id === q.supplierId)?.isContract ?? false,
          quoteState: o.validUntil < today ? ("expired" as const) : ("confirmed" as const), quoteExpiresOn: o.validUntil,
          ...(o.excluded ? { risk: `Not recommended: ${o.excluded}.` } : {}),
        };
      }),
    };
  }),

  orders: forOwner(async (ctx, params) => {
    const status = params.get("status");
    const kind = params.get("kind");
    return page(
      (await orders(ctx))
        .filter((o) => (!status || orderStatus(o) === status) && matches(params.get("q"), orderCode(o.id), o.supplier))
        .filter((o) => kind === "approval" ? o.status === "draft" : kind === "execution" ? o.status !== "draft" : true)
        .map(orderRow),
      params,
    );
  }),

  order: forOwner(async (ctx, params) => {
    const id = parseId(params.get("id"), "purchase order");
    const [list, catalog] = await Promise.all([orders(ctx), products(ctx)]);
    const o = list.find((x) => x.id === id);
    if (!o) throw new ApiError(404, "NOT_FOUND", "This purchase order does not exist.");
    return {
      ...orderRow(o),
      lines: o.lines.map((l) => {
        const p = catalog.find((x) => x.id === l.productId);
        return { id: String(l.id), productId: String(l.productId ?? 0), productName: l.product, sku: p?.sku ?? "—", unit: p?.unitLabel ?? l.unit, ordered: l.ordered, received: l.received, ...(l.unitCost !== null ? { unitCost: l.unitCost } : {}) };
      }),
      deliveryFee: o.deliveryFee, discount: o.discount, note: o.note, allowedActions: allowedActions(o),
      paymentStatus: o.paymentStatus === "monthly_terms" ? "Monthly terms" : o.paymentStatus === "paid" ? "Paid" : "Unpaid",
      paymentDueOn: o.paymentDueOn, statusSource: "Recorded by the Owner",
    };
  }),

  forecast: forOwner(async (ctx, params) => page(await forecastRows(ctx, params), params)),

  purchasePlans: forOwner(async (ctx, params) => {
    const id = params.get("id");
    return page((await purchasePlans(ctx)).filter((p) => !id || p.id === id), params);
  }),

  purchasePlanPreview: forOwner(async (ctx, params) => {
    const id = params.get("id") ?? "";
    const base = await planFor(ctx, id, params.get("version") ?? "");
    let changes: unknown;
    try {
      changes = JSON.parse(params.get("amounts") ?? "[]");
    } catch {
      changes = null;
    }
    if (!Array.isArray(changes) || changes.length > 30) throw new ApiError(422, "INVALID_AMOUNTS", "Enter valid quantities.");
    const amounts: Amounts = Object.fromEntries(base.lines.map((l) => [l.productId, l.quantity]));
    for (const change of changes) {
      if (!Array.isArray(change) || typeof change[0] !== "string" || !(typeof change[1] === "number" && change[1] > 0 && change[1] <= 1e6) || !(change[0] in amounts)) {
        throw new ApiError(422, "INVALID_AMOUNTS", "Enter valid quantities.");
      }
      amounts[change[0]] = change[1];
    }
    const preview = (await purchasePlans(ctx, amounts)).find((p) => p.id === id);
    // A changed quantity can move a line to another Supplier's quote: then this is no longer the same plan.
    if (!preview || preview.lines.length !== base.lines.length) {
      return { ...base, status: "blocked" as const, guidance: "With these quantities another Supplier's quote wins for some lines: approve the plan as recommended, or write the order by hand." };
    }
    return preview;
  }),

  basket: forOwner(async (ctx, params) => {
    const [report, catalog] = await Promise.all([insightsReport(ctx), products(ctx)]);
    const byName = (name: string) => catalog.find((p) => p.name === name);
    const rows = report.bundles.flatMap((b) =>
      ([[b.a, b.b, b.confidenceAB], [b.b, b.a, b.confidenceBA]] as const).map(([from, to, confidence]) => {
        const a = byName(from);
        const c = byName(to);
        return {
          id: `${a?.id ?? from}>${c?.id ?? to}`, antecedent: [from], consequent: to, support: b.support, confidence: Math.min(1, confidence), lift: round2(b.lift), transactions: b.count,
          action: `Shelve ${to} next to ${from}, or offer them as a bundle.`, antecedentImageUrls: [a?.imageUrl ?? null], consequentImageUrl: c?.imageUrl ?? undefined, source: "analytics" as const,
          ...(a && c ? { antecedentProductIds: [String(a.id)], consequentProductId: String(c.id) } : {}),
        };
      }),
    ).sort((x, y) => y.lift - x.lift || y.confidence - x.confidence || x.id.localeCompare(y.id));
    return page(rows, params);
  }),

  risks: forOwner(async (ctx, params) => {
    const severity = params.get("status");
    return page((await riskRows(ctx)).filter((r) => (!severity || r.severity === severity) && matches(params.get("q"), r.productName, r.sku)), params);
  }),

  riskSummary: forOwner(async (ctx) => {
    const [rows, stock] = await Promise.all([riskRows(ctx), stockLines(ctx)]);
    const count = (code: string, risk?: string) => rows.filter((r) => r.riskCode === code && (!risk || r.risk === risk)).length;
    return {
      outOfStock: count("supply", "Out of stock"), stockout: count("supply", "Stockout forecast"), expiring: count("expiry"), expired: count("expired"),
      overstock: count("overstock"), slow: stock.filter((s) => s.product.active && s.dailyRate > 0 && s.dailyRate < 1).length,
      lossExposure: round2(rows.filter((r) => r.riskCode === "expired" || r.riskCode === "expiry").reduce((n, r) => n + (r.exposure ?? 0), 0)),
    };
  }),

  replenishment: forOwner(async (ctx, params) => {
    const only = params.get("productId");
    return page((await replenishmentRows(ctx)).filter((r) => !only || r.productId === only), params);
  }),

  tradingSignals: forOwner(async (ctx, params) => {
    const today = ctx.shop.today;
    const [report, catalog] = await Promise.all([insightsReport(ctx), products(ctx)]);
    const lost = await remember(ctx.shop, "lost", () => ctx.shop.store.insights(OWNER).lostSalesBetween({ from: addDays(today, -7), to: addDays(today, -1) }));
    // A decline on days the item ran out may be supply, not demand: the frontend shows that caveat.
    const ranOut = await remember(ctx.shop, "ran-out", async () => {
      const history = await ctx.shop.store.sales(OWNER).history({ from: addDays(today, -28), to: addDays(today, -1) });
      return new Set(history.filter((d) => d.produced !== null && d.produced - d.sales.reduce((n, x) => n + x.quantity, 0) <= 0).map((d) => d.product));
    });
    const byName = (name: string) => catalog.find((p) => p.name === name);
    const signal = <T extends { id: string; observedOn: string }>(name: string, rest: T) => {
      const p = byName(name);
      return { productId: String(p?.id ?? 0), productName: name, ...(p ? { sku: p.sku, imageUrl: imageOf(p) } : {}), source: "analytics" as const, ...rest };
    };
    const rows = [
      ...lost.map((l) => signal(l.product, {
        id: `sellout-${l.product}-${l.date}`, kind: "sell-out", observedOn: l.date,
        evidence: `Ran out at ${l.soldOutAt} after selling ${l.sold}; a normal ${new Date(`${l.date}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", timeZone: "UTC" })} sells about ${l.demand}.`,
        action: `About ${l.units} more could have sold (RM ${l.value.toFixed(2)}). Raise the order or the safety stock.`,
        details: { kind: "sell-out", soldOutAt: new Date(`${l.date}T${l.soldOutAt}:00+08:00`).toISOString(), historicalDemand: l.demand, unmetDemand: l.units, estimatedLostRevenue: l.value, unit: byName(l.product)?.unitLabel },
      })),
      ...report.substitutions.map((s) => signal(s.from, {
        id: `sub-${s.from}-${s.to}`, kind: "substitution", observedOn: addDays(today, -1),
        evidence: `On ${s.days} of ${s.sellOutDays} days ${s.from} ran out, ${s.to} sold ${round2(s.averageRatio)}× its usual rate afterwards.`,
        action: `Customers switch to ${s.to}: keep both in stock, or stock ${s.to} up when ${s.from} runs low.`,
        details: { kind: "substitution", substituteName: s.to, ...(byName(s.to) ? { substituteSku: byName(s.to)!.sku } : {}), matchedDays: Math.max(1, s.days), salesRateRatio: round2(s.averageRatio) },
      })),
      ...report.declines.map((d) => signal(d.product, {
        id: `decline-${d.product}`, kind: "decline", observedOn: addDays(today, -1),
        evidence: `Sold ${d.recent} in the last 4 weeks against ${d.previous} in the 4 weeks before (−${Math.round(d.drop * 100)}%), on days it did not run out.`,
        action: "Order less, and check price, shelf place or a newer substitute.",
        details: { kind: "decline", recentUnits: d.recent, previousUnits: d.previous, windowDays: 28, supplyLimited: ranOut.has(d.product), unit: byName(d.product)?.unitLabel },
      })),
    ].sort((a, b) => b.observedOn.localeCompare(a.observedOn) || a.id.localeCompare(b.id));
    return page(rows, params);
  }),

  reports: forOwner(report),

  async roles() {
    return [{ id: "owner", label: "Owner" }, { id: "staff", label: "Staff" }];
  },
};

export async function read(ctx: Ctx, resource: string, params: URLSearchParams): Promise<unknown> {
  const reader = Object.hasOwn(reads, resource) ? reads[resource] : undefined;
  if (!reader) throw new ApiError(404, "NOT_FOUND", "This resource is unavailable on the connected service.");
  return reader(ctx, params);
}

// --- commands --------------------------------------------------------------------------------

type Body = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const num = (v: unknown) => (typeof v === "number" ? v : Number.NaN);

function revisionOf(body: Body, label: string) {
  if (body.id === undefined || body.id === null || body.id === "") return undefined;
  return { id: parseId(str(body.id), label), version: str(body.version) };
}

const nowAt = (ctx: Ctx) => {
  // The demo day is fixed: an action happens on the business date at the server's current time of day.
  const clock = new Intl.DateTimeFormat("en-GB", { timeZone: DEMO_SHOP.timeZone, hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23" }).format(new Date());
  return `${ctx.shop.today}T${clock}+08:00`;
};

type Handler = (ctx: Ctx, body: Body) => Promise<unknown>;

const commands: Record<string, Handler> = {
  async signOut() {
    return { ok: true };
  },

  async saveProduct(ctx, body) {
    const input = body as unknown as Commands["saveProduct"];
    const id = await ctx.shop.store.shop(actorOf(ctx.role)).saveProduct(
      { name: str(input.name), sku: str(input.sku), barcode: str(input.barcode), brand: str(input.brand), category: str(input.category), unitLabel: str(input.unit),
        sellingPrice: num(input.sellingPrice), minimum: num(input.minimum), active: input.active !== false, imageUrl: input.imageUrl ?? null, packaging: input.packaging ?? null,
        ...(input.costPrice !== undefined ? { costPrice: num(input.costPrice) } : {}) },
      ctx.shop.today,
      revisionOf(body, "product"),
    );
    return { ok: true, id: String(id), message: "Product saved." };
  },

  async archiveProduct(ctx, body) {
    const revision = revisionOf(body, "product");
    if (!revision) throw new ApiError(422, "INVALID", "Pick the product to archive.");
    await ctx.shop.store.shop(actorOf(ctx.role)).archiveProduct(revision);
    return { ok: true, id: String(revision.id) };
  },

  async adjustStock(ctx, body) {
    const input = body as unknown as Commands["adjustStock"];
    const product = await findProduct(ctx, str(input.productId));
    const quantity = num(input.quantity);
    // An adjustment is a signed change to the count; every other movement is a quantity above 0.
    const valid = input.type === "adjustment" ? quantity !== 0 && Math.abs(quantity) <= 100000 : quantity > 0 && quantity <= 100000;
    if (!valid) throw new ApiError(422, "INVALID_QUANTITY", "Enter a quantity above 0.", { quantity: input.type === "adjustment" ? "Enter the change: above or below 0." : "Enter a quantity above 0." });
    const note = str(input.note).trim().slice(0, 240);
    const at = nowAt(ctx);
    const stock = ctx.shop.store.stock(actorOf(ctx.role));
    const lot = input.batchId ? (await stockLines(ctx)).flatMap((s) => s.lots).find((l) => String(l.id) === str(input.batchId)) : undefined;
    if (input.batchId && !lot) throw new ApiError(404, "NOT_FOUND", "That batch is no longer in stock.");
    if (input.type === "damaged" || input.type === "expired") {
      // Waste goes through record_waste (on-hand checked in the database; Staff may record it).
      await stock.waste({ ingredientId: product.stockItemId, quantity, at, reason: `${input.type === "expired" ? "Expired" : "Damaged"}${note ? `: ${note}` : ""}`, expiryDate: lot?.expiryDate ?? null });
    } else {
      ownerOnly(ctx);
      if (input.type === "stock-in") {
        const expiry = str(input.expiresOn);
        if (expiry && !ISO.test(expiry)) throw new ApiError(422, "INVALID_DATE", "The expiry date must look like 2026-12-31.", { expiresOn: "Use a date like 2026-12-31." });
        await stock.record({ ingredientId: product.stockItemId, quantity, kind: "received", occurredAt: at, expiryDate: expiry || null, note: note || "Stock added by hand" });
      } else {
        if (!note) throw new ApiError(422, "REASON_REQUIRED", "Say why the count changed.", { note: "A correction needs a reason." });
        const change = input.type === "stock-out" ? -quantity : quantity;
        const onHand = (await stockLines(ctx)).find((x) => x.product.id === product.id)?.onHand ?? 0;
        if (onHand + change < 0) throw new ApiError(422, "BELOW_ZERO", `Only ${onHand} ${product.unitLabel} on hand: a correction cannot take stock below zero.`, { quantity: `At most ${onHand}.` });
        await stock.record({ ingredientId: product.stockItemId, quantity: change, kind: "adjustment", occurredAt: at, expiryDate: lot?.expiryDate ?? null, note });
      }
    }
    return { ok: true, message: "Stock updated." };
  },

  async importSales(ctx, body) {
    ownerOnly(ctx);
    const csv = str(body.csv);
    if (!csv.trim()) throw new ApiError(422, "EMPTY", "Paste or choose a CSV export first.", { csv: "The file is empty." });
    if (csv.length > 2_000_000) throw new ApiError(422, "TOO_LARGE", "Choose a file under 2 MB or split it by date.");
    const startedAt = new Date().toISOString();
    const result = await ctx.shop.store.sales(OWNER).importPosCsv(csv);
    const dates = [...csv.matchAll(/\b(\d{4}-\d{2}-\d{2})/g)].map((m) => m[1]!).sort();
    ctx.shop.runs.unshift({
      id: `import-${ctx.shop.runs.length + 1}`, startedAt, finishedAt: new Date().toISOString(), imported: result.receipts, duplicates: result.duplicates,
      unmapped: result.unknownProducts.length, skipped: result.skipped.length, changed: result.changedReceipts.length,
      issues: [
        ...result.skipped.map((s) => ({ row: s.line, reason: s.reason })),
        ...result.unknownProducts.map((p) => ({ item: p, reason: "Not in the catalog: add the product or its POS name as an alias." })),
        ...result.changedReceipts.map((r) => ({ item: r, reason: "This receipt was imported before with different lines; the first version was kept." })),
        ...result.oversold.map((p) => ({ item: p, reason: "Sold more than was on hand: stock is below zero, check a shelf count." })),
      ],
      ...(dates.length ? { coverage: { from: dates[0]!, to: dates.at(-1)! } } : {}),
    });
    return { ok: true, id: ctx.shop.runs[0]!.id, message: `${result.receipts} receipts imported, ${result.duplicates} already there.` };
  },

  async saveSupplier(ctx, body) {
    const input = body as unknown as Commands["saveSupplier"];
    const id = await ctx.shop.store.shop(actorOf(ctx.role)).saveSupplier(
      { name: str(input.name), contact: str(input.contact), email: str(input.email), phone: str(input.phone), active: input.active !== false },
      revisionOf(body, "Supplier"),
    );
    return { ok: true, id: String(id) };
  },

  async saveQuote(ctx, body) {
    const input = body as unknown as Commands["saveQuote"];
    const id = await ctx.shop.store.shop(actorOf(ctx.role)).saveQuote(
      { supplierId: parseId(str(input.supplierId), "Supplier"), productId: parseId(str(input.productId), "product"), unitCost: num(input.unitCost), minimum: num(input.minimum),
        packSize: num(input.packSize), deliveryFee: num(input.deliveryFee), discount: num(input.discount), leadDays: num(input.leadDays) },
      ctx.shop.today, revisionOf(body, "quotation"),
    );
    return { ok: true, id: String(id) };
  },

  async saveOrder(ctx, body) {
    const input = body as unknown as Commands["saveOrder"];
    const id = await ctx.shop.store.shop(actorOf(ctx.role)).saveOrder(
      { supplierId: parseId(str(input.supplierId), "Supplier"), expectedOn: str(input.expectedOn), deliveryFee: num(input.deliveryFee), discount: num(input.discount), note: str(input.note),
        lines: Array.isArray(input.lines) ? input.lines.map((l) => ({ productId: parseId(String(l.productId), "product"), quantity: num(l.quantity), unitCost: num(l.unitCost) })) : [] },
      ctx.shop.today, revisionOf(body, "purchase order"),
    );
    return { ok: true, id: orderCode(id) };
  },

  async draftOrderFromQuote(ctx, body) {
    ownerOnly(ctx);
    const quote = (await quotes(ctx)).find((q) => String(q.id) === str(body.quoteId));
    if (!quote) throw new ApiError(404, "NOT_FOUND", "This quotation no longer exists.");
    if (quote.version !== str(body.quoteVersion)) throw new ApiError(409, "STALE_QUOTE", "This quotation was changed. Compare the quotes again.");
    if (quote.validUntil !== null && quote.validUntil < ctx.shop.today) throw new ApiError(409, "EXPIRED_QUOTE", "This quotation has expired. Ask the Supplier for a new price.");
    const need = num(body.requestedQuantity);
    if (!(need > 0)) throw new ApiError(422, "INVALID_QUANTITY", "Enter a quantity above 0.");
    const id = await ctx.shop.store.shop(OWNER).saveOrder({
      supplierId: quote.supplierId, expectedOn: addDays(ctx.shop.today, quote.leadDays), deliveryFee: quote.deliveryFee, discount: quote.discount,
      note: `From ${quote.supplier}'s quotation of ${quote.quotedOn}.`, lines: [{ productId: quote.productId, quantity: quoteQuantity(quote, need), unitCost: quote.unitCost }],
    }, ctx.shop.today);
    return { ok: true, id: orderCode(id), message: "Draft purchase order created." };
  },

  async approvePurchasePlan(ctx, body) {
    ownerOnly(ctx);
    const plan = await planFor(ctx, str(body.id), str(body.version));
    if (plan.lines.some((l) => l.quoteState !== "confirmed")) throw new ApiError(409, "EXPIRED_QUOTE", "A quotation in this plan has expired. Ask the Supplier for a new price first.");
    const supplierId = Number(plan.id.slice(3));
    const shop = ctx.shop.store.shop(OWNER);
    const id = await shop.saveOrder({
      supplierId, expectedOn: plan.expectedOn, deliveryFee: plan.delivery, discount: plan.discount,
      note: `Approved from purchase plan ${plan.id}. Send it to the Supplier from WhatsApp, then mark it as ordered.`,
      lines: plan.lines.map((l) => ({ productId: Number(l.productId), quantity: l.quantity, unitCost: l.unitCost })),
    }, ctx.shop.today);
    const order = (await shop.orders()).find((o) => o.id === id)!;
    // Approval is the Owner's OK (Orders.confirm): the order is ready to send, nothing is sent (ADR-0003).
    await shop.transition({ id, version: order.version }, "confirm", nowAt(ctx));
    return { ok: true, id: orderCode(id), message: "Approval recorded: the purchase order is confirmed and ready to send." };
  },

  async transitionOrder(ctx, body) {
    ownerOnly(ctx);
    const revision = revisionOf(body, "purchase order");
    if (!revision) throw new ApiError(422, "INVALID", "Pick the purchase order.");
    const action = str(body.action);
    const mapped = action === "submit" ? "confirm" : action;
    if (!["confirm", "order", "cancel", "return-to-draft"].includes(mapped)) throw new ApiError(422, "INVALID_ACTION", "This status change is not available.");
    await ctx.shop.store.shop(OWNER).transition(revision, mapped as "confirm", nowAt(ctx));
    return { ok: true, id: orderCode(revision.id) };
  },

  async receiveOrder(ctx, body) {
    ownerOnly(ctx);
    const revision = revisionOf(body, "purchase order");
    if (!revision) throw new ApiError(422, "INVALID", "Pick the purchase order.");
    const lines = Array.isArray(body.lines) ? (body.lines as Commands["receiveOrder"]["lines"]) : [];
    await ctx.shop.store.shop(OWNER).receive(revision, lines.map((l) => ({ lineId: parseId(String(l.lineId), "order line"), quantity: num(l.quantity), ...(l.expiresOn ? { expiresOn: l.expiresOn } : {}) })), nowAt(ctx));
    return { ok: true, id: orderCode(revision.id), message: "Receipt recorded." };
  },

  async draftMessage(ctx, body) {
    ownerOnly(ctx);
    const kind = str(body.kind);
    const product = await findProduct(ctx, str(body.productId));
    const quantity = num(body.quantity);
    const [list, supplierList] = await Promise.all([quotes(ctx), suppliers(ctx)]);
    if (kind === "negotiation") {
      const quote = list.find((q) => String(q.id) === str(body.quoteId));
      if (!quote) throw new ApiError(404, "NOT_FOUND", "Pick the quotation to negotiate.");
      const supplier = supplierList.find((s) => s.id === quote.supplierId)!;
      const message = negotiationMessage({
        bakery: DEMO_SHOP.name, supplier: { name: supplier.name, whatsapp: supplier.whatsapp, isContract: supplier.isContract }, ingredient: product.name, unit: product.unitLabel,
        currentPrice: quote.unitCost, quotes: list.filter((q) => q.productId === product.id).map((q) => ({ supplier: q.supplier, unitPrice: q.unitCost, quotedOn: q.quotedOn })), today: ctx.shop.today,
      });
      if (!message) {
        throw new ApiError(422, "NO_NEGOTIATION", supplier.isContract
          ? `${supplier.name} is a contract Supplier: prices are fixed by the contract, so there is nothing to negotiate.`
          : `No other recent quotation is cheaper than ${supplier.name}'s RM ${quote.unitCost.toFixed(2)}: there is nothing to cite.`);
      }
      return { text: message.text, sourceQuoteIds: [String(quote.id)] };
    }
    if (kind === "rfq") {
      if (!(quantity > 0)) throw new ApiError(422, "INVALID_QUANTITY", "Enter a quantity above 0.");
      return {
        text: `Hello, this is ${DEMO_SHOP.name}. Could you quote ${quantity} ${product.unitLabel} of ${product.name}${product.packaging ? ` (${product.packaging})` : ""}: unit price, minimum order, pack size, delivery fee and the earliest delivery date? Thank you.`,
        sourceQuoteIds: list.filter((q) => q.productId === product.id).map((q) => String(q.id)),
      };
    }
    throw new ApiError(501, "NOT_AVAILABLE", "This kind of supplier message is not available yet.");
  },
};

export async function command(ctx: Ctx, name: string, body: Body): Promise<unknown> {
  const handler = Object.hasOwn(commands, name) ? commands[name] : undefined;
  if (!handler || !sessionFor(ctx, "-").actions.includes(name)) throw new ApiError(403, "FORBIDDEN", "Your account does not have access to this operation.");
  try {
    return await handler(ctx, body && typeof body === "object" ? body : {});
  } finally {
    // Whatever happened, nothing read before this command may be shown again.
    ctx.shop.memo.clear();
  }
}

/** A backend refusal as an API error: the module's own words, with the right status. */
export function asApiError(e: unknown): ApiError {
  if (e instanceof ApiError) return e;
  if (e instanceof ShopError) {
    const status = { missing: 404, conflict: 409, invalid: 422, forbidden: 403 }[e.kind];
    return new ApiError(status, e.kind.toUpperCase(), e.message);
  }
  const message = e instanceof Error ? e.message : "";
  if (/permission denied/i.test(message)) return new ApiError(403, "FORBIDDEN", "Your account does not have access to this operation.");
  // The modules refuse with plain sentences meant for the person ("Cannot record … as Waste: only 3 on hand").
  if (message && message.length < 300 && !/syntax|relation|column|violates|duplicate key|null value/i.test(message)) return new ApiError(422, "REFUSED", message);
  return new ApiError(500, "INTERNAL", "The retail service could not complete this request.");
}

/** CSV of a report, formulas neutralised (a cell starting with = + - @ is prefixed with '). */
export async function exportReport(ctx: Ctx, params: URLSearchParams): Promise<string> {
  ownerOnly(ctx);
  const all = new URLSearchParams(params);
  all.set("limit", "100");
  const rows: { id: string; label: string; quantity: number | null; value: number | null; status: string | null }[] = [];
  let cursor: string | null = null;
  do {
    if (cursor) all.set("cursor", cursor);
    const result = (await report(ctx, all)) as { rows: Page<(typeof rows)[number]> };
    rows.push(...result.rows.items);
    cursor = result.rows.nextCursor;
  } while (cursor && rows.length < 10_000);
  const cell = (v: unknown) => {
    const text = v === null || v === undefined ? "" : String(v);
    const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
    return /[",\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  return ["id,label,quantity,value,status", ...rows.map((r) => [r.id, r.label, r.quantity, r.value, r.status].map(cell).join(","))].join("\n") + "\n";
}
