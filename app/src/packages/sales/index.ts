/**
 * POS Sales Receipts: import them, and read them back three ways: a day's summary (sold /
 * revenue / produced / left per product, with the Sell-out time), each product's history
 * (what forecasting learns from), and the receipts with their line items (what insights mine).
 * Mapped retail SKUs post stock movements for new sale lines after the opening count.
 *
 * POS CSV columns (header row required, one row per line item):
 * `receipt_id, sold_at (ISO time with offset), product, quantity, unit_price`.
 */
import { BAKERY_TIME_ZONE, type Session } from "../db/index.js";
import { soldOutAt } from "../forecast/index.js";
import { refuseMixing } from "../sample-data/index.js";
import { stockFor } from "../stock/index.js";
import { csvHeader, parseCsv } from "./lib/csv.js";

/**
 * The CSV reader the import uses (comma or semicolon, quotes): setup sheets are read the same way.
 * `csvHeader`: the header row with its case kept (the Owner's wizard shows it).
 */
export { csvHeader, parseCsv };

export interface ImportResult {
  receipts: number;
  lines: number;
  /**
   * Receipts already imported before (matched by the POS's receipt id). Their lines are not counted
   * twice; lines of products the receipt did not have then (added to the bakery since) are added.
   */
  duplicates: number;
  /**
   * Receipts already imported whose quantities differ in this file (changed in the POS since). They
   * are not overwritten: the Owner decides (review round 6, I-9).
   */
  changedReceipts: string[];
  /** Retail products whose stock went below zero with this import: the till sold more than the shelf held (Q37). */
  oversold: string[];
  /** Product names in the file that the bakery does not have; their lines were not imported (import again once added). */
  unknownProducts: string[];
  /** Rows not imported (a refund, a weighed sale, a date the bakery cannot place), by line in the file. */
  skipped: { line: number; reason: string }[];
  /**
   * Retail only (ticket real-shop/09). Refund lines stored (a linked item's goes back to stock), voids
   * netted away (a line and its cancel on the same receipt, neither stored), lines with a decimal
   * quantity (sold by weight), trade receipts (marked by the POS or more than 15 products).
   */
  refunds: number;
  voids: number;
  decimalLines: number;
  tradeReceipts: number;
  /** Retail: POS products the shop's catalogue did not have, added by this import without a stock link. */
  newProducts: string[];
  /** The days the file covers, first to last sale day; null when no row had a date. */
  covers: { from: string; to: string } | null;
  /** The import's record (Undo, the Owner's list); null when nothing was imported (`dryRun`, or no dated row). */
  importId: number | null;
}

/** Where an import came from: the Owner's screen, the POS computer's upload-only link, setup, or a connected POS. */
export type ImportSource = "owner" | "upload_link" | "setup" | "pos";

export interface ImportOptions {
  /** When the import happens (ISO with offset); default the database's clock. The 24-hour Undo counts from it. */
  at?: string;
  source?: ImportSource;
  /** The upload-only link it came through. */
  linkId?: number;
  /** Read and check everything, then write nothing: the preview's counts are exactly what the import would write. */
  dryRun?: boolean;
}

/** One import as the Owner's home page lists it. */
export interface PosImportRecord {
  id: number;
  at: string;
  source: ImportSource;
  covers: { from: string; to: string };
  receipts: number;
  lines: number;
  refunds: number;
  voids: number;
  newProducts: number;
  /** Until when Undo works (24 hours after the import); null once undone. */
  undoUntil: string | null;
  undoneAt: string | null;
}

/** One of the columns the import reads. `line_total` may stand in for `unit_price` (it is divided by the quantity). */
/** `note`: the POS note or remark of the receipt; an online order is found by its number there (ticket real-shop/11). */
export type PosColumn = "receipt_id" | "sold_at" | "time" | "product" | "quantity" | "unit_price" | "line_total" | "customer_type" | "refund_of" | "note";

/**
 * How one shop's POS writes its export, set once per shop (review round 5, I-6). Without it the
 * export must use this module's own column names and ISO times.
 */
export interface PosFormat {
  /** Our column → the POS's header for it (case does not matter). `time`: a separate time-of-day column joined to `sold_at`. */
  columns?: Partial<Record<PosColumn, string>>;
  /**
   * "iso" (default): 2026-12-02T09:15:00+08:00. "dmy": 02/12/2026 09:15, also 02/12/26 and 3:15 PM (bakery time).
   * "mdy": the same with the month first, 12/02/2026 (some POS write US dates).
   */
  dates?: "iso" | "dmy" | "mdy";
}

/** "RM1,234.50" → "1234.50", "-RM12.00" → "-12.00"; anything that does not look like an amount is left for rowProblem to report. */
function amount(text: string): string {
  const sign = /^\s*-/.test(text) ? "-" : "";
  const bare = text.trim().replace(/^-\s*/, "").replace(/^rm\s*/i, "");
  return sign + (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(bare) ? bare.replace(/,/g, "") : bare);
}

/** 02/12/2026 09:15[:30], 02/12/26 3:15 PM → 2026-12-02T15:15:00 (no offset: bakery time). `monthFirst`: 12/02/2026. */
function dmyTime(text: string, monthFirst = false): string {
  const m = text.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return text;
  const [, first, second, y, h, mi, sec, half] = m;
  const [d, mo] = monthFirst ? [second, first] : [first, second];
  let hour = Number(h);
  if (half) {
    if (hour < 1 || hour > 12) return text;
    hour = (hour % 12) + (half.toLowerCase() === "pm" ? 12 : 0);
  }
  const year = y!.length === 2 ? `20${y}` : y;
  return `${year}-${mo!.padStart(2, "0")}-${d!.padStart(2, "0")}T${String(hour).padStart(2, "0")}:${mi}:${sec ?? "00"}`;
}

/** How a product name is compared: case and runs of spaces do not matter ("Kaya  roll" is Kaya roll). */
const productKey = (name: string) => name.trim().replace(/\s+/g, " ").toLowerCase();

/** The shop's rows in this module's own columns, or the columns the file is missing. */
function inOurColumns(header: string[], rows: { line: number; values: Record<string, string> }[], format: PosFormat) {
  const name = (c: PosColumn) => (format.columns?.[c] ?? c).trim().toLowerCase();
  const has = (c: PosColumn) => header.includes(name(c));
  const missing = (["receipt_id", "sold_at", "product", "quantity"] as const).filter((c) => !has(c)).map((c) => format.columns?.[c] ?? c);
  if (!has("unit_price") && !has("line_total")) missing.push("unit_price (or line_total)");
  if (missing.length) return { missing };
  return {
    rows: rows.map(({ line, values }) => {
      // "2.00" is how many POS and Excel exports write 2; "1.50" is still not a whole roll (round 6, I-9).
      const quantity = (values[name("quantity")] ?? "").trim().replace(/^(\d+)\.0+$/, "$1");
      const total = has("unit_price") ? null : amount(values[name("line_total")] ?? "");
      // A line total over a quantity is a unit price; a refund's total is negative like its quantity.
      const unitPrice = has("unit_price")
        ? amount(values[name("unit_price")] ?? "")
        : /^-?\d+(\.\d+)?$/.test(quantity) && Number(quantity) !== 0 && /^-?\d+(\.\d+)?$/.test(total!) && Math.sign(Number(total)) * Math.sign(Number(quantity)) >= 0
          ? String(Math.round((Math.abs(Number(total)) / Math.abs(Number(quantity))) * 100) / 100)
          : (total ?? "");
      const soldAt = has("time") ? `${(values[name("sold_at")] ?? "").trim()} ${(values[name("time")] ?? "").trim()}` : (values[name("sold_at")] ?? "");
      return {
        line,
        values: {
          receipt_id: values[name("receipt_id")] ?? "",
          sold_at: format.dates === "dmy" || format.dates === "mdy" ? dmyTime(soldAt, format.dates === "mdy") : soldAt,
          product: values[name("product")] ?? "",
          quantity,
          unit_price: unitPrice,
          customer_type: has("customer_type") ? (values[name("customer_type")] ?? "") : "",
          refund_of: has("refund_of") ? (values[name("refund_of")] ?? "").trim() : "",
          note: has("note") ? (values[name("note")] ?? "").trim().slice(0, 200) : "",
        },
      };
    }),
  };
}
/** More than this on one line is a typo or a broken export, not a sale (and would overflow the database). */
const MAX_QUANTITY = 100_000;
const MAX_PRICE = 1_000_000;

/** A calendar date that exists: 2026-02-30 parses in JavaScript but not in Postgres. */
function realDate(text: string): boolean {
  const [y, m, d] = text.split("-").map(Number);
  const date = new Date(Date.UTC(y!, m! - 1, d!));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m! - 1 && date.getUTCDate() === d;
}

/**
 * The bakery's day of a POS time. A time without an offset is already bakery time; one with an
 * offset (or Z) is converted. Many POS number receipts from 1 again each day, so a receipt is its
 * number on its day (review round 4, I2).
 */
function bakeryDay(soldAt: string): string {
  if (!/(z|[+-]\d{2}(:?\d{2})?)$/i.test(soldAt.trim())) return soldAt.slice(0, 10);
  return new Intl.DateTimeFormat("en-CA", { timeZone: BAKERY_TIME_ZONE }).format(new Date(soldAt));
}
const receiptKey = (posId: string, day: string) => `${posId}|${day}`;

/** Why one POS row cannot be counted as a sale, or null when it can. */
function rowProblem(row: Record<string, string>): string | null {
  const quantity = Number(row.quantity);
  // Digits only: Number("1e3") is 1000, which no cashier typed (review round 5, I-6).
  if (!(/^\d+$/.test(row.quantity ?? "") && quantity > 0)) return `quantity ${row.quantity} is not a whole number above 0 (a refund?)`;
  if (quantity > MAX_QUANTITY) return `quantity ${row.quantity} is more than ${MAX_QUANTITY}`;
  const price = Number(row.unit_price);
  if (row.unit_price === "" || !(Number.isFinite(price) && price >= 0 && price <= MAX_PRICE)) return `unit_price "${row.unit_price}" is not a price`;
  const soldAt = row.sold_at ?? "";
  if (!/^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(soldAt) || Number.isNaN(Date.parse(soldAt)) || !realDate(soldAt.slice(0, 10))) {
    return `sold_at "${row.sold_at}" is not a date and time like 2026-12-02T09:15:00+08:00`;
  }
  return null;
}

/**
 * Retail rows (ticket real-shop/09): a quantity may have up to 3 decimals (0.5 kg) and may be negative (a
 * refund, or a void cancelling a line on the same receipt). Exponents and zero are still refused.
 */
function retailRowProblem(row: Record<string, string>): string | null {
  const text = row.quantity ?? "";
  const quantity = Number(text);
  if (!/^-?\d+(\.\d+)?$/.test(text)) return `quantity ${text} is not a number of units (like 2, 0.5 or -1)`;
  if (quantity === 0) return `quantity ${text} is 0`;
  if (!/^-?\d+(\.\d{1,3})?$/.test(text)) return `quantity ${text} has more than 3 decimals`;
  if (Math.abs(quantity) > MAX_QUANTITY) return `quantity ${text} is more than ${MAX_QUANTITY}`;
  return rowProblem({ ...row, quantity: "1" });
}

/** Why a row was skipped, by kind (the Owner's preview groups them): the reasons above, written by this module. */
export type SkipKind = "total_line" | "no_receipt" | "held_with_receipt" | "quantity" | "price" | "date" | "other";
export function skipKind(reason: string): SkipKind {
  if (reason.startsWith("no product on this row")) return "total_line";
  if (reason.startsWith("no receipt number")) return "no_receipt";
  if (/^receipt .* has a row that cannot be counted/.test(reason)) return "held_with_receipt";
  if (reason.startsWith("quantity")) return "quantity";
  if (reason.startsWith("unit_price")) return "price";
  if (reason.startsWith("sold_at")) return "date";
  return "other";
}

/** A POS customer type that marks a trade (wholesale) customer. */
const TRADE = /^(trade|wholesale|borong|b2b|批发)$/i;
/** More distinct products than this on one receipt is a trade receipt when the POS does not mark it (spec). */
export const TRADE_LINES = 15;

export interface ProductDaySummary {
  product: string;
  sold: number;
  revenue: number;
  /** What was baked (the confirmed Bake Plan); null when the day's production is not confirmed. */
  produced: number | null;
  left: number | null;
  /** "HH:MM" local time of the sale that emptied the tray; null when it did not sell out. */
  soldOutAt: string | null;
}

export interface DaySummary {
  date: string;
  units: number;
  revenue: number;
  /** Best seller first. */
  products: ProductDaySummary[];
}

/** A day in units only: what Staff may see (grilling-log Q28). */
export interface DayCounts {
  date: string;
  units: number;
  /** Best seller first. */
  products: Omit<ProductDaySummary, "revenue">[];
}

/** One product on one day: what was baked and every sale, `minute` = minutes after local midnight. */
export interface ProductHistoryDay {
  product: string;
  category: string | null;
  date: string;
  produced: number | null;
  /**
   * True when `produced` is the Owner's usual daily amount: the day is before the product's first
   * Bake Plan, so nothing was recorded (grilling-log Q29).
   */
  producedIsEstimate: boolean;
  sales: { minute: number; quantity: number }[];
}

export interface ReceiptView {
  id: string;
  date: string;
  minute: number;
  /**
   * What the customer took home, per product: refunds named against this receipt are taken off, voids were
   * never stored, and a product with nothing left is not listed. A refund-only receipt is not listed at all.
   */
  lines: { product: string; quantity: number }[];
  /** A trade (wholesale) receipt: basket mining keeps these apart from home bakers' (spec). */
  trade: boolean;
  /**
   * Products rung up on this receipt only at RM 0.00: the parts under the shop's own POS bundle line, or a
   * free gift. Not the customer's own choice, so basket mining leaves them out (ticket real-shop/10). Read
   * for the Owner only (Staff cannot see prices): empty for Staff.
   */
  free: string[];
}

export interface Sales {
  /** `format`: how this shop's POS writes its export (column names, date order); default is this module's own columns. */
  importPosCsv(csv: string, format?: PosFormat, options?: ImportOptions): Promise<ImportResult>;
  /** Owner only. The imports since `since` (ISO time), newest first. */
  imports(since: string): Promise<PosImportRecord[]>;
  /**
   * Owner only. Takes an import back within 24 hours of it (`now`): its receipts, lines and stock movements,
   * and the products it added that nothing else uses. Refused when it is older, already undone, or a later
   * import added lines to its receipts.
   */
  undoImport(importId: number, now: string): Promise<{ receipts: number; lines: number; products: number }>;
  /**
   * Takes receipts out again: cancelled in the POS after they came in (design 40: "A receipt changed or
   * cancelled in Loyverse is changed here too"). A receipt is its number on its day; its lines and the stock
   * they moved go with it. Owner only. Returns how many receipts and lines were removed.
   */
  removeReceipts(receipts: { posId: string; day: string }[]): Promise<{ receipts: number; lines: number }>;
  /** Owner only: the day with revenue. */
  daySummary(date: string): Promise<DaySummary>;
  /** The day in units: sold, left and Sell-out time per product. Staff may read it. */
  dayCounts(date: string): Promise<DayCounts>;
  /** Local dates between `from` and `to` (inclusive) that have at least one imported Sales Receipt. */
  datesWithSales(range: { from: string; to: string }): Promise<string[]>;
  /** Every product-day with sales or production between two local dates (inclusive). */
  history(range: { from: string; to: string }): Promise<ProductHistoryDay[]>;
  receipts(range: { from: string; to: string }): Promise<ReceiptView[]>;
  /** Both historical views from the same receipt-line read (the Owner's reports read them together). */
  historyWithReceipts(range: { from: string; to: string }): Promise<{ history: ProductHistoryDay[]; receipts: ReceiptView[] }>;
  /**
   * The last day the POS imports cover (ticket real-shop/08): sales after it are not known yet, so the
   * projected stock subtracts their forecast. Imports before the covered range was recorded count by
   * their last receipt. null when nothing was imported.
   */
  coveredUntil(): Promise<string | null>;
  /**
   * Owner only. Linked products' stock-out days in `range`: on or after the product's opening count,
   * no sale that day and nothing on the shelf at the end of it. The forecast leaves them out (demand
   * that day is unknown, not 0). Before the opening count there is no ledger, so no day is one.
   */
  stockOutDays(range: { from: string; to: string }): Promise<Map<string, string[]>>;
}

const money = (n: number) => Math.round(n * 100) / 100;
/** How long an import can be undone (spec "Upload-only device link"). */
export const UNDO_HOURS = 24;
/** Thrown inside the preview's transaction so that nothing it wrote is kept. */
const ROLLBACK = Symbol("preview: roll back");
const clock = (minute: number) => `${String(Math.floor(minute / 60)).padStart(2, "0")}:${String(minute % 60).padStart(2, "0")}`;
const LOCAL = `at time zone '${BAKERY_TIME_ZONE}'`;
const MINUTE = `(extract(hour from r.sold_at ${LOCAL}) * 60 + extract(minute from r.sold_at ${LOCAL}))::int`;
const DAY = `(r.sold_at ${LOCAL})::date`;

interface SoldLine {
  receipt: string;
  product: string;
  category: string | null;
  date: string;
  minute: number;
  quantity: number;
  unitPrice: number;
}

/** The sales reads the forecast and the insights use: the Owner's reports pass a cached set (screens/report-cache). */
export type SalesEvidence = Pick<Sales, "history" | "receipts" | "datesWithSales" | "coveredUntil" | "stockOutDays">;

export function salesFor(session: Session, opts: { retail?: boolean } = {}): Sales {
  // Staff may not read prices (Q28), so only revenue asks for them.
  const soldLines = (from: string, to: string, withPrice = false) =>
    session.query<SoldLine>(
      `select r.pos_receipt_id as receipt, p.name as product, p.category, ${DAY} as date, ${MINUTE} as minute,
              l.quantity, ${withPrice ? "l.unit_price" : "null"} as "unitPrice"
       from sales_lines l
       join sales_receipts r on r.id = l.receipt_id
       join products p on p.id = l.product_id
       where ${DAY} between $1 and $2 and l.quantity > 0
       order by r.sold_at, l.id`,
      [from, to],
    );

  async function buildHistory({ from, to }: { from: string; to: string }, lines: SoldLine[]): Promise<ProductHistoryDay[]> {
    const days = new Map<string, ProductHistoryDay>();
    const day = (product: string, category: string | null, date: string) => {
      const key = `${date}|${product}`;
      let d = days.get(key);
      if (!d) days.set(key, (d = { product, category, date, produced: null, producedIsEstimate: false, sales: [] }));
      return d;
    };
    if (opts.retail) {
      for (const l of lines) day(l.product, l.category, l.date).sales.push({ minute: l.minute, quantity: l.quantity });
      if (session.actor.role === "owner") await retailAvailability(days, day, { from, to });
      return [...days.values()].sort((a, b) => a.date.localeCompare(b.date) || a.product.localeCompare(b.product));
    }
    const baked = await session.query<{ product: string; category: string | null; date: string; produced: number | null }>(
      `select p.name as product, p.category, b.bake_date as date, b.actual_quantity as produced
       from bake_plans b join products p on p.id = b.product_id where b.bake_date between $1 and $2`,
      [from, to],
    );
    for (const b of baked) day(b.product, b.category, b.date).produced = b.produced;
    for (const l of lines) day(l.product, l.category, l.date).sales.push({ minute: l.minute, quantity: l.quantity });
    // Before a product's first Bake Plan nothing was recorded: the Owner's usual amount stands in.
    const usual = new Map(
      (
        await session.query<{ product: string; usual: number | null; firstPlan: string | null }>(
          `select p.name as product, p.usual_daily as usual, (select min(b.bake_date) from bake_plans b where b.product_id = p.id) as "firstPlan"
           from products p`,
        )
      ).map((p) => [p.product, p]),
    );
    for (const d of days.values()) {
      const u = usual.get(d.product);
      if (d.produced === null && u?.usual != null && (u.firstPlan === null || d.date < u.firstPlan)) {
        d.produced = u.usual;
        d.producedIsEstimate = true;
      }
    }
    return [...days.values()].sort((a, b) => a.date.localeCompare(b.date) || a.product.localeCompare(b.product));
  }

  async function history(range: { from: string; to: string }) {
    return buildHistory(range, await soldLines(range.from, range.to));
  }

  /** Receipts from their sold lines: refunds named against them taken off, trade marks and free (RM 0.00) products read. */
  async function receiptViews(lines: SoldLine[], { from, to }: { from: string; to: string }): Promise<ReceiptView[]> {
    const byId = new Map<string, ReceiptView & { quantities: Map<string, number>; paid: Set<string> }>();
    for (const l of lines) {
      let r = byId.get(receiptKey(l.receipt, l.date));
      if (!r) byId.set(receiptKey(l.receipt, l.date), (r = { id: l.receipt, date: l.date, minute: l.minute, lines: [], trade: false, free: [], quantities: new Map(), paid: new Set() }));
      r.quantities.set(l.product, Math.round(((r.quantities.get(l.product) ?? 0) + l.quantity) * 1000) / 1000);
      if (l.unitPrice === null || Number(l.unitPrice) > 0) r.paid.add(l.product);
    }
    // Trade marks and the refunds named against these receipts (refunded later, maybe after `to`).
    const extra = await session.query<{ receipt: string; date: string; trade: string | null; product: string | null; quantity: number | null }>(
      `select r.pos_receipt_id as receipt, ${DAY} as date, r.trade, p.name as product, f.quantity
       from sales_receipts r
       left join sales_lines f on f.refund_of_receipt_id = r.id
       left join products p on p.id = f.product_id
       where ${DAY} between $1 and $2 and (r.trade is not null or f.id is not null)`,
      [from, to],
    );
    for (const e of extra) {
      const r = byId.get(receiptKey(e.receipt, e.date));
      if (!r) continue;
      if (e.trade) r.trade = true;
      if (e.product && e.quantity !== null) r.quantities.set(e.product, Math.round(((r.quantities.get(e.product) ?? 0) + Number(e.quantity)) * 1000) / 1000);
    }
    const out: ReceiptView[] = [];
    for (const { quantities, paid, ...r } of byId.values()) {
      for (const [product, quantity] of quantities) {
        if (quantity <= 0) continue;
        r.lines.push({ product, quantity });
        if (!paid.has(product)) r.free.push(product);
      }
      if (r.lines.length) out.push(r);
    }
    return out;
  }

  async function retailAvailability(
    days: Map<string, ProductHistoryDay>,
    day: (product: string, category: string | null, date: string) => ProductHistoryDay,
    { from, to }: { from: string; to: string },
  ) {
    const snapshots = await session.query<{ product: string; category: string | null; date: string; available: number }>(
      `select p.name as product, p.category, a.day as date, a.available
       from retail_availability a join products p on p.id = a.product_id
       where a.day between $1 and $2`, [from, to],
    );
    for (const s of snapshots) day(s.product, s.category, s.date).produced = s.available;

    // After the opening count the ledger supplies availability for ordinary sales days.
    // Only infer a sell-out when the day's final movement was a sale and sellable stock
    // reached exactly zero. Oversold or ambiguous ledgers are left without evidence.
    const covered = await session.query<{ product: string; item: string; date: string; lastKind: string; onHand: number }>(
      `select p.name as product, i.name as item, dates.day as date,
              (array_agg(m.kind order by m.occurred_at desc, m.id desc))[1] as "lastKind",
              sum(m.quantity) as "onHand"
       from (select distinct l.product_id, ${DAY} as day from sales_lines l
             join sales_receipts r on r.id = l.receipt_id where ${DAY} between $1 and $2) dates
       join products p on p.id = dates.product_id and dates.day >= p.stock_started_on
       join ingredients i on i.id = p.stock_item_id
       join stock_movements m on m.ingredient_id = i.id and (m.occurred_at ${LOCAL})::date <= dates.day
       group by p.name, i.name, dates.day`, [from, to],
    );
    const lotStock = new Map<string, Awaited<ReturnType<ReturnType<typeof stockFor>["lots"]>>>();
    for (const ending of covered) {
      const d = days.get(`${ending.date}|${ending.product}`);
      if (!d || d.produced !== null || ending.onHand < 0) continue;
      let lots = lotStock.get(ending.date);
      if (!lots) {
        lots = await stockFor(session).lots(ending.date);
        lotStock.set(ending.date, lots);
      }
      const left = lots.filter((l) => l.ingredient === ending.item && (l.expiryDate === null || l.expiryDate >= ending.date))
        .reduce((total, l) => total + l.remaining, 0);
      if (left > 0 || (ending.onHand === 0 && ending.lastKind === "sold")) {
        d.produced = d.sales.reduce((total, s) => total + s.quantity, 0) + left;
      }
    }
  }

  async function dayCounts(date: string): Promise<DayCounts> {
    const products = (await history({ from: date, to: date }))
      .map((d) => {
        const sold = d.sales.reduce((n, s) => n + s.quantity, 0);
        const emptiedAt = soldOutAt(d);
        return {
          product: d.product,
          sold,
          produced: d.produced,
          left: d.produced === null ? null : Math.max(0, d.produced - sold),
          soldOutAt: emptiedAt === null ? null : clock(emptiedAt),
        };
      })
      .sort((a, b) => b.sold - a.sold || a.product.localeCompare(b.product));
    return { date, units: products.reduce((n, p) => n + p.sold, 0), products };
  }

  return {
    history,

    async datesWithSales({ from, to }) {
      return (
        await session.query<{ date: string }>(
          `select distinct ${DAY} as date from sales_receipts r where ${DAY} between $1 and $2 order by 1`,
          [from, to],
        )
      ).map((r) => r.date);
    },

    async importPosCsv(csv, format = {}, options = {}) {
      const retail = Boolean(opts.retail);
      const parsed = parseCsv(csv);
      const mapped = inOurColumns(parsed.header, parsed.rows, format);
      if (mapped.missing) throw new Error(`The POS export is missing the columns ${mapped.missing.join(", ")}`);
      // A sale after tomorrow (the shop's day of the import) is a wrong POS clock: counting it would move
      // "sales up to" into the future and the buy list would order less (build review r3, important 4).
      const latest = new Date(Date.parse(`${bakeryDay(options.at ?? new Date().toISOString())}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
      const future = (row: Record<string, string>) => {
        const soldAt = row.sold_at ?? "";
        return bakeryDay(soldAt) > latest ? `sold_at "${soldAt}" is after tomorrow (${latest}): is the POS clock right?` : null;
      };
      const problem = (row: Record<string, string>) => (retail ? retailRowProblem : rowProblem)(row) ?? future(row);
      // A row the bakery cannot count is skipped and reported; it never fails the whole export.
      const skipped: ImportResult["skipped"] = [];
      const bakeryProducts = new Set((await session.query<{ name: string }>(`select name from products`)).map((p) => productKey(p.name)));
      // Exports grouped by receipt write its number (and time) on the first row only: the rows below
      // belong to it. A row with no product is a total line (review round 7, I-2).
      const rows: typeof mapped.rows = [];
      let above: { receipt_id: string; sold_at: string; customer_type: string } | null = null;
      for (const { line, values } of mapped.rows) {
        if (!values.product?.trim()) {
          skipped.push({ line, reason: "no product on this row (a total or summary line?)" });
          continue;
        }
        const row = { ...values };
        if (!row.receipt_id && above) {
          row.receipt_id = above.receipt_id;
          if (!row.sold_at?.trim()) row.sold_at = above.sold_at;
          if (!row.customer_type?.trim()) row.customer_type = above.customer_type;
        }
        if (row.receipt_id) above = { receipt_id: row.receipt_id, sold_at: row.sold_at ?? "", customer_type: row.customer_type ?? "" };
        rows.push({ line, values: row });
      }
      // Retail (ticket real-shop/09): every POS product is the shop's; one it has not seen is added to the
      // catalogue (no stock link). The bakery lists lines that are not its products (a discount, drinks)
      // as unknown, and they never hold a receipt back: the bread on it still counts (round 7, I-3).
      const notOurs = new Set<string>();
      const ours = (row: Record<string, string>) => {
        if (retail || bakeryProducts.has(productKey(row.product ?? ""))) return true;
        notOurs.add((row.product ?? "").trim());
        return false;
      };
      // A receipt is taken whole or not at all: half of it would be counted as a duplicate when the
      // fixed export comes in, and its other rows would be lost (review round 2, R11).
      const badRow = new Map<string, number>();
      for (const { line, values: row } of rows) {
        // A bad row has no trustworthy day, so it holds back every receipt with its number in this file.
        if (row.receipt_id && !badRow.has(row.receipt_id) && (retail || bakeryProducts.has(productKey(row.product ?? ""))) && problem(row)) {
          badRow.set(row.receipt_id, line);
        }
      }
      type FileLine = { product: string; quantity: number; unitPrice: number; refundOf: string };
      const byReceipt = new Map<string, { posId: string; day: string; soldAt: string; marked: boolean; note: string; lines: FileLine[] }>();
      const productNames = new Map<string, { name: string; price: number }>();
      for (const { line, values: row } of rows) {
        const id = row.receipt_id;
        if (!id) {
          skipped.push({ line, reason: "no receipt number on this row or above it" });
          continue;
        }
        if (!ours(row)) continue;
        const why = problem(row);
        if (why) {
          skipped.push({ line, reason: why });
          continue;
        }
        if (badRow.has(id)) {
          skipped.push({ line, reason: `receipt ${id} has a row that cannot be counted (line ${badRow.get(id)}): import it again once that row is fixed` });
          continue;
        }
        const day = bakeryDay(row.sold_at!);
        const key = receiptKey(id, day);
        const receipt = byReceipt.get(key) ?? { posId: id, day, soldAt: row.sold_at!, marked: false, note: "", lines: [] };
        if (!receipt.note && row.note) receipt.note = row.note;
        const product = (row.product ?? "").trim().replace(/\s+/g, " ");
        receipt.lines.push({ product, quantity: Number(row.quantity), unitPrice: Number(row.unit_price), refundOf: row.refund_of ?? "" });
        if (TRADE.test((row.customer_type ?? "").trim())) receipt.marked = true;
        byReceipt.set(key, receipt);
        if (Number(row.quantity) > 0 || !productNames.has(productKey(product))) productNames.set(productKey(product), { name: product, price: Number(row.unit_price) });
      }

      // Retail: a void cancels its line on the same receipt (the nearest earlier sale of that product,
      // same quantity first); neither is stored. What stays negative is a refund.
      let voids = 0;
      if (retail) {
        for (const receipt of byReceipt.values()) {
          const kept: (FileLine | null)[] = [...receipt.lines];
          kept.forEach((l, i) => {
            if (!l || l.quantity >= 0 || l.refundOf) return;
            const before = kept.slice(0, i).map((x, j) => ({ x, j })).filter(({ x }) => x && x.product === l.product && x.quantity > 0).reverse();
            const match = before.find(({ x }) => x!.quantity === -l.quantity) ?? before.find(({ x }) => x!.quantity > -l.quantity);
            if (!match) return;
            voids++;
            const left = Math.round((match.x!.quantity + l.quantity) * 1000) / 1000;
            kept[match.j] = left > 0 ? { ...match.x!, quantity: left } : null;
            kept[i] = null;
          });
          receipt.lines = kept.filter((l): l is FileLine => l !== null);
        }
      }

      const covered = rows.flatMap(({ values: row }) => {
        const soldAt = row.sold_at ?? "";
        return /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}/.test(soldAt) && !Number.isNaN(Date.parse(soldAt)) && realDate(soldAt.slice(0, 10)) && bakeryDay(soldAt) <= latest ? [bakeryDay(soldAt)] : [];
      }).sort();
      const covers = covered.length ? { from: covered[0]!, to: covered.at(-1)! } : null;

      const work = async (tx: Session): Promise<ImportResult> => {
        // Re-imports (including two tabs) must see the committed receipt's existing lines.
        await tx.query(`select pg_advisory_xact_lock(72640003)`);
        // The shop's own sales and the sample shop's never mix (ticket real-shop/18): the switch comes first.
        if (retail && !options.dryRun) await refuseMixing(tx, [...productNames.values()].map((p) => p.name));
        // The import's record first: the products it adds point to it (counts are written at the end).
        const importId = covers
          ? Number((await tx.query<{ id: number }>(
              `insert into pos_imports (covers_from, covers_to, receipts, lines, source, link_id, imported_at)
               values ($1, $2, 0, 0, $3, $4, coalesce($5::timestamptz, now())) returning id`,
              [covers.from, covers.to, options.source ?? "owner", options.linkId ?? null, options.at ?? null],
            ))[0]!.id)
          : null;
        const products = new Map(
          (await tx.query<{ id: number; name: string }>(`select id, name from products`)).map((p) => [productKey(p.name), Number(p.id)]),
        );
        const newProducts: string[] = [];
        if (retail && importId !== null) {
          const missing = [...productNames.entries()].filter(([key]) => !products.has(key) && [...byReceipt.values()].some((r) => r.lines.some((l) => productKey(l.product) === key)));
          if (missing.length) {
            const added = await tx.query<{ id: number; name: string }>(
              `insert into products (name, price, added_by_import)
               select n, p, $3 from unnest($1::text[], $2::numeric[]) as t(n, p)
               on conflict (name) do nothing returning id, name`,
              [missing.map(([, v]) => v.name), missing.map(([, v]) => Math.min(Math.max(v.price, 0), MAX_PRICE)), importId],
            );
            for (const p of added) {
              products.set(productKey(p.name), Number(p.id));
              newProducts.push(p.name);
            }
          }
        }
        // Receipts imported before, with the products they already have: a product added to the
        // bakery since then gets its lines on a later import, nothing is counted twice (round 3, I3).
        const known = new Map(
          (
            await tx.query<{ posId: string; day: string; id: number; products: number[]; quantities: number[] }>(
              `select r.pos_receipt_id as "posId", (r.sold_at at time zone '${BAKERY_TIME_ZONE}')::date as day, r.id,
                      coalesce(array_agg(l.product_id) filter (where l.product_id is not null), '{}') as products,
                      coalesce(array_agg(l.quantity) filter (where l.product_id is not null), '{}') as quantities
               from sales_receipts r left join sales_lines l on l.receipt_id = r.id
               where r.pos_receipt_id = any($1::text[]) group by r.id`,
              [[...new Set([...byReceipt.values()].map((r) => r.posId))]],
            )
          ).map((r) => {
            const quantity = new Map<number, number>();
            r.products.forEach((p, i) => quantity.set(Number(p), Math.round(((quantity.get(Number(p)) ?? 0) + Number(r.quantities[i])) * 1000) / 1000));
            return [receiptKey(r.posId, r.day), { id: Number(r.id), products: new Set(r.products.map(Number)), quantity }];
          }),
        );

        const unknown = new Set<string>();
        let duplicates = 0;
        const changed = new Set<string>();
        type Line = { productId: number; quantity: number; unitPrice: number; refundOf: string; day: string };
        const fresh: { posId: string; day: string; soldAt: string; trade: "marked" | "lines" | null; note: string | null; lines: Line[] }[] = [];
        const completed: (Line & { receiptId: number })[] = [];
        for (const [key, receipt] of byReceipt) {
          const lines = receipt.lines.flatMap((l) => {
            const productId = products.get(productKey(l.product));
            if (productId === undefined) unknown.add(l.product);
            return productId === undefined ? [] : [{ productId, quantity: l.quantity, unitPrice: l.unitPrice, refundOf: l.refundOf, day: receipt.day }];
          });
          const before = known.get(key);
          if (before) {
            duplicates++;
            const inFile = new Map<number, number>();
            for (const l of lines) inFile.set(l.productId, Math.round(((inFile.get(l.productId) ?? 0) + l.quantity) * 1000) / 1000);
            if ([...inFile].some(([p, q]) => before.products.has(p) && before.quantity.get(p) !== q)) changed.add(receipt.posId);
            for (const l of lines) if (!before.products.has(l.productId)) completed.push({ ...l, receiptId: before.id });
            continue;
          }
          const distinct = new Set(lines.filter((l) => l.quantity > 0).map((l) => l.productId)).size;
          const trade = !retail ? null : receipt.marked ? "marked" : distinct > TRADE_LINES ? "lines" : null;
          if (lines.length) fresh.push({ posId: receipt.posId, day: receipt.day, soldAt: receipt.soldAt, trade, note: receipt.note || null, lines });
        }

        // Whole export in a few statements: a real POS export is thousands of receipts.
        const inserted = await tx.query<{ id: number; posId: string; day: string }>(
          `insert into sales_receipts (pos_receipt_id, sold_at, trade, import_id, note)
           select r, s, t, $4, n from unnest($1::text[], $2::timestamptz[], $3::text[], $5::text[]) as x(r, s, t, n)
           returning id, pos_receipt_id as "posId", (sold_at at time zone '${BAKERY_TIME_ZONE}')::date as day`,
          [fresh.map((r) => r.posId), fresh.map((r) => r.soldAt), fresh.map((r) => r.trade), importId, fresh.map((r) => r.note)],
        );
        const receiptId = new Map(inserted.map((r) => [receiptKey(r.posId, r.day), Number(r.id)]));
        const lines = [...fresh.flatMap((r) => r.lines.map((l) => ({ ...l, receiptId: receiptId.get(receiptKey(r.posId, r.day))! }))), ...completed];
        // The receipt a refund gives back: the latest with that number on or before the refund's day.
        const refundOf = new Map<string, number>();
        const asked = [...new Set(lines.filter((l) => l.quantity < 0 && l.refundOf).map((l) => l.refundOf))];
        if (asked.length) {
          for (const r of await tx.query<{ posId: string; day: string; id: number }>(
            `select pos_receipt_id as "posId", (sold_at at time zone '${BAKERY_TIME_ZONE}')::date as day, id
             from sales_receipts where pos_receipt_id = any($1::text[])`, [asked],
          )) refundOf.set(`${r.posId}|${r.day}`, Number(r.id));
        }
        const originalOf = (l: Line) => {
          if (l.quantity >= 0 || !l.refundOf) return null;
          const days = [...refundOf.keys()].filter((k) => k.startsWith(`${l.refundOf}|`) && k.slice(l.refundOf.length + 1) <= l.day).sort();
          return days.length ? refundOf.get(days.at(-1)!)! : null;
        };
        // Retail (Q37): what the till sold left the shelf, one `sold` movement per new line, from the
        // product's opening count on; a refund of a linked product goes back (`refunded`).
        await tx.query(
          `with new_lines as (
             insert into sales_lines (receipt_id, product_id, quantity, unit_price, refund_of_receipt_id, import_id)
             select * from unnest($1::bigint[], $2::bigint[], $3::numeric[], $4::numeric[], $5::bigint[], $6::bigint[])
             returning id, receipt_id, product_id, quantity
           )
           insert into stock_movements (ingredient_id, quantity, kind, occurred_at, sale_line_id)
           select p.stock_item_id, -l.quantity, case when l.quantity > 0 then 'sold' else 'refunded' end, r.sold_at, l.id
           from new_lines l join products p on p.id = l.product_id
           join sales_receipts r on r.id = l.receipt_id
           where p.stock_item_id is not null and ${DAY} >= p.stock_started_on`,
          [lines.map((l) => l.receiptId), lines.map((l) => l.productId), lines.map((l) => l.quantity), lines.map((l) => l.unitPrice),
            lines.map(originalOf), lines.map(() => importId)],
        );
        // Selling more than the shelf held is recorded (the till already sold it) and flagged.
        const oversold = (
          await tx.query<{ name: string }>(
            `select p.name from products p
             where p.id = any($1::bigint[]) and p.stock_item_id is not null
               and (select coalesce(sum(m.quantity), 0) from stock_movements m where m.ingredient_id = p.stock_item_id) < 0
             order by p.name`,
            [[...new Set(lines.map((l) => l.productId))]],
          )
        ).map((r) => r.name);
        for (const name of notOurs) unknown.add(name);
        const refunds = lines.filter((l) => l.quantity < 0).length;
        if (importId !== null) {
          await tx.query(`update pos_imports set receipts = $2, lines = $3, refunds = $4, voids = $5, new_products = $6 where id = $1`,
            [importId, fresh.length, lines.length, refunds, voids, newProducts.length]);
        }
        return {
          receipts: fresh.length,
          lines: lines.length,
          duplicates,
          changedReceipts: [...changed].sort(),
          oversold,
          unknownProducts: [...unknown].sort(),
          skipped: skipped.sort((a, b) => a.line - b.line),
          refunds,
          voids,
          decimalLines: lines.filter((l) => !Number.isInteger(l.quantity)).length,
          tradeReceipts: fresh.filter((r) => r.trade !== null).length,
          newProducts: newProducts.sort(),
          covers,
          importId,
        };
      };

      if (!options.dryRun) return session.transaction(work);
      // The preview runs the very same import and rolls it back, so its counts are what the import writes.
      let preview: ImportResult | null = null;
      await session.transaction(async (tx) => {
        preview = { ...(await work(tx)), importId: null };
        throw ROLLBACK;
      }).catch((e: unknown) => {
        if (e !== ROLLBACK) throw e;
      });
      return preview!;
    },

    async imports(since) {
      if (session.actor.role !== "owner") throw new Error("Only the Owner sees the imports");
      const rows = await session.query<{
        id: number; at: Date; source: ImportSource; from: string; to: string; receipts: number; lines: number;
        refunds: number; voids: number; newProducts: number; undoneAt: Date | null;
      }>(
        `select id, imported_at as at, source, covers_from as "from", covers_to as "to", receipts, lines, refunds, voids,
                new_products as "newProducts", undone_at as "undoneAt"
         from pos_imports where imported_at >= $1 order by imported_at desc, id desc`, [since],
      );
      return rows.map((r) => ({
        id: Number(r.id), at: new Date(r.at).toISOString(), source: r.source, covers: { from: r.from, to: r.to },
        receipts: r.receipts, lines: r.lines, refunds: r.refunds, voids: r.voids, newProducts: r.newProducts,
        undoUntil: r.undoneAt ? null : new Date(new Date(r.at).getTime() + UNDO_HOURS * 3_600_000).toISOString(),
        undoneAt: r.undoneAt ? new Date(r.undoneAt).toISOString() : null,
      }));
    },

    async undoImport(importId, now) {
      if (session.actor.role !== "owner") throw new Error("Only the Owner can undo an import");
      if (!Number.isSafeInteger(importId) || importId <= 0) throw new Error("Unknown import");
      return session.transaction(async (tx) => {
        await tx.query(`select pg_advisory_xact_lock(72640003)`);
        const [row] = await tx.query<{ at: Date; undoneAt: Date | null }>(
          `select imported_at as at, undone_at as "undoneAt" from pos_imports where id = $1 for update`, [importId],
        );
        if (!row) throw new Error("Unknown import");
        if (row.undoneAt) throw new Error("That import was already undone");
        if (Date.parse(now) - new Date(row.at).getTime() > UNDO_HOURS * 3_600_000) throw new Error("Undo works for 24 hours after an import; this one is older");
        const [later] = await tx.query<{ n: number }>(
          `select count(*)::int as n from sales_lines l join sales_receipts r on r.id = l.receipt_id
           where r.import_id = $1 and l.import_id is distinct from $1`, [importId],
        );
        if (later!.n > 0) throw new Error("A later import added lines to this import's receipts: undo that one first");
        await tx.query(`delete from stock_movements where sale_line_id in (select id from sales_lines where import_id = $1)`, [importId]);
        const lines = await tx.query(`delete from sales_lines where import_id = $1 returning id`, [importId]);
        const receipts = await tx.query(`delete from sales_receipts where import_id = $1 returning id`, [importId]);
        // Products it added go too, unless something else uses them now (a stock link, a later sale).
        const products = await tx.query(
          `delete from products p where p.added_by_import = $1 and p.stock_item_id is null
             and not exists (select 1 from sales_lines l where l.product_id = p.id)
           returning id`, [importId],
        );
        await tx.query(`update products set added_by_import = null where added_by_import = $1`, [importId]);
        await tx.query(`update pos_imports set undone_at = $2 where id = $1`, [importId, now]);
        return { receipts: receipts.length, lines: lines.length, products: products.length };
      });
    },

    async removeReceipts(receipts) {
      if (session.actor.role !== "owner") throw new Error("Only the Owner can take receipts out");
      if (!receipts.length) return { receipts: 0, lines: 0 };
      return session.transaction(async (tx) => {
        await tx.query(`select pg_advisory_xact_lock(72640003)`);
        const ids = (await tx.query<{ id: number }>(
          `select r.id from sales_receipts r join unnest($1::text[], $2::date[]) as k(pos, day)
             on r.pos_receipt_id = k.pos and ${DAY} = k.day`,
          [receipts.map((r) => r.posId), receipts.map((r) => r.day)],
        )).map((r) => Number(r.id));
        if (!ids.length) return { receipts: 0, lines: 0 };
        await tx.query(`delete from stock_movements where sale_line_id in (select id from sales_lines where receipt_id = any($1::bigint[]))`, [ids]);
        const lines = await tx.query(`delete from sales_lines where receipt_id = any($1::bigint[]) returning id`, [ids]);
        await tx.query(`delete from sales_receipts where id = any($1::bigint[])`, [ids]);
        return { receipts: ids.length, lines: lines.length };
      });
    },

    dayCounts,

    async daySummary(date) {
      if (session.actor.role !== "owner") throw new Error("Only the Owner sees revenue");
      const revenue = new Map<string, number>();
      for (const l of await soldLines(date, date, true)) revenue.set(l.product, (revenue.get(l.product) ?? 0) + l.quantity * l.unitPrice);
      const counts = await dayCounts(date);
      const products = counts.products.map((p): ProductDaySummary => ({ ...p, revenue: money(revenue.get(p.product) ?? 0) }));
      return { date, units: counts.units, revenue: money(products.reduce((n, p) => n + p.revenue, 0)), products };
    },

    async coveredUntil() {
      const [row] = await session.query<{ day: string | null }>(
        `select greatest((select max(covers_to) from pos_imports where undone_at is null), (select max(${DAY}) from sales_receipts r)) as day`,
      );
      return row?.day ?? null;
    },

    async stockOutDays({ from, to }) {
      if (session.actor.role !== "owner") throw new Error("Only the Owner reads stock-out days");
      const rows = await session.query<{ product: string; day: string }>(
        `with linked as (select id, name, stock_item_id, stock_started_on from products where stock_item_id is not null),
              days as (select d::date as day from generate_series($1::date, $2::date, interval '1 day') d),
              opening as (select l.id, coalesce(sum(m.quantity), 0) as quantity from linked l
                          left join stock_movements m on m.ingredient_id = l.stock_item_id and (m.occurred_at ${LOCAL})::date < $1
                          group by l.id),
              moved as (select l.id, (m.occurred_at ${LOCAL})::date as day, sum(m.quantity) as quantity from linked l
                        join stock_movements m on m.ingredient_id = l.stock_item_id and (m.occurred_at ${LOCAL})::date between $1 and $2
                        group by 1, 2),
              balance as (select l.id, l.name, l.stock_started_on, days.day,
                                 o.quantity + sum(coalesce(moved.quantity, 0)) over (partition by l.id order by days.day) as left_at_close
                          from linked l cross join days join opening o on o.id = l.id
                          left join moved on moved.id = l.id and moved.day = days.day),
              sold as (select distinct l.product_id, ${DAY} as day from sales_lines l join sales_receipts r on r.id = l.receipt_id
                       where ${DAY} between $1 and $2)
         select b.name as product, b.day from balance b
         where b.day >= b.stock_started_on and b.left_at_close <= 0
           and not exists (select 1 from sold where sold.product_id = b.id and sold.day = b.day)
         order by 1, 2`,
        [from, to],
      );
      const out = new Map<string, string[]>();
      for (const r of rows) out.set(r.product, [...(out.get(r.product) ?? []), r.day]);
      return out;
    },

    async receipts({ from, to }) {
      return receiptViews(await soldLines(from, to, session.actor.role === "owner"), { from, to });
    },
    async historyWithReceipts(range) {
      // One priced read for both: the Owner's reports ask for history and baskets over the same window.
      const lines = await soldLines(range.from, range.to, session.actor.role === "owner");
      const [history, receipts] = await Promise.all([buildHistory(range, lines), receiptViews(lines, range)]);
      return { history, receipts };
    },
  };
}
