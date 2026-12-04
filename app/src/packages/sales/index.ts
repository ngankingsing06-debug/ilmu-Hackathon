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
import { stockFor } from "../stock/index.js";
import { parseCsv } from "./lib/csv.js";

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
  /** Product names in the file that the bakery does not have; their lines were not imported (import again once added). */
  unknownProducts: string[];
  /** Rows not imported (a refund, a weighed sale, a date the bakery cannot place), by line in the file. */
  skipped: { line: number; reason: string }[];
}

/** One of the columns the import reads. `line_total` may stand in for `unit_price` (it is divided by the quantity). */
export type PosColumn = "receipt_id" | "sold_at" | "time" | "product" | "quantity" | "unit_price" | "line_total";

/**
 * How one shop's POS writes its export, set once per shop (review round 5, I-6). Without it the
 * export must use this module's own column names and ISO times.
 */
export interface PosFormat {
  /** Our column → the POS's header for it (case does not matter). `time`: a separate time-of-day column joined to `sold_at`. */
  columns?: Partial<Record<PosColumn, string>>;
  /** "iso" (default): 2026-12-02T09:15:00+08:00. "dmy": 02/12/2026 09:15, also 02/12/26 and 3:15 PM (bakery time). */
  dates?: "iso" | "dmy";
}

/** "RM1,234.50" → "1234.50"; anything that does not look like an amount is left for rowProblem to report. */
function amount(text: string): string {
  const bare = text.trim().replace(/^rm\s*/i, "");
  return /^\d{1,3}(,\d{3})+(\.\d+)?$/.test(bare) ? bare.replace(/,/g, "") : bare;
}

/** 02/12/2026 09:15[:30], 02/12/26 3:15 PM → 2026-12-02T15:15:00 (no offset: bakery time). */
function dmyTime(text: string): string {
  const m = text.trim().match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})[ T]+(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(am|pm)?$/i);
  if (!m) return text;
  const [, d, mo, y, h, mi, sec, half] = m;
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
      const unitPrice = has("unit_price")
        ? amount(values[name("unit_price")] ?? "")
        : /^\d+$/.test(quantity) && Number(quantity) > 0 && /^\d+(\.\d+)?$/.test(total!)
          ? String(Math.round((Number(total) / Number(quantity)) * 100) / 100)
          : (total ?? "");
      const soldAt = has("time") ? `${(values[name("sold_at")] ?? "").trim()} ${(values[name("time")] ?? "").trim()}` : (values[name("sold_at")] ?? "");
      return {
        line,
        values: {
          receipt_id: values[name("receipt_id")] ?? "",
          sold_at: format.dates === "dmy" ? dmyTime(soldAt) : soldAt,
          product: values[name("product")] ?? "",
          quantity,
          unit_price: unitPrice,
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
  lines: { product: string; quantity: number }[];
}

export interface Sales {
  /** `format`: how this shop's POS writes its export (column names, date order); default is this module's own columns. */
  importPosCsv(csv: string, format?: PosFormat): Promise<ImportResult>;
  /** Owner only: the day with revenue. */
  daySummary(date: string): Promise<DaySummary>;
  /** The day in units: sold, left and Sell-out time per product. Staff may read it. */
  dayCounts(date: string): Promise<DayCounts>;
  /** Local dates between `from` and `to` (inclusive) that have at least one imported Sales Receipt. */
  datesWithSales(range: { from: string; to: string }): Promise<string[]>;
  /** Every product-day with sales or production between two local dates (inclusive). */
  history(range: { from: string; to: string }): Promise<ProductHistoryDay[]>;
  receipts(range: { from: string; to: string }): Promise<ReceiptView[]>;
  /** Both historical views from the same receipt-line read. */
  historyWithReceipts(range: { from: string; to: string }): Promise<{ history: ProductHistoryDay[]; receipts: ReceiptView[] }>;
}

const money = (n: number) => Math.round(n * 100) / 100;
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

export type SalesEvidence = Pick<Sales, "history" | "receipts" | "datesWithSales">;

function receiptViews(lines: SoldLine[]): ReceiptView[] {
  const byId = new Map<string, ReceiptView>();
  for (const l of lines) {
    const key = receiptKey(l.receipt, l.date);
    let r = byId.get(key);
    if (!r) byId.set(key, (r = { id: l.receipt, date: l.date, minute: l.minute, lines: [] }));
    r.lines.push({ product: l.product, quantity: l.quantity });
  }
  return [...byId.values()];
}

export function salesFor(session: Session, options: { retail?: boolean } = {}): Sales {
  // Staff may not read prices (Q28), so only revenue asks for them.
  const soldLines = (from: string, to: string, withPrice = false) =>
    session.query<SoldLine>(
      `select r.pos_receipt_id as receipt, p.name as product, p.category, ${DAY} as date, ${MINUTE} as minute,
              l.quantity, ${withPrice ? "l.unit_price" : "null"} as "unitPrice"
       from sales_lines l
       join sales_receipts r on r.id = l.receipt_id
       join products p on p.id = l.product_id
       where ${DAY} between $1 and $2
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
    if (options.retail) {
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

    async importPosCsv(csv, format = {}) {
      const parsed = parseCsv(csv);
      const mapped = inOurColumns(parsed.header, parsed.rows, format);
      if (mapped.missing) throw new Error(`The POS export is missing the columns ${mapped.missing.join(", ")}`);
      // A row the bakery cannot count is skipped and reported; it never fails the whole export.
      const skipped: ImportResult["skipped"] = [];
      const bakeryProducts = new Set((await session.query<{ name: string }>(`select name from products`)).map((p) => productKey(p.name)));
      // Exports grouped by receipt write its number (and time) on the first row only: the rows below
      // belong to it. A row with no product is a total line (review round 7, I-2).
      const rows: typeof mapped.rows = [];
      let above: { receipt_id: string; sold_at: string } | null = null;
      for (const { line, values } of mapped.rows) {
        if (!values.product?.trim()) {
          skipped.push({ line, reason: "no product on this row (a total or summary line?)" });
          continue;
        }
        const row = { ...values };
        if (!row.receipt_id && above) {
          row.receipt_id = above.receipt_id;
          if (!row.sold_at?.trim()) row.sold_at = above.sold_at;
        }
        if (row.receipt_id) above = { receipt_id: row.receipt_id, sold_at: row.sold_at ?? "" };
        rows.push({ line, values: row });
      }
      // Lines that are not the bakery's products (a discount, a service charge, rounding, drinks) are
      // listed as unknown and never hold a receipt back: the bread on it still counts (round 7, I-3).
      const notOurs = new Set<string>();
      const ours = (row: Record<string, string>) => {
        if (bakeryProducts.has(productKey(row.product ?? ""))) return true;
        notOurs.add((row.product ?? "").trim());
        return false;
      };
      // A receipt is taken whole or not at all: half of it would be counted as a duplicate when the
      // fixed export comes in, and its other rows would be lost (review round 2, R11).
      const badRow = new Map<string, number>();
      for (const { line, values: row } of rows) {
        // A bad row has no trustworthy day, so it holds back every receipt with its number in this file.
        if (row.receipt_id && !badRow.has(row.receipt_id) && bakeryProducts.has(productKey(row.product ?? "")) && rowProblem(row)) {
          badRow.set(row.receipt_id, line);
        }
      }
      const byReceipt = new Map<string, { posId: string; day: string; soldAt: string; lines: { product: string; quantity: number; unitPrice: number }[] }>();
      for (const { line, values: row } of rows) {
        const id = row.receipt_id;
        if (!id) {
          skipped.push({ line, reason: "no receipt number on this row or above it" });
          continue;
        }
        if (!ours(row)) continue;
        const problem = rowProblem(row);
        if (problem) {
          skipped.push({ line, reason: problem });
          continue;
        }
        if (badRow.has(id)) {
          skipped.push({ line, reason: `receipt ${id} has a row that cannot be counted (line ${badRow.get(id)}): import it again once that row is fixed` });
          continue;
        }
        const day = bakeryDay(row.sold_at!);
        const key = receiptKey(id, day);
        const receipt = byReceipt.get(key) ?? { posId: id, day, soldAt: row.sold_at!, lines: [] };
        receipt.lines.push({ product: row.product ?? "", quantity: Number(row.quantity), unitPrice: Number(row.unit_price) });
        byReceipt.set(key, receipt);
      }

      return session.transaction(async (tx) => {
        // Re-imports (including two tabs) must see the committed receipt's existing lines.
        await tx.query(`select pg_advisory_xact_lock(72640003)`);
        const products = new Map(
          (await tx.query<{ id: number; name: string }>(`select id, name from products`)).map((p) => [productKey(p.name), p.id]),
        );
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
            r.products.forEach((p, i) => quantity.set(Number(p), (quantity.get(Number(p)) ?? 0) + Number(r.quantities[i])));
            return [receiptKey(r.posId, r.day), { id: r.id, products: new Set(r.products.map(Number)), quantity }];
          }),
        );

        const unknown = new Set<string>();
        let duplicates = 0;
        const changed = new Set<string>();
        const fresh: { posId: string; day: string; soldAt: string; lines: { productId: number; quantity: number; unitPrice: number }[] }[] = [];
        const completed: { receiptId: number; productId: number; quantity: number; unitPrice: number }[] = [];
        for (const [key, receipt] of byReceipt) {
          const lines = receipt.lines.flatMap((l) => {
            const productId = products.get(productKey(l.product));
            if (productId === undefined) unknown.add(l.product);
            return productId === undefined ? [] : [{ productId, quantity: l.quantity, unitPrice: l.unitPrice }];
          });
          const before = known.get(key);
          if (before) {
            duplicates++;
            const inFile = new Map<number, number>();
            for (const l of lines) inFile.set(l.productId, (inFile.get(l.productId) ?? 0) + l.quantity);
            if ([...inFile].some(([p, q]) => before.products.has(p) && before.quantity.get(p) !== q)) changed.add(receipt.posId);
            for (const l of lines) if (!before.products.has(l.productId)) completed.push({ ...l, receiptId: before.id });
            continue;
          }
          if (lines.length) fresh.push({ posId: receipt.posId, day: receipt.day, soldAt: receipt.soldAt, lines });
        }

        // Whole export in two statements: a real POS export is thousands of receipts.
        const inserted = await tx.query<{ id: number; posId: string; day: string }>(
          `insert into sales_receipts (pos_receipt_id, sold_at)
           select * from unnest($1::text[], $2::timestamptz[])
           returning id, pos_receipt_id as "posId", (sold_at at time zone '${BAKERY_TIME_ZONE}')::date as day`,
          [fresh.map((r) => r.posId), fresh.map((r) => r.soldAt)],
        );
        const receiptId = new Map(inserted.map((r) => [receiptKey(r.posId, r.day), r.id]));
        const lines = [...fresh.flatMap((r) => r.lines.map((l) => ({ ...l, receiptId: receiptId.get(receiptKey(r.posId, r.day))! }))), ...completed];
        await tx.query(
          `with new_lines as (
             insert into sales_lines (receipt_id, product_id, quantity, unit_price)
             select * from unnest($1::bigint[], $2::bigint[], $3::int[], $4::numeric[])
             returning id, receipt_id, product_id, quantity
           )
           insert into stock_movements (ingredient_id, quantity, kind, occurred_at, sale_line_id)
           select p.stock_item_id, -l.quantity, 'sold', r.sold_at, l.id
           from new_lines l join products p on p.id = l.product_id
           join sales_receipts r on r.id = l.receipt_id
           where p.stock_item_id is not null and ${DAY} >= p.stock_started_on`,
          [lines.map((l) => l.receiptId), lines.map((l) => l.productId), lines.map((l) => l.quantity), lines.map((l) => l.unitPrice)],
        );
        for (const name of notOurs) unknown.add(name);
        return {
          receipts: fresh.length,
          lines: lines.length,
          duplicates,
          changedReceipts: [...changed].sort(),
          unknownProducts: [...unknown].sort(),
          skipped: skipped.sort((a, b) => a.line - b.line),
        };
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

    async receipts({ from, to }) {
      return receiptViews(await soldLines(from, to));
    },
    async historyWithReceipts(range) {
      const lines = await soldLines(range.from, range.to);
      return { history: await buildHistory(range, lines), receipts: receiptViews(lines) };
    },
  };
}
