import type { ReportCache } from "./report-cache.js";
import { priceConfirmationMessage, whatsappLink } from "../../agent/index.js";
import { addDays, type Bakery, type LostSale } from "../../day/index.js";
import { BAKERY_TIME_ZONE, OWNER } from "../../db/index.js";
import { shareSoldBy } from "../../forecast/index.js";
import { splitSampleName } from "../../sample-shop/index.js";
import type { NewAgentEvent } from "../../agent-events/index.js";
import { applyComparison, draftLines, orderCode, outstanding, pinned, placedOrders, type AppliedComparison, type QuoteLine } from "./apply-quotes.js";
import type { DeliveryMemory } from "./receiving.js";
import {
  MAX_MESSAGE_LENGTH,
  MAX_PLANNED,
  POS_COLUMNS,
  RETURN_OUTCOMES,
  SUPPLIER_REPLIES,
  type OwnerBuy,
  type OwnerFirstQuote,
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
  buyExtras: Pick<OwnerBuy, "unassigned" | "short" | "season" | "salesTo" | "festivals">;
  /** The shop: the festival whose season buy the Owner opened from the Buy list's banner (ticket real-shop/08). */
  seasonRound: { festival: string } | null;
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
  /**
   * The AI Purchasing Assistant's evening (Quotes step): the negotiations opened from these screens,
   * the quote each one started from, quote requests marked sent (`ingredientId` → Suppliers), and
   * whether tonight's drafts come from the whole-order comparison ("Use this comparison").
   */
  firstQuotes: Map<number, OwnerFirstQuote>;
  quoteRequests: Map<number, string[]>;
  useQuotes: boolean;
  applied: AppliedComparison | null;
  /**
   * What tonight needs, as the Buy step had it when the comparison was used (review r3, I2): the
   * comparison works from these, so an item not ordered (over its limit) is never dropped and comes
   * back when the limit goes up.
   */
  quoteLines: QuoteLine[] | null;
  /** The orders already placed when `quoteLines` was worked out (their ids): only orders since come off it. */
  quoteBase: number[] | null;
  /** The shop's language for messages to Suppliers. */
  language: "en" | "ms" | "zh";
}

/** How an order message starts confirming an agreed price or deal, in the shop's language. */
const agreedMark = { en: "As agreed today:", ms: "Seperti dipersetujui hari ini:", zh: "今天已谈定：" } as const;

/** A whole-order deal confirmed in the order message, in the shop's language. */
const DEAL_WORDS = {
  en: { free: "As agreed today: free delivery for this order.", total: (t: string) => `As agreed today: ${t} for this order.`, about: (t: string) => `Total about ${t}.`, exact: (t: string) => `Total ${t}.`, fee: (t: string) => `Delivery ${t}.` },
  ms: { free: "Seperti dipersetujui hari ini: penghantaran percuma untuk pesanan ini.", total: (t: string) => `Seperti dipersetujui hari ini: ${t} untuk pesanan ini.`, about: (t: string) => `Jumlah anggaran ${t}.`, exact: (t: string) => `Jumlah ${t}.`, fee: (t: string) => `Caj penghantaran ${t}.` },
  zh: { free: "今天已谈定：本单免运费。", total: (t: string) => `今天已谈定：本单合计 ${t}。`, about: (t: string) => `合计约 ${t}。`, exact: (t: string) => `合计 ${t}。`, fee: (t: string) => `运费 ${t}。` },
} as const;

export const newOwnerMemory = (): OwnerMemory => ({
  planSuggested: new Map(),
  planEdited: false,
  planVersion: 0,
  retailPlan: [],
  buyStockVersion: null,
  buyVersion: null,
  buySuggested: new Map(),
  buyExtras: { unassigned: [], short: [] },
  seasonRound: null,
  texts: new Map(),
  off: new Set(),
  skipped: new Set(),
  sent: new Set(),
  replies: new Map(),
  prices: new Map(),
  lastPosImport: null,
  posAttempts: [],
  posFormat: null,
  firstQuotes: new Map(),
  quoteRequests: new Map(),
  useQuotes: false,
  applied: null,
  quoteLines: null,
  quoteBase: null,
  language: "en",
});

export interface OwnerContext {
  today: string;
  /** The Owner's evening on the sample day. */
  now: () => string;
  bakeryName: string;
  demo: boolean;
  /** Retail: what the Buy list is worked out from (lib/store-core.ts `buyInputsVersion`); it is worked out again when this changes. */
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
  /** The sample shop's POS export: the demo only. */
  samplePosCsv?: () => string;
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
  /** A stock item's id by name: the Quotes step compares tonight's draft lines by id. */
  ingredientId?: (name: string) => number | undefined;
  /**
   * The shop (ticket real-shop/08, "one reorder calculation for the page and the push"): the Buy list is
   * the lead-time reorder (lead days plus each Supplier's order cycle, on the projected stock, at the 90%
   * point), not tomorrow's one-day forecast. The demo keeps tomorrow's.
   */
  leadTimeReorder?: boolean;
  /**
   * The Owner's reports' cache (screens/lib/report-cache, migrations 0037 and 0041): results kept until a report
   * input changes, and the weeks of sales they share, kept until a sales input does (the Buy list's draft orders
   * are none). Today's sell-outs read nine weeks of sales and the Buy list's
   * reorder ten. Only where those come from report inputs alone (retail: sales and the stock ledger); the bakery's
   * sell-outs also read Bake Plans, so without it they are worked out on every look.
   */
  reportCache?: () => Promise<ReportCache>;
}

const OPEN_MINUTE = 8 * 60;
const CLOSE_MINUTE = 20 * 60;
const RECENT_DAYS = 7;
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
  if (dates !== "iso" && dates !== "dmy" && dates !== "mdy") throw new Error("Pick how the POS writes dates");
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

/** A week has 10,080 minutes: a stated baseline above that is a typo. */
const MAX_BASELINE_MINUTES = 7 * 24 * 60;
/** One beacon covers at most this much foreground time (the page sends every minute while it is visible). */
const MAX_BEACON_SECONDS = 15 * 60;
/** The Owner's pages and the upload page: what a foreground beacon may name. */
const BEACON_PAGE = /^\/(owner|upload)(\/[\w\-.%[\]]*)*$/;

/** The WhatsApp number a prepared link goes to. */
const numberOf = (link: string) => /^https:\/\/wa\.me\/(\d+)/.exec(link)?.[1] ?? "";

export function ownerScreens(bakery: Bakery, ctx: OwnerContext): OwnerScreens & { actionableReturns: () => Promise<OwnerReturnToSend[]> } {
  const { today, memory } = ctx;
  const tomorrow = addDays(today, 1);
  const retail = Boolean(ctx.retailStockVersion);
  const sales = () => bakery.sales(OWNER);
  const orders = () => bakery.orders(OWNER);
  const returns = () => bakery.returns(OWNER);
  const events = () => bakery.events(OWNER);
  /** Record what just happened in the agent's log, at the store's clock. */
  const log = (event: Omit<NewAgentEvent, "at">) => events().record({ ...event, at: ctx.now() });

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
    // The weeks of sales are the reports' shared read (retail): Today and the Buy list read the same.
    const planner = bakery.planning(OWNER, (await ctx.reportCache?.())?.evidence);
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
      // The shop's clock: Undo counts 24 hours from it (ticket real-shop/09).
      result = await sales().importPosCsv(csv, format ?? undefined, { at: ctx.now() });
    } catch (e) {
      // A saved format that does not fit this file (the sample export, another till): try the app's own columns.
      if (!(format && format === memory.posFormat && e instanceof Error && /missing the columns/.test(e.message))) throw e;
      result = await sales().importPosCsv(csv, undefined, { at: ctx.now() });
    }
    // Today's sales change tomorrow's forecast; the Owner's own edits are kept.
    if (!memory.planEdited && (retail ? result.lines : result.receipts) > 0) await replan();
    memory.lastPosImport = result;
    await log({ kind: "imported", by: "person", counts: { lines: result.lines, receipts: result.receipts } });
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

  /**
   * Today's Sell-outs (once its sales are in); when none, the latest day of the last week that had any: the Owner
   * still sees what drives tomorrow's plan. The eight days are read in one go and kept until the sales change.
   */
  async function recentSellOuts(posSynced: boolean): Promise<OwnerToday["sellOuts"]> {
    const reports = await ctx.reportCache?.();
    const read = async () => (await bakery.insights(OWNER, reports?.evidence).lostSalesRange({ from: addDays(today, -RECENT_DAYS), to: today })).map(sellOutRow);
    const all = reports ? await reports.fromSales("today's sell-outs", read) : await read();
    const on = (date: string) => all.filter((l) => l.date === date).map((l) => ({ ...l }));
    const todays = posSynced ? on(today) : [];
    if (todays.length) return { scope: "today", items: todays };
    for (let back = 1; back <= RECENT_DAYS; back++) {
      const items = on(addDays(today, -back));
      if (items.length) return { scope: "recent", items };
    }
    return { scope: "recent", items: [] };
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
        brand: splitSampleName(i.product)?.brand ?? null,
      })),
    };
  }

  /**
   * What tonight needs, worked out again from the Buy step's drafts, with the orders already placed by
   * then (review r5, R5-2): only orders placed since come off it.
   */
  async function captureNeeds(ingredientId: (name: string) => number | undefined) {
    memory.quoteLines = await draftLines(bakery, tomorrow, ingredientId, { ownDelivery: ctx.leadTimeReorder === true });
    memory.quoteBase = (await placedOrders(bakery, tomorrow, ingredientId)).map((o) => o.id);
  }

  /** What is still to order of tonight's need: never what was already sent (review r5, R5-2). */
  async function stillToOrder(ingredientId: (name: string) => number | undefined) {
    return outstanding(memory.quoteLines ?? [], await placedOrders(bakery, tomorrow, ingredientId), memory.quoteBase);
  }

  async function whatToBuy(): Promise<OwnerBuy> {
    const items = await ensurePlan();
    const stockVersion = (await ctx.retailStockVersion?.()) ?? null;
    // Drafts suggested for an earlier day (the shop was last opened before midnight) are not today's list: without
    // this they were filtered away below and the list came back nearly empty (production, 2026-12-08 01:50).
    const fromEarlierDay = retail && (await orders().list({ status: "draft" })).some((o) => o.neededFrom < tomorrow);
    if (memory.buyVersion !== memory.planVersion || memory.buyStockVersion !== stockVersion || fromEarlierDay) {
      // Keyed by item: after the Quotes step an item may sit on another Supplier's draft.
      const edits = new Map<string, number>();
      if (retail && memory.buyVersion === memory.planVersion && !fromEarlierDay) {
        for (const order of await orders().list({ status: "draft" })) {
          for (const line of order.lines) {
            if (memory.buySuggested.get(line.id) !== line.quantity) edits.set(line.ingredient, line.quantity);
          }
        }
      }
      const retailDemand = retail ? items.map((i) => ({ date: tomorrow, productId: i.productId, quantity: i.planned })) : undefined;
      const s = ctx.leadTimeReorder
        ? await bakery.planning(OWNER, (await ctx.reportCache?.())?.evidence).reorder({ today, season: memory.seasonRound })
        : { ...(await orders().suggest({ from: tomorrow, to: tomorrow, deliverOn: tomorrow, retailDemand })), season: null, salesTo: null };
      memory.buySuggested = new Map(s.orders.flatMap((o) => o.lines.map((l) => [l.id, l.quantity] as const)));
      memory.buyExtras = {
        unassigned: s.unassigned.map((l) => ({ ingredient: l.ingredient, unit: l.unit, quantity: l.orderQuantity, explanation: l.explanation })),
        short: s.shortBeforeDelivery,
        season: s.season,
        salesTo: s.salesTo,
        festivals: "festivals" in s ? s.festivals : [],
      };
      for (const order of s.orders) {
        for (const line of order.lines) {
          const edited = edits.get(line.ingredient);
          if (edited !== undefined) await orders().editLine(line.id, edited);
        }
      }
      // The Owner chose the whole-order comparison tonight: the new suggestion is compared again.
      if (memory.useQuotes && ctx.ingredientId) {
        await captureNeeds(ctx.ingredientId);
        const { suggested, applied } = await applyComparison(bakery, today, await pinned(bakery, await stillToOrder(ctx.ingredientId), tomorrow));
        memory.buySuggested = suggested;
        memory.applied = applied;
      }
      memory.buyVersion = memory.planVersion;
      memory.buyStockVersion = stockVersion;
    }
    // Tomorrow's, and a later delivery agreed for tomorrow's need (review r5, R5-1).
    const drafts = (await orders().list({ status: "draft" })).filter((o) => o.deliverOn === tomorrow || (retail && o.neededFrom === tomorrow));
    const totals = drafts.map((o) => o.total);
    // An item with no price on record is named, and the rest still add up (review r1 of the build, gap 4).
    const unpriced = [...new Set(drafts.flatMap((o) => o.lines.filter((l) => l.unitPrice === null).map((l) => l.ingredient)))];
    const pricedSoFar = money(drafts.reduce((n, o) => n + (o.total ?? o.lines.reduce((m, l) => m + l.quantity * (l.unitPrice ?? 0), 0)), 0));
    return {
      deliverOn: tomorrow,
      total: totals.some((t) => t === null) ? null : money(totals.reduce<number>((s, t) => s + (t ?? 0), 0)),
      unpriced,
      pricedSoFar,
      orders: drafts.map((o) => ({
        id: o.id,
        supplier: o.supplier,
        deliverOn: o.deliverOn,
        contract: o.supplierIsContract,
        total: o.total,
        discount: Number(o.discount ?? 0),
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
    /** The delivery fee in an order's total: its total, less its lines, plus any discount. */
    const fee = (o: (typeof buy.orders)[number]) => (o.total === null ? 0 : money(o.total + (o.discount ?? 0) - o.lines.reduce((n, l) => n + l.quantity * (l.unitPrice ?? 0), 0)));
    const drafted: Omit<OwnerMessage, "on" | "skipped">[] = [];
    // From the comparison, each line shows its quoted price and the total is exact (review r4 nit).
    const fromQuotes = retail && memory.useQuotes;
    // A Supplier whose order went out tonight gets only an add-on, said so in the message (review r5, R5-2).
    const sentTo = ctx.ingredientId ? [...new Set((await placedOrders(bakery, tomorrow, ctx.ingredientId)).map((o) => o.supplier))] : [];
    for (const m of await agent.orderMessages({ today, language: memory.language, withPrices: fromQuotes, addOnTo: sentTo })) {
      const order = totalOf.get(m.orderId);
      if (!order) continue; // an order confirmed earlier but not sent: tracked, not drafted again
      const items = `${order.lines.length} item${order.lines.length > 1 ? "s" : ""} for ${readableDay(order.deliverOn)}`;
      drafted.push({
        id: `order:${m.orderId}`,
        kind: "order",
        supplier: m.supplier,
        text: m.text,
        link: m.link,
        amount: order.total,
        summary: { kind: "order", deliverOn: order.deliverOn, contract: order.contract,
          lines: order.lines.filter(({ quantity }) => quantity > 0).map(({ ingredient, quantity, unit }) => ({ ingredient, quantity, unit })) },
        note: sentTo.includes(m.supplier)
          ? `Add-on to tonight's sent order · ${items}`
          : order.contract ? "Contract supplier · no price talk"
            // An agreed later delivery is its own order (review r5, R5-1).
            : order.deliverOn !== tomorrow ? `Later delivery, as agreed · ${items}` : items,
        order: {
          items: order.lines.filter((l) => l.quantity > 0).length,
          total: order.total,
          contract: order.contract,
          // Free delivery is per order (review r6, F3): an order that pays a fee never says it is free.
          freeDeliveryFrom: fee(order) > 0 ? null : memory.applied?.suppliers.get(order.supplier)?.freeDeliveryFrom ?? null,
          onRecord: memory.applied?.suppliers.get(order.supplier)?.onRecord ?? [],
          deliverOn: order.deliverOn,
          addOn: sentTo.includes(m.supplier),
        },
      });
    }
    // A shop that buys through the Quotes step negotiates there (counter-offers decided by code): no
    // old-style price requests besides (review 2026-12-04 r3, I6).
    for (const m of retail ? [] : await agent.negotiationMessages({ today })) {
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
    // A price agreed after its order went out (review r6, F1): a short message asks the Supplier to invoice
    // it at that price. Not for a price agreed with a later delivery: the on-time order already went out.
    if (retail && ctx.ingredientId) {
      const placed = await placedOrders(bakery, tomorrow, ctx.ingredientId);
      for (const a of await bakery.negotiations(OWNER).accepted({ deliverOn: tomorrow })) {
        if (a.arrivesOn !== null && a.arrivesOn > tomorrow) continue;
        const o = placed.find((p) => p.supplier === a.supplier && p.lines.some((l) => l.item === a.ingredient));
        const line = o?.lines.find((l) => l.item === a.ingredient);
        const id = `confirm:${a.id}`;
        if (!o || !line || line.unitPrice === Number(a.unitPrice) || memory.sent.has(id)) continue;
        const msg = priceConfirmationMessage({
          shop: ctx.bakeryName, supplier: { name: a.supplier, whatsapp: o.whatsapp }, order: orderCode(o.id),
          item: a.ingredient, unit: a.unit, unitPrice: Number(a.unitPrice), language: memory.language,
        });
        drafted.push({ id, kind: "price", supplier: a.supplier, text: msg.text, link: msg.link, amount: null, note: `Price agreed after ${orderCode(o.id)} went out` });
      }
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
    // Each order message ends with its approximate total, so the Supplier can check it (r3 nit); a
    // whole-order deal is confirmed too, only on the comparison's orders, and only when the order carries
    // exactly the agreed total as its discount (r2, N1-N3a; r3, I5).
    const deals = retail ? (await bakery.deals(OWNER).list({ deliverOn: tomorrow })).filter((d) => d.status === "agreed") : [];
    for (const m of drafted) {
      if (m.kind !== "order" || m.amount === null) continue;
      const words = DEAL_WORDS[memory.language];
      const order = totalOf.get(Number(m.id.slice(6)));
      const deal = memory.useQuotes ? deals.find((d) => d.supplier === m.supplier && d.deliverOn === tomorrow) : undefined;
      const holds = deal && order && order.discount > 0 && Math.abs(order.discount - deal.discount) < 0.005 && m.amount === deal.agreedTotal;
      // A total that includes a delivery fee says so (review r5 nit).
      const orderFee = order && memory.useQuotes ? fee(order) : 0;
      const sentences = [
        ...(retail && orderFee > 0 ? [words.fee(`RM ${orderFee.toFixed(2)}`)] : []),
        // Quoted prices make the total exact; the Buy step's drafts (prices on record) only approximate it.
        ...(retail && !holds ? [(memory.useQuotes ? words.exact : words.about)(`RM ${m.amount.toFixed(2)}`)] : []),
        ...(holds ? [deal.kind === "free_delivery" ? words.free : words.total(`RM ${deal.agreedTotal!.toFixed(2)}`)] : []),
      ];
      if (!sentences.length) continue;
      // Before the last paragraph ("Please confirm ..." in the shop's language).
      const paragraphs = m.text.split("\n\n");
      m.text = [...paragraphs.slice(0, -1), ...sentences, paragraphs.at(-1)!].join("\n\n");
      m.link = whatsappLink(numberOf(m.link), m.text);
    }
    // The orders with an agreed price or deal first: the ones to check before sending (review r4 nit).
    const agreedFirst = (m: { kind: string; text: string }) => (m.kind === "order" && m.text.includes(agreedMark[memory.language]) ? 0 : 1);
    drafted.sort((a, b) => agreedFirst(a) - agreedFirst(b));
    return {
      demo: ctx.demo,
      // Quotes exist but tonight's drafts are still the Buy step's (review r3, I8).
      quotesNotApplied: retail && !memory.useQuotes && buy.orders.length > 0,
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

      const sellOuts = await recentSellOuts(posSynced);

      // GLOSSARY "Checked by hand" and "Overruled", over today's closed Deliveries.
      const checks = { deliveries: 0, expected: ctx.expectedDeliveries, items: 0, byHand: 0, overruled: 0 };
      for (const m of ctx.deliveries.values()) {
        if (m.closedAt === null || m.day !== today) continue;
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
        sellOuts,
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

    async importSamplePos(at) {
      // The real shop has no sample export (ticket real-shop/01): refused before anything is recorded.
      const sample = ctx.samplePosCsv;
      if (!sample) throw new Error("The sample POS export is only in the demo");
      return recordAttempt("sample", at, () => importPos(sample(), null));
    },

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

    async setPlanned(product, planned, expected) {
      if (typeof planned !== "number" || !Number.isInteger(planned) || planned < 0 || planned > MAX_PLANNED) {
        throw new Error(`Plan a whole number from 0 to ${MAX_PLANNED}`);
      }
      const items = await ensurePlan();
      const item = items.find((i) => i.product === product);
      if (!item) throw new Error("That product is not on tomorrow's plan");
      if (expected && (expected.date !== tomorrow || expected.planned !== item.planned)) {
        throw new Error("The restock plan changed. Ask ILMU for a fresh preview.");
      }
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
      const before = memory.buySuggested.get(id);
      await orders().editLine(id, quantity);
      // Tonight's orders come from the comparison: compare again around the new quantity. A whole-order
      // deal made for the old quantity no longer holds (r2, N1).
      if (memory.useQuotes && ctx.ingredientId) {
        // The new quantity is what tonight needs now (review r3, I2).
        const id = ctx.ingredientId(line.ingredient);
        if (!memory.quoteLines) await captureNeeds(ctx.ingredientId);
        // The draft holds what is still to order; tonight's need is that plus what was placed since (R5-2).
        const placed = (await placedOrders(bakery, tomorrow, ctx.ingredientId))
          .filter((o) => !(memory.quoteBase ?? []).includes(o.id)).flatMap((o) => o.lines).filter((l) => l.ingredientId === id)
          .reduce((n, l) => n + l.quantity, 0);
        memory.quoteLines = memory.quoteLines!.map((l) => (l.ingredientId === id ? { ...l, quantity: quantity + placed } : l));
        const { suggested, applied } = await applyComparison(bakery, today, await pinned(bakery, await stillToOrder(ctx.ingredientId), tomorrow));
        // The Buy step still shows what was suggested before the Owner's change.
        const drafts = await orders().list({ status: "draft" });
        const newLine = drafts.flatMap((o) => o.lines).find((l) => l.ingredient === line.ingredient);
        memory.buySuggested = suggested;
        if (newLine && before !== undefined) memory.buySuggested.set(newLine.id, before);
        memory.applied = applied;
      }
      return whatToBuy();
    },

    messages,

    async setSeasonBuy(festival) {
      if (!ctx.leadTimeReorder) throw new Error("The season buy is in the shop's Buy list only");
      if (festival !== null && (typeof festival !== "string" || !festival.trim() || festival.length > 40)) throw new Error("Pick a season");
      const before = memory.seasonRound;
      memory.seasonRound = festival === null ? null : { festival: festival.trim() };
      memory.planVersion++;
      const buy = await whatToBuy();
      const known = buy.season?.festival === memory.seasonRound?.festival || (buy.festivals ?? []).some((f) => f.festival === memory.seasonRound?.festival);
      if (festival !== null && !known) {
        memory.seasonRound = before;
        memory.planVersion++;
        throw new Error(`No uplift is set for ${festival.trim()}: there is no season to buy for`);
      }
      await log({ kind: "owner_tap", by: "person", reason: festival === null ? "Season buy closed" : `Season buy opened: ${festival.trim()}` });
      return buy;
    },

    async festivalStock(festival) {
      if (!ctx.leadTimeReorder) return null;
      if (typeof festival !== "string" || !festival.trim() || festival.length > 40) throw new Error("Pick a festival");
      const f = await bakery.planning(OWNER).festivalStock({ today, festival: festival.trim() });
      if (!f) return null;
      const open = memory.seasonRound !== null && (memory.seasonRound.festival === f.festival || memory.seasonRound.festival === f.key);
      return {
        festival: f.festival, key: f.key, day1: f.day1, window: f.window, lastYear: f.lastYear, inHistory: f.inHistory, shopTrend: f.shopTrend, salesTo: f.salesTo, open,
        items: f.items.map((i) => ({
          product: i.product, unit: i.unit, category: i.category, supplier: i.supplier, kind: i.kind, shelfDays: i.shelfDays, raised: i.raised,
          source: i.demand.source, uplift: i.demand.uplift, trend: i.demand.trend, expected: i.demand.expected, kits: i.demand.kits,
          stock: i.stock, onOrder: i.onOrder, orderUnits: i.order.orderUnits, orderPacks: i.order.orderPacks, packSize: i.packSize,
          level: i.order.level, capped: i.order.capped, shelfUntil: i.order.shelfUntil, topUp: i.order.topUp, phrases: i.phrases, text: i.text,
        })),
      };
    },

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
      const ref = Number(m.id.split(":")[1]);
      await log({ kind: "sent", by: "person", subject: m.kind === "order" ? { orderId: ref } : m.kind === "return" ? { returnId: ref } : {} });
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
      await log({ kind: "owner_tap", by: "person", reason: `Supplier's answer: ${reply}`, subject: { orderId: order.id } });
      return tracking();
    },

    async markPaid(orderId) {
      const order = await trackedOrder(orderId);
      if (order.status === "cancelled") throw new Error("A declined order is not paid");
      await orders().recordPayment(order.id, { status: "paid", dueOn: order.paymentDueOn });
      await log({ kind: "paid", by: "person", subject: { orderId: order.id } });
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
      await log({ kind: "owner_tap", by: "person", reason: `Return: ${outcome}`, subject: { returnId: id } });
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

    language: async () => memory.language,

    async shift() {
      const now = ctx.now();
      const report = await events().shift(now);
      // Opening the report is a look: the next visit counts from the end of this one.
      await events().record({ kind: "seen", by: "person", at: now });
      return report;
    },

    async setBaseline(minutesPerWeek) {
      if (typeof minutesPerWeek !== "number" || !Number.isInteger(minutesPerWeek) || minutesPerWeek < 1 || minutesPerWeek > MAX_BASELINE_MINUTES) {
        throw new Error("Enter the minutes a week buying takes you now (a whole number)");
      }
      // The allowances for steps outside Stockvia (timed on setup day) stay as they were.
      const before = (await events().latest("baseline"))?.counts ?? {};
      await log({ kind: "baseline", by: "person", counts: { ...before, minutesPerWeek } });
      return events().shift(ctx.now());
    },

    async recordForeground(seconds, page) {
      if (typeof seconds !== "number" || !Number.isFinite(seconds) || seconds <= 0 || seconds > MAX_BEACON_SECONDS) throw new Error("Foreground seconds out of range");
      if (typeof page !== "string" || page.length > 120 || !BEACON_PAGE.test(page)) throw new Error("Not a Stockvia page");
      await log({ kind: "foreground", by: "person", counts: { seconds: Math.round(seconds) }, subject: { page } });
    },

    async setLanguage(language) {
      if (language !== "en" && language !== "ms" && language !== "zh") throw new Error("Pick English, Bahasa Melayu or 中文 as the shop's language");
      memory.language = language;
    },
  };
}
