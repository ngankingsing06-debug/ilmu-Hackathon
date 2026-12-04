import { addDays } from "../../day/index.js";
import type { Db } from "../../db/index.js";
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

export function reportSnapshot(db: Db, version: string) {
  const cached = snapshots.get(db);
  if (cached?.version === version) return cached;
  const snapshot = new ReportSnapshot(version);
  snapshots.set(db, snapshot);
  return snapshot;
}
