import { addDays, type Bakery, type SalesEvidence } from "../../day/index.js";
import { OWNER, type Db } from "../../db/index.js";
import type { ReportPeriod } from "./report-query.js";

function remember<K, V>(entries: Map<K, V>, key: K, value: V, limit: number) {
  entries.delete(key);
  entries.set(key, value);
  if (entries.size > limit) entries.delete(entries.keys().next().value!);
  return value;
}

class ReportSnapshot {
  private readonly results = new Map<string, Promise<unknown>>();
  private readonly windows = new Map<string, Map<string, Promise<Map<string, unknown[]>>>>();

  constructor(readonly version: string) {}

  result<T>(key: string, load: () => Promise<T>): Promise<T> {
    const pending = this.results.get(key) as Promise<T> | undefined;
    const read = pending ?? Promise.resolve().then(load).catch(error => {
      if (this.results.get(key) === read) this.results.delete(key);
      throw error;
    });
    remember(this.results, key, read, 24);
    return read;
  }

  /** Reuse covered days, including known empty days, and batch only uncovered stretches. */
  async days<T extends { date: string }>(
    key: string, { from, to }: ReportPeriod, load: (period: ReportPeriod) => Promise<T[]>,
  ): Promise<T[]> {
    const days = remember(this.windows, key, this.windows.get(key) ?? new Map(), 12);
    const requested: Promise<T[]>[] = [];
    const rowsOn = (batch: Promise<Map<string, unknown[]>>, date: string) =>
      batch.then(rows => (rows.get(date) ?? []) as T[]);

    let date = from;
    while (date <= to) {
      const existing = days.get(date);
      if (existing) {
        requested.push(rowsOn(existing, date));
        date = addDays(date, 1);
        continue;
      }

      const start = date;
      do { date = addDays(date, 1); } while (date <= to && !days.has(date));
      const end = addDays(date, -1);
      const batch = load({ from: start, to: end }).then(rows => {
        const grouped = new Map<string, T[]>();
        for (const row of rows) {
          const group = grouped.get(row.date) ?? [];
          group.push(row);
          grouped.set(row.date, group);
        }
        return grouped;
      });
      void batch.catch(() => {
        for (let day = start; day <= end; day = addDays(day, 1)) {
          if (days.get(day) === batch) days.delete(day);
        }
      });
      for (let day = start; day <= end; day = addDays(day, 1)) {
        remember(days, day, batch, 1024);
        requested.push(rowsOn(batch, day));
      }
    }

    return (await Promise.all(requested)).flat();
  }
}

// The demo gives every authorized workspace its own DB. A reset replaces that DB,
// so the old cache cannot be selected by the new store or another visitor.
const snapshots = new WeakMap<Db, ReportSnapshot>();

/**
 * What the Owner's reports are computed from, as one word: the day, and the newest committed change to a report
 * input (sales and their imports, products, stock movements, purchase orders, Suppliers' prices, festive factors:
 * migration 0037). Other writes, such as the Owner's minutes beacon, keep it.
 */
export async function reportVersion(db: Db, today: string): Promise<string> {
  const [row] = await db.as(OWNER).query<{ version: string }>("select coalesce(max(id), 0)::text as version from report_input_changes");
  return `${today}:${row!.version}`;
}

/** `load`'s answer, kept until a report input changes (or the day does): Today's numbers and sell-outs. */
export async function reportResult<T>(db: Db, today: string, key: string, load: () => Promise<T>): Promise<T> {
  return reportSnapshot(db, await reportVersion(db, today)).result(key, load);
}

export function reportSnapshot(db: Db, version: string) {
  return snapshotOf(snapshots, db, version);
}

function snapshotOf(kept: WeakMap<Db, ReportSnapshot>, db: Db, version: string) {
  const cached = kept.get(db);
  if (cached?.version === version) return cached;
  const snapshot = new ReportSnapshot(version);
  kept.set(db, snapshot);
  return snapshot;
}

/**
 * What the sales reads are computed from (migration 0041): sales and their imports, products, stock items and stock
 * movements. Orders, Suppliers' prices and festive factors are no part of them: the Buy list rewriting its draft
 * orders keeps the weeks of sales Today and the forecasts read.
 */
const SALES_INPUTS = ["sales_receipts", "sales_lines", "pos_imports", "products", "ingredients", "stock_movements"];
const salesSnapshots = new WeakMap<Db, ReportSnapshot>();

/** The sales reads' snapshot: kept until a sale, an import, a product, a stock item or a stock movement changes. */
export async function salesSnapshot(db: Db, today: string) {
  // Rows noted before 0041 have no source: any of them counts. Each max is one step of the (source, id) index.
  const [row] = await db.as(OWNER).query<{ version: string }>(
    `select greatest((select max(id) from report_input_changes where source is null),
       ${SALES_INPUTS.map((_, i) => `(select max(id) from report_input_changes where source = $${i + 1})`).join(", ")}, 0)::text as version`,
    SALES_INPUTS,
  );
  return snapshotOf(salesSnapshots, db, `${today}:${row!.version}`);
}

/**
 * The sales reads of one snapshot: the forecast needs 70 days, the fixed insights 56, Today's sell-outs 63 and the
 * Buy list's reorder 70, so the last 70 days are read once and shared. A window reaching further back reads only
 * the extra part, and keeps it.
 */
export function reportSalesEvidence(snapshot: ReportSnapshot, sales: ReturnType<Bakery["sales"]>, today: string): SalesEvidence {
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

/** One look at the reports' cache: results kept until a report input changes, and the sales reads they share. */
export interface ReportCache {
  /** Kept until any report input changes (orders and prices too). */
  result<T>(key: string, load: () => Promise<T>): Promise<T>;
  /** Kept until a sales input changes: for what is computed from the sales reads (and product prices) only. */
  fromSales<T>(key: string, load: () => Promise<T>): Promise<T>;
  evidence: SalesEvidence;
}

export async function reportCache(db: Db, bakery: Bakery, today: string): Promise<ReportCache> {
  const [snapshot, sales] = await Promise.all([reportVersion(db, today).then((version) => reportSnapshot(db, version)), salesSnapshot(db, today)]);
  return {
    result: (key, load) => snapshot.result(key, load),
    fromSales: (key, load) => sales.result(key, load),
    evidence: reportSalesEvidence(sales, bakery.sales(OWNER), today),
  };
}
