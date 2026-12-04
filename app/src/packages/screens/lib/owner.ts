import { whatsappLink } from "../../agent/index.js";
import { addDays, type Bakery, type LostSale } from "../../day/index.js";
import { BAKERY_TIME_ZONE, OWNER } from "../../db/index.js";
import { shareSoldBy } from "../../forecast/index.js";
import type { DeliveryMemory } from "./receiving.js";
import {
  MAX_MESSAGE_LENGTH,
  POS_COLUMNS,
  RETURN_OUTCOMES,
  SUPPLIER_REPLIES,
  type OwnerBuy,
  type OwnerMessage,
  type OwnerMessages,
  type OwnerPlan,
  type OwnerPosColumn,
  type OwnerPosFormat,
  type OwnerPosImport,
  type OwnerReturnToSend,
  type OwnerScreens,
  type OwnerSellOutRow,
  type OwnerStaffChange,
  type OwnerToday,
  type OwnerTracking,
  type SupplierReply,
} from "./types.js";

/**
 * What the Owner's evening needs that the backend cannot hold yet (backend gaps in ticket 09):
 * the planner's own suggestion once the Owner changed a number, the edited message texts and
 * switches, which messages were skipped, and what a Supplier replied. Thrown away on Reset.
 */
export interface OwnerMemory {
  planSuggested: Map<string, number>;
  planEdited: boolean;
  /** Goes up whenever tomorrow's plan changes, so What to buy is suggested again. */
  planVersion: number;
  retailPlan: { productId: number; product: string; planned: number; reason: string }[];
  buyStockVersion: string | null;
  buyVersion: number | null;
  buySuggested: Map<number, number>;
  buyExtras: Pick<OwnerBuy, "unassigned" | "short">;
  texts: Map<string, string>;
  off: Set<string>;
  skipped: Set<string>;
  sent: Set<string>;
  replies: Map<number, SupplierReply>;
  /**
   * Price requests as drafted. The agent drafts them only while their order is open, so sending the
   * order first would make its price request vanish halfway through the send flow; kept until sent.
   */
  prices: Map<string, Omit<OwnerMessage, "on" | "skipped"> & { orderId: number }>;
  /** The last POS import's answer (handoff 10): Owner Today keeps showing it after the page refreshes. */
  lastPosImport: OwnerPosImport | null;
  posAttempts: { at: string; source: "csv" | "sample"; result?: OwnerPosImport; error?: string }[];
  /** This shop's POS export format, once the Owner picked its columns (handoff 11: set once per shop). */
  posFormat: OwnerPosFormat | null;
}

export const newOwnerMemory = (): OwnerMemory => ({
  planSuggested: new Map(),
  planEdited: false,
  planVersion: 0,
  retailPlan: [],
  buyStockVersion: null,
  buyVersion: null,
  buySuggested: new Map(),
  buyExtras: { unassigned: [], short: [] },
  texts: new Map(),
  off: new Set(),
  skipped: new Set(),
  sent: new Set(),
  replies: new Map(),
  prices: new Map(),
  lastPosImport: null,
  posAttempts: [],
  posFormat: null,
});

export interface OwnerContext {
  today: string;
  /** The Owner's evening on the sample day. */
  now: () => string;
  bakeryName: string;
  demo: boolean;
  retailStockVersion?: () => Promise<string>;
  units: Record<string, string>;
  packSizes: Record<string, number>;
  products: string[];
  /** RM for the ingredients of one product (null when a price is unknown). */
  productCost: Record<string, number | null>;
  /** Latest RM per unit a Supplier charged for an ingredient. */
  supplierPrice: (supplier: string, ingredient: string) => number | null;
  deliveries: Map<string, DeliveryMemory>;
  expectedDeliveries: number;
  samplePosCsv: () => string;
  memory: OwnerMemory;
  /**
   * A confirmed day's products that differ from the plan, with Staff's reason. Backend gap:
   * `bakePlan().get` does not return `change_reason` or `confirmed_by`, so index.ts reads
   * `bake_plans` as the Owner (Owner screens only).
   */
  bakeChanges: (date: string) => Promise<OwnerStaffChange[]>;
  /**
   * A link the Supplier can open to a kept photo (photos package: `link(ref, { days: 7 })`), or null when
   * there is none. Absent in the demo store: its sample photos are drawn in the browser and never kept
   * as files, and the demo has no Storage bucket, so a Return claim goes without a photo link.
   */
  photoLink?: (ref: string) => Promise<string | null>;
}

const OPEN_MINUTE = 8 * 60;
const CLOSE_MINUTE = 20 * 60;
const RECENT_DAYS = 7;
const MAX_PLANNED = 10_000;
const MAX_ORDER_QUANTITY = 100_000;
const MAX_CSV_LENGTH = 5_000_000;

const money = (n: number) => Math.round(n * 100) / 100;
/** "2026-12-01" → "Tue 1 Dec". */
const readableDay = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-GB", { timeZone: "UTC", weekday: "short", day: "numeric", month: "short" }).replace(",", "");
const minuteOf = (clock: string) => Number(clock.slice(0, 2)) * 60 + Number(clock.slice(3, 5));
const daysApart = (a: string, b: string) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86_400_000);

/** "1 Dec 07:30" in bakery time. */
function bakeryClock(at: Date): string {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", { timeZone: BAKERY_TIME_ZONE, day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(at)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.day} ${parts.month} ${parts.hour}:${parts.minute}`;
}

function realDate(value: unknown): string {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error("Pick a day");
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw new Error("Pick a day");
  return value;
}

/** The Owner's column picks, checked field by field (they arrive from a form). */
function posFormat(value: unknown): OwnerPosFormat {
  const { columns, dates } = (value ?? {}) as { columns?: unknown; dates?: unknown };
  if (dates !== "iso" && dates !== "dmy") throw new Error("Pick how the POS writes dates");
  if (typeof columns !== "object" || columns === null) throw new Error("Pick the POS's columns");
  const picked: OwnerPosFormat["columns"] = {};
  for (const [column, header] of Object.entries(columns)) {
    if (!(POS_COLUMNS as readonly string[]).includes(column)) throw new Error(`Unknown POS column: ${column}`);
    if (header === undefined || header === "") continue;
    if (typeof header !== "string" || header.length > 100) throw new Error("A column name is too long");
    picked[column as OwnerPosColumn] = header;
  }
  return { columns: picked, dates };
}

const wholeId = (value: unknown, what: string) => {
  if (typeof value !== "number" || !Number.isSafeInteger(value) || value <= 0) throw new Error(`Unknown ${what}`);
  return value;
};

const sellOutRow = (l: LostSale): OwnerSellOutRow => ({
  product: l.product,
  date: l.date,
  soldOutAt: l.soldOutAt,
  sold: l.sold,
  demand: l.demand,
  missed: l.units,
  missedValue: l.value,
});

/** The WhatsApp number a prepared link goes to. */
const numberOf = (link: string) => /^https:\/\/wa\.me\/(\d+)/.exec(link)?.[1] ?? "";

export function ownerScreens(bakery: Bakery, ctx: OwnerContext): OwnerScreens & { actionableReturns: () => Promise<OwnerReturnToSend[]> } {
  const { today, memory } = ctx;
  const tomorrow = addDays(today, 1);
  const retail = Boolean(ctx.retailStockVersion);
  const sales = () => bakery.sales(OWNER);
  const orders = () => bakery.orders(OWNER);
  const returns = () => bakery.returns(OWNER);

  /** "Back to driver" at receiving: `${deliveryId}|${ingredient}` of each Return Staff handed back. */
  async function handedToDriver(): Promise<Set<string>> {
    const keys = new Set<string>();
    for (const m of ctx.deliveries.values()) {
      const driverLines = Object.entries(m.returnMethods).filter(([, method]) => method === "driver");
      if (!driverLines.length) continue;
      const lines = (await bakery.receiving(OWNER).get(m.deliveryId)).lines;
      for (const [lineId] of driverLines) {
        const line = lines.find((l) => l.id === Number(lineId));
        if (line) keys.add(`${m.deliveryId}|${line.ingredient}`);
      }
    }
    return keys;
  }

  async function returnsToSend() {
    const driver = await handedToDriver();
    return (await returns().suggested({ at: ctx.now() }))
      .filter((r) => !driver.has(`${r.deliveryId}|${r.ingredient}`))
      .map((r) => {
        const price = ctx.supplierPrice(r.supplier, r.ingredient);
        return {
          id: r.id,
          supplier: r.supplier,
          ingredient: r.ingredient,
          quantity: r.quantity,
          unit: r.unit,
          reason: r.reason,
          photoRef: r.photoRef,
          value: price === null ? null : money(r.quantity * price),
          windowEnds: bakeryClock(r.requestBy),
        };
      });
  }

  /** Tomorrow's Bake Plan, planned by the system the first time anyone asks. */
  async function ensurePlan() {
    if (retail) {
      if (!memory.retailPlan.length) await replan();
      return memory.retailPlan;
    }
    let items = await bakery.bakePlan(OWNER).get(tomorrow);
    if (!items.length) {
      await replan();
      items = await bakery.bakePlan(OWNER).get(tomorrow);
    }
    for (const i of items) if (!memory.planSuggested.has(i.product)) memory.planSuggested.set(i.product, i.planned);
    return items;
  }

  async function replan() {
    const planner = bakery.planning(OWNER);
    const planned = retail ? await planner.forecastDay(tomorrow) : await planner.planBakeDay(tomorrow);
    if (retail) memory.retailPlan = planned.map(({ productId, product, planned, forecast }) => ({
      productId, product, planned, reason: forecast.reasons.join(" "),
    }));
    memory.planSuggested = new Map(planned.map((p) => [p.product, p.planned]));
    memory.planEdited = false;
    memory.planVersion++;
  }

  async function importPos(csv: string, format: OwnerPosFormat | null) {
    let result;
    try {
      result = await sales().importPosCsv(csv, format ?? undefined);
    } catch (e) {
      // A saved format that does not fit this file (the sample export, another till): try the app's own columns.
      if (!(format && format === memory.posFormat && e instanceof Error && /missing the columns/.test(e.message))) throw e;
      result = await sales().importPosCsv(csv);
    }
    // Today's sales change tomorrow's forecast; the Owner's own edits are kept.
    if (!memory.planEdited && (retail ? result.lines : result.receipts) > 0) await replan();
    memory.lastPosImport = result;
    return result;
  }

  /** Rejected at receiving today (every Return made from today's Deliveries, handed back or claimed). */
  async function rejectedToday(): Promise<OwnerBuy["rejectedToday"]> {
    const day = new Intl.DateTimeFormat("en-CA", { timeZone: BAKERY_TIME_ZONE });
    return (await returns().list())
      .filter((r) => day.format(r.receivedAt) === today)
      .map(({ supplier, ingredient, quantity, unit }) => ({ supplier, ingredient, quantity, unit }));
  }

  /** Tonight's send: counted once anything was sent or skipped; before that, nothing is drafted here. */
  async function evening(): Promise<OwnerToday["evening"]> {
    const sent = memory.sent.size;
    const skipped = [...memory.skipped].filter((id) => !memory.sent.has(id)).length;
    if (sent + skipped === 0) return { sent, skipped, done: false };
    const waiting = (await messages()).messages.filter((m) => !m.skipped).length;
    return { sent, skipped, done: waiting === 0 };
  }

  /** The last week's days with no POS receipts (handoff 12): the Bake Plan leaves them out, the Owner can upload them. */
  async function missingSalesDays(): Promise<string[]> {
    const from = addDays(today, -RECENT_DAYS);
    const have = new Set(await sales().datesWithSales({ from, to: addDays(today, -1) }));
    const days = [];
    for (let back = RECENT_DAYS; back >= 1; back--) if (!have.has(addDays(today, -back))) days.push(addDays(today, -back));
    return days;
  }

  async function lostOn(date: string) {
    return (await bakery.insights(OWNER).lostSales({ date })).map(sellOutRow);
  }

  async function tomorrowPlan(): Promise<OwnerPlan> {
    const items = await ensurePlan();
    const lastWeek = await sales().history({ from: addDays(tomorrow, -7), to: addDays(tomorrow, -7) });
    return {
      date: tomorrow,
      items: items.map((i) => ({
        product: i.product,
        planned: i.planned,
        suggested: memory.planSuggested.get(i.product) ?? i.planned,
        lastWeek: retail
          ? (lastWeek.find((d) => d.product === i.product)?.sales.reduce((sum, sale) => sum + sale.quantity, 0) ?? null)
          : lastWeek.find((d) => d.product === i.product)?.produced ?? null,
        reason: i.reason ?? "",
        costPerUnit: ctx.productCost[i.product] ?? null,
      })),
    };
  }

  async function whatToBuy(): Promise<OwnerBuy> {
    const items = await ensurePlan();
    const stockVersion = (await ctx.retailStockVersion?.()) ?? null;
    if (memory.buyVersion !== memory.planVersion || memory.buyStockVersion !== stockVersion) {
      const edits = new Map<string, number>();
      if (retail && memory.buyVersion === memory.planVersion) {
        for (const order of await orders().list({ status: "draft" })) {
          for (const line of order.lines) {
            if (memory.buySuggested.get(line.id) !== line.quantity) edits.set(`${order.supplier}|${line.ingredient}`, line.quantity);
          }
        }
      }
      const retailDemand = retail ? items.map((i) => ({ date: tomorrow, productId: i.productId, quantity: i.planned })) : undefined;
      const s = await orders().suggest({ from: tomorrow, to: tomorrow, deliverOn: tomorrow, retailDemand });
      memory.buySuggested = new Map(s.orders.flatMap((o) => o.lines.map((l) => [l.id, l.quantity] as const)));
      memory.buyExtras = {
        unassigned: s.unassigned.map((l) => ({ ingredient: l.ingredient, unit: l.unit, quantity: l.orderQuantity, explanation: l.explanation })),
        short: s.shortBeforeDelivery,
      };
      for (const order of s.orders) {
        for (const line of order.lines) {
          const edited = edits.get(`${order.supplier}|${line.ingredient}`);
          if (edited !== undefined) await orders().editLine(line.id, edited);
        }
      }
      memory.buyVersion = memory.planVersion;
      memory.buyStockVersion = stockVersion;
    }
    const drafts = (await orders().list({ status: "draft" })).filter((o) => o.deliverOn === tomorrow);
    const totals = drafts.map((o) => o.total);
    return {
      deliverOn: tomorrow,
      total: totals.some((t) => t === null) ? null : money(totals.reduce<number>((s, t) => s + (t ?? 0), 0)),
      orders: drafts.map((o) => ({
        id: o.id,
        supplier: o.supplier,
        contract: o.supplierIsContract,
        total: o.total,
        lines: o.lines.map((l) => ({
          id: l.id,
          ingredient: l.ingredient,
          unit: l.unit,
          quantity: l.quantity,
          suggested: memory.buySuggested.get(l.id) ?? l.quantity,
          packSize: ctx.packSizes[l.ingredient] ?? 1,
          unitPrice: l.unitPrice,
          explanation: l.explanation,
        })),
      })),
      ...memory.buyExtras,
      sentTonight: [...memory.sent].filter((id) => id.startsWith("order:")).length,
      rejectedToday: await rejectedToday(),
    };
  }

  async function messages(): Promise<OwnerMessages> {
    const buy = await whatToBuy();
    const agent = bakery.agent(OWNER);
    const totalOf = new Map(buy.orders.map((o) => [o.id, o]));
    const drafted: Omit<OwnerMessage, "on" | "skipped">[] = [];
    for (const m of await agent.orderMessages({ today })) {
      const order = totalOf.get(m.orderId);
      if (!order) continue; // an order confirmed earlier but not sent: tracked, not drafted again
      drafted.push({
        id: `order:${m.orderId}`,
        kind: "order",
        supplier: m.supplier,
        text: m.text,
        link: m.link,
        amount: order.total,
        summary: { kind: "order", deliverOn: buy.deliverOn, contract: order.contract,
          lines: order.lines.filter(({ quantity }) => quantity > 0).map(({ ingredient, quantity, unit }) => ({ ingredient, quantity, unit })) },
        note: order.contract ? "Contract supplier · no price talk" : `${order.lines.length} item${order.lines.length > 1 ? "s" : ""} for ${readableDay(tomorrow)}`,
      });
    }
    for (const m of await agent.negotiationMessages({ today })) {
      const id = `price:${m.orderId}:${m.ingredient}`;
      if (memory.prices.has(id) || !totalOf.has(m.orderId)) continue;
      memory.prices.set(id, {
        id,
        orderId: m.orderId,
        kind: "price",
        supplier: m.supplier,
        text: m.text,
        link: m.link,
        amount: m.savingPerUnit,
        summary: { kind: "price", ingredient: m.ingredient,
          quotedPrice: m.evidence.unitPrice, currentPrice: (Math.round(m.evidence.unitPrice * 100) + Math.round(m.savingPerUnit * 100)) / 100 },
        note: `${m.evidence.supplier} quoted RM ${m.evidence.unitPrice.toFixed(2)} on ${readableDay(m.evidence.quotedOn)}. Their name is not in the message.`,
      });
    }
    // Still worth sending while its order is a draft or went out tonight (not after a new suggestion or a Decline).
    const live = new Set([...totalOf.keys(), ...[...memory.sent].filter((id) => id.startsWith("order:")).map((id) => Number(id.slice(6)))]);
    const cancelled = new Set((await orders().list({ status: "cancelled" })).map((o) => o.id));
    for (const { orderId, ...m } of memory.prices.values()) {
      if (!memory.sent.has(m.id) && live.has(orderId) && !cancelled.has(orderId)) drafted.push(m);
    }
    for (const r of await returnsToSend()) {
      // The photo goes as a link (Q23, handoff 11) when the store keeps photos; otherwise the message
      // says the photo follows separately, and the note tells the Owner why there is no link.
      const photoLink = r.photoRef && ctx.photoLink ? await ctx.photoLink(r.photoRef).catch(() => null) : null;
      const m = await agent.returnMessage(r.id, { at: ctx.now(), ...(photoLink ? { photoLink } : {}) });
      const why = photoLink
        ? "photo linked for 7 days"
        : ctx.photoLink
          ? "no photo kept: send it from your phone"
          : "no photo link in the demo (sample photos are not kept as files): send the photo from your phone";
      drafted.push({
        id: `return:${r.id}`,
        kind: "return",
        supplier: r.supplier,
        text: m.text,
        link: m.link,
        amount: r.value,
        summary: { kind: "return", ingredient: r.ingredient, quantity: r.quantity, unit: r.unit, windowEnds: r.windowEnds },
        note: `${r.ingredient} × ${r.quantity}${r.unit === "pcs" ? "" : ` ${r.unit}`} · window ends ${r.windowEnds} · ${why}`,
      });
    }
    return {
      demo: ctx.demo,
      messages: drafted.map((m) => {
        const text = memory.texts.get(m.id) ?? m.text;
        return { ...m, text, link: text === m.text ? m.link : whatsappLink(numberOf(m.link), text), on: !memory.off.has(m.id), skipped: memory.skipped.has(m.id) };
      }),
    };
  }

  async function message(id: unknown): Promise<OwnerMessage> {
    const found = typeof id === "string" ? (await messages()).messages.find((m) => m.id === id) : undefined;
    if (!found) throw new Error("That message is no longer waiting to be sent");
    return found;
  }

  async function tracking(): Promise<OwnerTracking> {
    const driver = await handedToDriver();
    const sentTonight = memory.sent.size;
    return {
      sentTonight,
      skippedTonight: [...memory.skipped].filter((id) => !memory.sent.has(id)).length,
      orders: (await orders().list())
        .filter((o): o is typeof o & { status: OwnerTracking["orders"][number]["status"] } => o.status !== "draft")
        .map((o) => ({
          id: o.id,
          supplier: o.supplier,
          deliverOn: o.deliverOn,
          total: o.total,
          status: o.status,
          contract: o.supplierIsContract,
          reply: memory.replies.get(o.id) ?? null,
          paid: o.paymentStatus === "paid",
          monthly: o.paymentStatus === "monthly_terms",
          paymentDueOn: o.paymentDueOn,
        })),
      returns: (await returns().list()).map((r) => {
        const price = ctx.supplierPrice(r.supplier, r.ingredient);
        return {
          id: r.id,
          supplier: r.supplier,
          ingredient: r.ingredient,
          quantity: r.quantity,
          unit: r.unit,
          value: price === null ? null : money(r.quantity * price),
          status: r.status,
          windowEnds: bakeryClock(r.requestBy),
          onDelivery: driver.has(`${r.deliveryId}|${r.ingredient}`),
        };
      }),
    };
  }

  async function trackedOrder(orderId: unknown) {
    const id = wholeId(orderId, "order");
    const order = (await orders().list()).find((o) => o.id === id && o.status !== "draft");
    if (!order) throw new Error("Unknown order");
    return order;
  }

  async function recordAttempt(source: OwnerMemory["posAttempts"][number]["source"], at: string | undefined, run: () => Promise<OwnerPosImport>) {
    const timestamp = at ?? new Date().toISOString();
    const add = (entry: { result?: OwnerPosImport; error?: string }) => {
      memory.posAttempts = [{ at: timestamp, source, ...entry }, ...memory.posAttempts].slice(0, 20);
    };
    try {
      const result = await run();
      add({ result });
      return result;
    } catch (error) {
      add({ error: error instanceof Error ? error.message : "CSV import failed" });
      throw error;
    }
  }

  return {
    actionableReturns: returnsToSend,
    async home() {
      return { bakeryName: ctx.bakeryName, today };
    },

    async today(): Promise<OwnerToday> {
      const day = await sales().daySummary(today);
      const posSynced = day.units > 0;
      const produced = day.products.map((p) => p.produced);
      const allBaked = !retail && posSynced && day.products.length > 0 && produced.every((p) => p !== null);

      // Sell-outs: today's; when none, the last week's (the Owner still sees what drives tomorrow's plan).
      let scope: OwnerToday["sellOuts"]["scope"] = "today";
      let sellOuts = posSynced ? await lostOn(today) : [];
      if (!sellOuts.length) {
        scope = "recent";
        for (let back = 1; back <= RECENT_DAYS && !sellOuts.length; back++) sellOuts = await lostOn(addDays(today, -back));
      }

      // GLOSSARY "Checked by hand" and "Overruled", over today's closed Deliveries.
      const checks = { deliveries: 0, expected: ctx.expectedDeliveries, items: 0, byHand: 0, overruled: 0 };
      for (const m of ctx.deliveries.values()) {
        if (m.closedAt === null) continue;
        checks.deliveries++;
        for (const l of (await bakery.receiving(OWNER).get(m.deliveryId)).lines) {
          checks.items++;
          if (l.status !== "confirmed") continue;
          checks.byHand++;
          const rejected = l.rejectedQuantity ?? 0;
          if ((l.aiStatus === "fresh" && rejected > 0) || (l.aiStatus === "spoiled" && rejected === 0)) checks.overruled++;
        }
      }

      const driver = await handedToDriver();
      const waste = await bakery.stock(OWNER).wasteReport({ from: today, to: today });
      return {
        bakeryName: ctx.bakeryName,
        today,
        tomorrow,
        posSynced,
        returnsToSend: (await returnsToSend()).map(({ photoRef: _, ...r }) => r),
        returnedOnDelivery: (await returns().list())
          .filter((r) => r.status === "draft" && driver.has(`${r.deliveryId}|${r.ingredient}`))
          .map(({ supplier, ingredient, quantity, unit }) => ({ supplier, ingredient, quantity, unit })),
        checks,
        staffChanges: await ctx.bakeChanges(today),
        posImport: memory.lastPosImport,
        posFormat: memory.posFormat,
        missingSalesDays: await missingSalesDays(),
        evening: await evening(),
        sellOuts: { scope, items: sellOuts },
        sales: posSynced ? { revenue: day.revenue, units: day.units, baked: allBaked ? produced.reduce<number>((s, p) => s + (p ?? 0), 0) : null } : null,
        waste: {
          value: money(waste.reduce((s, w) => s + (w.value ?? 0), 0)),
          lines: waste.length,
          unsold: allBaked ? day.products.reduce((s, p) => s + (p.left ?? 0), 0) : null,
        },
      };
    },

    importPos: (csv, format, at) => recordAttempt("csv", at, async () => {
      if (typeof csv !== "string" || !csv.trim()) throw new Error("That file is empty. Export today's sales from the POS as CSV.");
      if (csv.length > MAX_CSV_LENGTH) throw new Error("That file is too big for one day of sales");
      if (format === undefined) return importPos(csv, memory.posFormat);
      const picked = posFormat(format);
      const result = await importPos(csv, picked);
      memory.posFormat = picked;
      return result;
    }),

    importSamplePos: (at) => recordAttempt("sample", at, () => importPos(ctx.samplePosCsv(), null)),

    async sellOut(product, date) {
      const day = realDate(date);
      if (typeof product !== "string" || !ctx.products.includes(product)) return null;
      const row = (await lostOn(day)).find((l) => l.product === product);
      if (!row) return null;

      const history = (await sales().history({ from: addDays(day, -56), to: day })).filter((d) => d.product === product);
      const theDay = history.find((d) => d.date === day)!;
      const comparable = history.filter((d) => d.date < day && daysApart(day, d.date) % 7 === 0);
      const total = theDay.sales.reduce((n, s) => n + s.quantity, 0);
      const curve = [];
      for (let minute = OPEN_MINUTE; minute <= CLOSE_MINUTE; minute += 30) {
        const sold = theDay.sales.reduce((n, s) => n + (s.minute <= minute ? s.quantity : 0), 0);
        curve.push({ minute, day: total ? sold / total : 0, usual: shareSoldBy(comparable, minute) });
      }
      const substitution = (await bakery.insights(OWNER).report({ asOf: today })).substitutions.find((s) => s.from === product);
      const plan = (await ensurePlan()).find((i) => i.product === product);
      return {
        ...row,
        usualShare: shareSoldBy(comparable, minuteOf(row.soldOutAt)) ?? row.sold / row.demand,
        curve,
        openMinute: OPEN_MINUTE,
        closeMinute: CLOSE_MINUTE,
        switchedTo: substitution
          ? { product: substitution.to, ratio: Math.round(substitution.averageRatio * 10) / 10, days: substitution.days, sellOutDays: substitution.sellOutDays }
          : null,
        tomorrow: plan ? { date: tomorrow, planned: plan.planned, reason: plan.reason ?? "" } : null,
      };
    },

    tomorrowPlan,

    async setPlanned(product, planned) {
      if (typeof planned !== "number" || !Number.isInteger(planned) || planned < 0 || planned > MAX_PLANNED) {
        throw new Error(`Plan a whole number from 0 to ${MAX_PLANNED}`);
      }
      const items = await ensurePlan();
      if (typeof product !== "string" || !items.some((i) => i.product === product)) throw new Error("That product is not on tomorrow's plan");
      if (retail) {
        memory.retailPlan = memory.retailPlan.map((i) => i.product === product ? { ...i, planned } : i);
      } else {
        await bakery.bakePlan(OWNER).set(tomorrow,
          items.map((i) => ({ productId: i.productId, planned: i.product === product ? planned : i.planned, reason: i.reason })),
        );
      }
      memory.planEdited = true;
      memory.planVersion++;
      return tomorrowPlan();
    },

    whatToBuy,

    async setBuyQuantity(lineId, quantity) {
      const id = wholeId(lineId, "order line");
      if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity < 0 || quantity > MAX_ORDER_QUANTITY) {
        throw new Error("Order 0 or more");
      }
      const buy = await whatToBuy();
      if (!buy.orders.some((o) => o.lines.some((l) => l.id === id))) throw new Error("That line is no longer in tonight's orders");
      const line = buy.orders.flatMap((o) => o.lines).find((l) => l.id === id)!;
      if (retail && (!Number.isInteger(quantity) || quantity % line.packSize !== 0)) {
        throw new Error(`Order a whole number of supplier cases (${line.packSize} selling packs each)`);
      }
      await orders().editLine(id, quantity);
      return whatToBuy();
    },

    messages,

    async editMessage(id, text) {
      const m = await message(id);
      if (typeof text !== "string" || !text.trim()) throw new Error("A message needs some words");
      if (text.length > MAX_MESSAGE_LENGTH) throw new Error(`Keep a message under ${MAX_MESSAGE_LENGTH} characters`);
      memory.texts.set(m.id, text);
      return messages();
    },

    async switchMessage(id, on) {
      const m = await message(id);
      if (typeof on !== "boolean") throw new Error("Switch it on or off");
      if (on) memory.off.delete(m.id);
      else memory.off.add(m.id);
      return messages();
    },

    async markSent(id) {
      const m = await message(id);
      const at = ctx.now();
      if (m.kind === "order") {
        const orderId = Number(m.id.split(":")[1]);
        await orders().confirm(orderId, { at });
        await orders().markSent(orderId, { at });
      } else if (m.kind === "return") {
        await returns().request(Number(m.id.split(":")[1]), { at });
      }
      memory.sent.add(m.id);
      memory.skipped.delete(m.id);
    },

    async skipMessage(id) {
      const m = await message(id);
      memory.skipped.add(m.id);
    },

    tracking,

    async recordReply(orderId, reply) {
      const order = await trackedOrder(orderId);
      if (!SUPPLIER_REPLIES.includes(reply)) throw new Error("Pick what the Supplier said");
      if (order.status !== "sent") throw new Error("Only a sent order gets a reply");
      if (reply === "changed" && order.supplierIsContract) throw new Error("A contract supplier's price is fixed: no new price to record");
      // Paid and Declined cannot both be true of one order (r6 nit 1): ask the Supplier for the money back first.
      if (reply === "declined" && order.paymentStatus === "paid") throw new Error("This order is paid already, so it cannot be Declined. Ask the supplier for the money back first.");
      if (reply === "declined") {
        await orders().cancel(order.id);
        if (retail) memory.buyStockVersion = null; // Inbound changed without a ledger movement.
      }
      memory.replies.set(order.id, reply);
      return tracking();
    },

    async markPaid(orderId) {
      const order = await trackedOrder(orderId);
      if (order.status === "cancelled") throw new Error("A declined order is not paid");
      await orders().recordPayment(order.id, { status: "paid", dueOn: order.paymentDueOn });
      return tracking();
    },

    async setMonthlyTerms(orderId, dueOn) {
      const order = await trackedOrder(orderId);
      if (order.status === "cancelled" || order.paymentStatus === "paid") throw new Error("Payment terms cannot change for a paid or cancelled order");
      const date = /^\d{4}-\d{2}-\d{2}$/.test(dueOn) ? new Date(dueOn + "T00:00:00Z") : null;
      if (!date || Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== dueOn) throw new Error("Enter a real date");
      await orders().recordPayment(order.id, { status: "monthly_terms", dueOn, unsettledOnly: true });
      return tracking();
    },

    async returnOutcome(returnId, outcome) {
      const id = wholeId(returnId, "Return");
      if (!RETURN_OUTCOMES.includes(outcome)) throw new Error("Pick what the Supplier did");
      const status = ({ ok: "replied", declined: "refused", credited: "credited", replaced: "replaced" } as const)[outcome];
      await returns().updateStatus(id, status);
      return tracking();
    },

    async wasteToday() {
      const lines = await bakery.stock(OWNER).wasteReport({ from: today, to: today });
      return lines.map((l) => ({ ...l, unit: ctx.units[l.ingredient] ?? "" }));
    },

    async returnDrafts() {
      const all = await returns().list();
      return all.filter((r) => r.status === "draft").map(({ supplier, ingredient, quantity, unit }) => ({ supplier, ingredient, quantity, unit }));
    },

    onHand: () => bakery.stock(OWNER).onHand(),
  };
}
