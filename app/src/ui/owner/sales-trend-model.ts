// The Reports sales trend, as numbers and words (design result/prototypes/reports-trend, approved 2026-12-07 after
// five review rounds). Pure: the chart component draws what this returns. Trade orders follow the sales package's
// rule (marked by the POS, or more than 15 products on one receipt); "shop customers" is every other receipt.

export type Metric = "revenue" | "receipts" | "units";
export type Who = "all" | "shop" | "trade";
export type Period = { from: string; to: string };

/** One day with a POS import, for the selected products. Refunds are taken off revenue and packs, and are not receipts. */
export type TrendDay = {
  date: string; revenue: number; receipts: number; units: number;
  tradeRevenue: number; tradeReceipts: number; tradeUnits: number;
  /** Trade receipts found by size (more than 15 products), not marked by the POS. */
  unmarkedTrade: number;
  /** Receipts of RM 1,000 or more, their revenue, how many were trade, and the day's largest receipt. */
  bigReceipts: number; bigRevenue: number; bigTrade: number; largest: number;
};
/** Revenue per category per day, all products; the trade part of it. */
export type TrendCategoryDay = { date: string; category: string; revenue: number; tradeRevenue: number };
/**
 * From the first day the trend needs (8 weeks of history, the previous period) to today; the days each POS import
 * covers (a covered day with no receipt is a day the shop was closed, migration 0025), and the last day imported.
 */
export type TrendData = {
  from: string; today: string; days: TrendDay[]; categories: TrendCategoryDay[];
  covered: { from: string; to: string }[]; importedTo: string | null;
  /** The festival whose selling weeks the forecast's 7 days fall in (shown, not added: see `festivalLift`). */
  festival?: TrendFestival | null;
  /** Next month on the week and month charts (pic/reports-trend/09); only for a long range that ends today. */
  nextMonth?: TrendNextMonth | null;
};
/** The same shape as packages/screens/lib/trend-next-month.ts. */
export type TrendNextMonth = {
  month: string;
  run: { asOf: string; wape: number | null } | null;
  thisMonth: number | null; next: number | null; lastYear: number | null;
  materials: {
    cost: number; unpriced: number; packs: number; items: number; suppliers: number;
    orderBy: string | null; supplier: string | null; leadDays: number | null; late: boolean;
  } | null;
};
export type TrendFestival = {
  name: string; from: string; to: string; day1: string;
  /** Last year's selling weeks of the same festival, and the 12 weeks before them less any festival's weeks. */
  lastYear: { from: string; to: string; normal: string[] } | null;
};

/**
 * Last year's selling weeks against the 12 normal weeks before them, each weekday weighted the same (as the
 * festival stock's uplift, ticket real-shop/16). Null with under half the window or 4 weeks of normal days known.
 * It is told to the Owner, not multiplied into the forecast: on the sample shop's 2024–2026 sales, adding it made the
 * festival weeks' 7-day forecasts less accurate overall (MAPE 18.0% → 19–28%; only Christmas improved), 2026-12-07.
 */
export function festivalLift(values: Map<string, number>, window: { from: string; to: string }, normal: string[]): number | null {
  const span: string[] = [];
  for (let d = window.from; d <= window.to; d = shiftDate(d, 1)) span.push(d);
  const known = (dates: string[]) => dates.filter((d) => values.has(d));
  const inWindow = known(span), inNormal = known(normal);
  if (inWindow.length < span.length / 2 || inNormal.length < 28) return null;
  const weekdayMean = (dates: string[]) => {
    const groups = Array.from({ length: 7 }, (_, w) => dates.filter((d) => weekdayOf(d) === w).map((d) => values.get(d)!));
    return groups.every((g) => g.length) ? mean(groups.map(mean)) : mean(dates.map((d) => values.get(d)!));
  };
  const before = weekdayMean(inNormal);
  return before > 0 ? weekdayMean(inWindow) / before : null;
}
/** A value per day from `from` to today; null where there was no POS import. */
export type Series = (number | null)[];

const DAY_MS = 86_400_000;
const epoch = (date: string) => Date.parse(date + "T00:00:00Z");
export const daysBetween = (from: string, to: string) => Math.round((epoch(to) - epoch(from)) / DAY_MS);
export const shiftDate = (date: string, days: number) => new Date(epoch(date) + days * DAY_MS).toISOString().slice(0, 10);
export const weekdayOf = (date: string) => new Date(epoch(date)).getUTCDay();

/** The forecast and "usual weekday" look at the same 8 weeks as the forecast package (packages/forecast/lib/retail.ts). */
export const WEEKS = 8;
/** Up to this many days the x-axis labels every day; longer ranges label Mondays. */
export const SHORT_RANGE = 14;
/** Fewer than 1 day in 4 with a sale is sparse (spec M1a): the forecast is a flat line, not a weekday pattern. */
const SPARSE_SHARE = 1 / 4;
/** z for the 10% and 90% points of a normal distribution, as demandOver() in the forecast package. */
const Z90 = 1.28;

export function trendIndex(data: TrendData) {
  const length = daysBetween(data.from, data.today) + 1;
  const byDate = new Map(data.days.map((day) => [day.date, day]));
  const rows = Array.from({ length }, (_, i) => byDate.get(shiftDate(data.from, i)) ?? null);
  const categoryRows = new Map<string, Map<string, TrendCategoryDay>>();
  for (const row of data.categories) {
    const days = categoryRows.get(row.category) ?? new Map<string, TrendCategoryDay>();
    days.set(row.date, row);
    categoryRows.set(row.category, days);
  }
  const of = (row: TrendDay, metric: Metric, who: Who) => {
    const all = row[metric];
    const trade = metric === "revenue" ? row.tradeRevenue : metric === "receipts" ? row.tradeReceipts : row.tradeUnits;
    return who === "all" ? all : who === "trade" ? trade : all - trade;
  };
  return {
    from: data.from, today: length - 1, length, rows,
    at: (date: string) => daysBetween(data.from, date),
    /** No receipt on a day an import covers: the shop was closed, not "not imported". */
    closed: (i: number) => {
      if (rows[i]) return false;
      const date = shiftDate(data.from, i);
      return data.covered.some((c) => c.from <= date && date <= c.to);
    },
    importedTo: data.importedTo,
    date: (i: number) => shiftDate(data.from, i),
    categories: [...categoryRows.keys()],
    /** The selected products' days, as one metric for one kind of customer. */
    series(metric: Metric, who: Who = "all"): Series {
      return rows.map((row) => row === null ? null : of(row, metric, who));
    },
    /** One category's revenue (all products), 0 on a day with an import and no sale in it. */
    category(name: string, who: Who = "all"): Series {
      const days = categoryRows.get(name);
      return rows.map((row, i) => {
        if (row === null) return null;
        const day = days?.get(shiftDate(data.from, i));
        const all = day?.revenue ?? 0, trade = day?.tradeRevenue ?? 0;
        return who === "all" ? all : who === "trade" ? trade : all - trade;
      });
    },
  };
}
export type TrendIndex = ReturnType<typeof trendIndex>;

export const mean = (values: number[]) => values.reduce((sum, v) => sum + v, 0) / values.length;
export const variance = (values: number[]) => {
  if (values.length < 2) return 0;
  const m = mean(values);
  return values.reduce((sum, v) => sum + (v - m) ** 2, 0) / (values.length - 1);
};
const present = (values: Series) => values.filter((v): v is number => v !== null);
export const total = (values: Series, start: number, len: number) => present(values.slice(start, start + len)).reduce((sum, v) => sum + v, 0);

export type Change = { pct: number | null; n: number; diff: number; current: number; previous: number };
/** The change on the previous period of the same length, over matched days only: both days have a POS import. */
export function matched(values: Series, start: number, len: number): Change {
  let current = 0, previous = 0, n = 0;
  for (let i = 0; i < len; i++) {
    const c = values[start + i] ?? null, p = start - len + i >= 0 ? values[start - len + i] ?? null : null;
    if (c === null || p === null) continue;
    current += c; previous += p; n++;
  }
  return { pct: previous ? (current - previous) / previous : null, n, diff: current - previous, current, previous };
}

/** How the chart draws a range: each day up to 92 days, each week beyond (user 2026-12-07, pic/reports-trend/08). */
export type Unit = "day" | "week" | "month";
export const LONG_RANGE = 92;
export const unitFor = (len: number): Unit => len > LONG_RANGE ? "week" : "day";

/**
 * How far back Compare draws the previous period: whole weeks, so each day sits over the same weekday
 * (pic/reports-trend/07). The totals' "vs previous N days" still compare the N days before.
 */
export const compareShift = (len: number) => len < 7 ? len : 7 * Math.floor(len / 7);

/** One week (Monday to Sunday) or calendar month of the range: absolute day indexes, cut to the range. */
export type Bucket = {
  first: number; last: number; days: number;
  /** The whole week or month is in the range and every day of it is imported or closed. */
  complete: boolean;
  /** The sum of its days with an import (null with none), and of the previous period's same days. */
  value: number | null; prev: number | null;
  /** The previous period's same days: `shift` days back for a week, the same calendar days `months` back for a month. */
  prevFirst: number; prevLast: number;
  /** Its best day, for the notes. */
  best: number | null;
};

export function buckets(values: Series, start: number, len: number, unit: "week" | "month",
  o: { date: (i: number) => string; closed: (i: number) => boolean; shift: number; months?: number }): Bucket[] {
  const key = (i: number) => {
    const d = o.date(i);
    return unit === "month" ? d.slice(0, 7) : shiftDate(d, -((weekdayOf(d) + 6) % 7));
  };
  const out: Bucket[] = [];
  for (let i = start; i < start + len; i++) {
    const last = out.at(-1);
    if (last && key(last.first) === key(i)) last.last = i;
    else out.push({ first: i, last: i, days: 0, complete: false, value: null, prev: null, prevFirst: 0, prevLast: 0, best: null });
  }
  const sum = (from: number, to: number) => {
    const vs = present(values.slice(Math.max(0, from), Math.max(0, to + 1)));
    return vs.length ? vs.reduce((a, b) => a + b, 0) : null;
  };
  for (const b of out) {
    b.days = b.last - b.first + 1;
    const whole = unit === "week" ? 7 : daysBetween(o.date(b.first).slice(0, 7) + "-01", shiftDate(nextMonth(o.date(b.first)), -1)) + 1;
    let known = 0;
    for (let i = b.first; i <= b.last; i++) {
      const v = values[i] ?? null;
      if (v !== null || o.closed(i)) known++;
      if (v !== null && (b.best === null || v > values[b.best]!)) b.best = i;
    }
    b.complete = b.days === whole && known === whole;
    b.value = sum(b.first, b.last);
    if (unit === "month" && o.months) {
      // The same days of the month `months` back; the 31st of a shorter month is its last day.
      const back = monthsBefore(o.date(b.first), o.months), at = (d: string) => b.first + daysBetween(o.date(b.first), d);
      const length = daysBetween(back, nextMonth(back)), day = (d: string) => String(Math.min(+d.slice(8, 10), length)).padStart(2, "0");
      b.prevFirst = at(back.slice(0, 8) + day(o.date(b.first)));
      // A whole month is set against the whole month back.
      const toEnd = o.date(b.first).endsWith("-01") && o.date(b.last + 1).endsWith("-01");
      b.prevLast = at(back.slice(0, 8) + (toEnd ? String(length).padStart(2, "0") : day(o.date(b.last))));
    } else { b.prevFirst = b.first - o.shift; b.prevLast = b.last - o.shift; }
    b.prev = b.prevFirst >= 0 ? sum(b.prevFirst, b.prevLast) : null;
  }
  return out;
}
/** The 1st of the month `months` before `date`'s. */
const monthsBefore = (date: string, months: number) => {
  const [y, m] = date.split("-").map(Number) as [number, number];
  const n = y * 12 + (m - 1) - months;
  return `${Math.floor(n / 12)}-${String(n % 12 + 1).padStart(2, "0")}-01`;
};
const nextMonth = (date: string) => { const [y, m] = date.split("-").map(Number) as [number, number]; return m === 12 ? `${y + 1}-01-01` : `${y}-${String(m + 1).padStart(2, "0")}-01`; };

/** The highest and lowest whole week or month (indexes into `b`): a part week never counts; only when 3 differ. */
export function bucketHighLow(b: Bucket[]): { high: number; low: number } | null {
  const whole = b.map((x, i) => ({ v: x.value, i, ok: x.complete })).filter((x): x is { v: number; i: number; ok: true } => x.ok && x.v !== null);
  if (whole.length < 3) return null;
  const high = whole.reduce((a, x) => x.v > a.v ? x : a), low = whole.reduce((a, x) => x.v < a.v ? x : a);
  return high.v === low.v ? null : { high: high.i, low: low.i };
}

/** The same weekday over the 8 weeks before day `i`, days with an import only. */
export function sameWeekday(values: Series, i: number): number[] {
  return present(Array.from({ length: WEEKS }, (_, w) => i - 7 * (w + 1) >= 0 ? values[i - 7 * (w + 1)] ?? null : null));
}

export type Forecast = {
  /** Each of the next 7 days. */
  days: number[]; sum: number;
  /** The likely range of the 7-day total: 10% to 90%. */
  low: number; high: number;
  /** Sold on fewer than 1 day in 4: one flat daily average instead of a weekday pattern. */
  sparse: boolean;
  /** The daily average over the 8 weeks, and over the last 7 days with an import. */
  usual: number; recent: number;
};

/**
 * The next 7 days of the series shown (metric × products × customers), from its last 8 weeks. Each day is the mean of the
 * same weekday over those weeks; a sparse series is one flat daily mean. The likely range of the total is
 * sum ∓ 1.28 × √(Σ each day's variance), 10%–90%, the forecast package's rule. Null with under 2 weeks of imports.
 */
export function forecast(values: Series, today: number): Forecast | null {
  const history = present(values.slice(Math.max(0, today - (WEEKS * 7 - 1)), today + 1));
  if (history.length < 14) return null;
  const sparse = history.filter((v) => v > 0).length < history.length * SPARSE_SHARE;
  const each = Array.from({ length: 7 }, (_, k) => sparse ? [] : sameWeekday(values, today + 1 + k));
  const days = each.map((same) => same.length ? mean(same) : mean(history));
  const spread = each.map((same) => same.length > 1 ? variance(same) : variance(history));
  const sum = days.reduce((a, b) => a + b, 0), sd = Math.sqrt(spread.reduce((a, b) => a + b, 0));
  const last = values.findLastIndex((v, i) => i <= today && v !== null);
  const recent = present(values.slice(Math.max(0, last - 6), last + 1));
  return { days, sum, low: Math.max(0, sum - Z90 * sd), high: sum + Z90 * sd, sparse, usual: mean(history), recent: mean(recent) };
}

/** One line of the notes under the chart: a dictionary key and its values (the page translates it). */
export type NoteLine = { key: string; values: Record<string, string | number> };
/** A bullet under the chart: a bold title and one plain line under it. */
export type Note = { title: NoteLine; text: NoteLine };
const line = (key: string, values: Record<string, string | number> = {}): NoteLine => ({ key, values });

/**
 * Why the highest or lowest day was so, in short sentences (user 2026-12-07, pic/reports-trend/05): its orders over
 * RM 1,000 and whether they were trade; a low day also against a usual same weekday (review app r2 nit 8).
 */
export function dayReason(
  r: { bigReceipts: number; bigTrade: number; largest: number },
  o: { low: boolean; usual: { weekday: string; amount: string } | null; rm0: (v: number) => string },
): NoteLine[] {
  const n = r.bigReceipts;
  const orders = n === 0 ? (o.low ? line("No order over RM 1,000") : line("No order over RM 1,000; the largest was {amount}", { amount: o.rm0(r.largest) }))
    : r.bigTrade === n ? line(n === 1 ? "1 trade order over RM 1,000" : "{n} trade orders over RM 1,000", { n })
    : r.bigTrade > 0 ? line("{n} orders over RM 1,000, {trade} of them trade", { n, trade: r.bigTrade })
    : line(n === 1 ? "1 order over RM 1,000" : "{n} orders over RM 1,000", { n });
  return o.low && o.usual ? [orders, line("A usual {weekday} makes {usual}", { weekday: o.usual.weekday, usual: o.usual.amount })] : [orders];
}

/**
 * The prediction's bullets: the 7 days' total and likely range, how it is worked out, a last week 10% off the usual,
 * and the festival last: told, not added (festivalLift).
 */
export function predictionNotes(
  f: Pick<Forecast, "sum" | "low" | "high" | "sparse" | "usual" | "recent">,
  o: { short: (v: number) => string; festival: { name: string; to: string; pct: string | null; up: boolean } | null },
): Note[] {
  const notes: Note[] = [
    { title: line("About {amount} over the 7 days", { amount: o.short(f.sum) }), text: line("Likely between {low} and {high}", { low: o.short(f.low), high: o.short(f.high) }) },
    { title: line("How it is worked out"), text: line(f.sparse ? "Sold on fewer than 1 day in 4, so each day is the daily average of the last 8 weeks" : "Each day is the same weekday's average over the last 8 weeks") },
  ];
  const pace = line("Last week {recent} a day, usual {usual}", { recent: o.short(f.recent), usual: o.short(f.usual) });
  if (f.recent > f.usual * 1.1) notes.push({ title: line("Selling faster lately"), text: pace });
  else if (f.recent < f.usual * 0.9) notes.push({ title: line("Selling slower lately"), text: pace });
  const fest = o.festival;
  if (fest) notes.push(fest.pct === null
    ? { title: line("{festival} until {to}", { festival: fest.name, to: fest.to }), text: line("Last year's sales are not imported, so how it changes sales is not known yet") }
    : { title: line("{festival} not added", { festival: fest.name }), text: line(fest.up
      ? "Last year these weeks sold {pct} more. Adding it made past festival weeks less accurate, so it is left out"
      : "Last year these weeks sold {pct} less. Adding it made past festival weeks less accurate, so it is left out", { pct: fest.pct }) });
  return notes;
}

export type HighLow =
  | { kind: "none" }
  | { kind: "zero"; imported: number }
  | { kind: "days"; imported: number[]; labelled: boolean; high: { value: number; days: number[] }; low: { value: number; days: number[] } };

/** The highest and lowest day in the range (offsets from `start`), with ties; labelled only when the days differ. */
export function highLow(values: Series, start: number, len: number): HighLow {
  const imported = Array.from({ length: len }, (_, i) => i).filter((i) => values[start + i] != null);
  if (!imported.length) return { kind: "none" };
  const at = (i: number) => values[start + i]!;
  const max = Math.max(...imported.map(at)), min = Math.min(...imported.map(at));
  if (max === 0) return { kind: "zero", imported: imported.length };
  return {
    kind: "days", imported, labelled: imported.length > 2 && max !== min,
    high: { value: max, days: imported.filter((i) => at(i) === max) },
    low: { value: min, days: imported.filter((i) => at(i) === min) },
  };
}

export type Part = { who: "trade" | "shop"; change: Change; share: number | null };
export type Summary =
  | { kind: "no-current"; len: number }
  | { kind: "no-previous"; len: number; firstImport: string | null }
  | { kind: "no-match"; len: number }
  | { kind: "change"; len: number; all: Change; parts: [Part, Part]; mover: { category: string; diff: number } | null; few: boolean };

/**
 * Revenue on the previous period over matched days, split by customer first (trade orders and shop customers move
 * differently and need different action), the bigger mover first; then the category that moved most when every
 * product is shown. A part's share of the drop or rise is given only when it moved the same way as the whole.
 */
export function summarize(index: TrendIndex, period: Period, { categories }: { categories: boolean }): Summary {
  const start = index.at(period.from), len = daysBetween(period.from, period.to) + 1;
  const revenue = index.series("revenue");
  const all = matched(revenue, start, len);
  if (!all.n) {
    const imported = (from: number, to: number) => revenue.slice(Math.max(0, from), Math.max(0, to)).some((v) => v !== null);
    if (!imported(start, start + len)) return { kind: "no-current", len };
    if (!imported(start - len, start)) {
      const first = revenue.findIndex((v) => v !== null);
      return { kind: "no-previous", len, firstImport: first < 0 ? null : index.date(first) };
    }
    return { kind: "no-match", len };
  }
  const share = (change: Change) => all.diff && Math.sign(change.diff) === Math.sign(all.diff) && Math.abs(change.diff) <= Math.abs(all.diff)
    ? Math.round(change.diff / all.diff * 100) : null;
  const part = (who: "trade" | "shop"): Part => { const change = matched(index.series("revenue", who), start, len); return { who, change, share: share(change) }; };
  const trade = part("trade"), shop = part("shop");
  const parts: [Part, Part] = Math.abs(trade.change.diff) >= Math.abs(shop.change.diff) ? [trade, shop] : [shop, trade];
  let mover: { category: string; diff: number } | null = null;
  // Products with no category ("") are not a category to name.
  if (categories) for (const category of index.categories.filter(Boolean)) {
    const diff = matched(index.category(category), start, len).diff;
    if (diff !== 0 && (all.diff < 0 ? diff < (mover?.diff ?? 0) : diff > (mover?.diff ?? 0))) mover = { category, diff };
  }
  return { kind: "change", len, all, parts, mover, few: all.n < 7 };
}

/** Two sentences: a space between them, none after a Chinese full stop. */
export const join = (a: string, b: string) => !b ? a : !a ? b : /[\u3000-\u9fff\uff00-\uffef]$/.test(a) ? a + b : a + " " + b;

/** A run of text, strong or not: templates mark strong text with **…**. */
export type Segment = { text: string; strong: boolean };
export function segments(text: string): Segment[] {
  return text.split("**").map((part, i) => ({ text: part, strong: i % 2 === 1 })).filter((s) => s.text);
}

export type Words = {
  t: (key: string, values?: Record<string, string | number>) => string;
  /** "9.5%" */ percent: (share: number) => string;
  /** "8,492" */ whole: (amount: number) => string;
  /** "Mon 9 Nov" */ longDate: (date: string) => string;
};

/** The summary in the reader's language; `brief` is the phone's one line. */
export function summaryText(summary: Summary, w: Words, { brief = false } = {}): Segment[] {
  const { t } = w;
  if (summary.kind === "no-current") return segments(t("No POS import in this range yet, so there is nothing to compare."));
  if (summary.kind === "no-previous") return segments(summary.firstImport
    ? t("Nothing to compare with yet: sales were first imported on {date}, so the previous {days} days have no POS import.", { date: w.longDate(summary.firstImport), days: summary.len })
    : t("No POS import in this range yet, so there is nothing to compare."));
  if (summary.kind === "no-match") return segments(t("No day in this range has a POS import on the same day of the previous {days} days, so there is nothing to compare.", { days: summary.len }));
  const { all } = summary;
  // Nothing sold in either period is not "new" (review app r2 important 1).
  if (all.current === 0 && all.previous === 0) return segments(summary.len === 1
    ? t("No sales on this day or the day before.") : t("No sales in this range or the previous {days} days.", { days: summary.len }));
  // A change under 0.05% is "unchanged", not "up 0.0%" with "RM 0 more" (review app r2 nit 3).
  const still = (c: Change) => c.pct !== null && Math.abs(c.pct) < 0.0005;
  const way = (c: Change) => c.pct === null ? t("new") : still(c) ? t("unchanged") : t(c.diff < 0 ? "down {pct}" : "up {pct}", { pct: w.percent(Math.abs(c.pct)) });
  const name = (who: "trade" | "shop") => t(who === "trade" ? "trade orders" : "shop customers");
  const drop = all.diff < 0;
  const part = ({ who, change, share }: Part) => {
    const values = { who: name(who), change: way(change), amount: w.whole(Math.abs(change.diff)), share: share ?? 0 };
    if (change.previous === 0 && change.current === 0) return t("no {who} in either period", values);
    if (still(change)) return t(brief ? "{who} unchanged" : "{who} **unchanged**", values);
    if (brief) return share === null ? t("{who} {change}", values) : t(drop ? "{who} {change} ({share}% of the drop)" : "{who} {change} ({share}% of the rise)", values);
    if (share === null) return t(change.diff < 0 ? "{who} **{change}** (RM {amount} less)" : "{who} **{change}** (RM {amount} more)", values);
    return t(drop ? "{who} **{change}** (RM {amount} less, {share}% of the drop)" : "{who} **{change}** (RM {amount} more, {share}% of the rise)", values);
  };
  const [first, second] = summary.parts.map(part);
  const few = summary.few ? (all.n === 1 ? t("Only 1 day can be compared, so read this loosely.") : t("Only {n} days can be compared, so read this loosely.", { n: all.n })) : "";
  if (brief) return segments(join(t("Revenue is **{change}**: {first}, {second}.", { change: way(all), first: first!, second: second! }), summary.len === 1 ? "" : few));
  const values = { change: way(all), days: summary.len, matched: all.n, first: first!, second: second! };
  let text = summary.len === 1 ? t("Revenue is **{change}** vs the day before: {first}; {second}.", values)
    : all.n === 1 ? t("Revenue is **{change}** vs the previous {days} days (1 day with a POS import in both): {first}; {second}.", values)
    : t("Revenue is **{change}** vs the previous {days} days ({matched} days with a POS import in both): {first}; {second}.", values);
  if (summary.mover) text = join(text, t(summary.mover.diff < 0 ? "Biggest category drop: **{category}**, RM {amount} less." : "Biggest category rise: **{category}**, RM {amount} more.",
    { category: t(summary.mover.category), amount: w.whole(Math.abs(summary.mover.diff)) }));
  // "1 day" is said by the sentence for one day; the loose-reading note is for 2–6 days.
  return segments(summary.len === 1 ? text : join(text, few));
}

/** Pixel width of a 12 px label: CJK characters are square, others about 6.7 px. */
export const labelWidth = (text: string) => [...text].reduce((sum, ch) => sum + (/[　-鿿＀-￯]/.test(ch) ? 12 : 6.7), 0);

export type Tick = { i: number; x: number; text: string; anchor: "start" | "middle" | "end"; shown: boolean };
const GAP = 8;

/**
 * The x-axis labels: every day for short ranges, Mondays for long ones, at the smallest stride (anchored on the newest
 * day) at which no two labels, and no label and the bold Today label, come closer than 8 px. A label that would touch
 * the Today label keeps its gridline and loses its text.
 */
export function ticks({ slots, short, x, label, isMonday, left, right, todayX, todayText = "Today", only = () => true }: {
  slots: number; short: boolean; x: (i: number) => number; label: (i: number) => string; isMonday: (i: number) => boolean;
  left: number; right: number; todayX: number | null; todayText?: string;
  /** Slots that may carry a label at all. */
  only?: (i: number) => boolean;
}): Tick[] {
  const anchorAt = (px: number) => px - left < 24 ? "start" as const : right - px < 24 ? "end" as const : "middle" as const;
  const extent = (px: number, width: number, anchor: Tick["anchor"]): [number, number] =>
    anchor === "start" ? [px, px + width] : anchor === "end" ? [px - width, px] : [px - width / 2, px + width / 2];
  const extentOf = (i: number) => extent(x(i), labelWidth(label(i)), anchorAt(x(i)));
  const today = todayX === null ? null : extent(todayX, labelWidth(todayText) + 6, right - todayX < 22 ? "end" : "middle");
  const apart = (a: [number, number], b: [number, number]) => a[1] + GAP <= b[0] || b[1] + GAP <= a[0];
  const candidates = slots === 1 ? [0] : Array.from({ length: slots }, (_, i) => i).filter((i) => only(i) && (short || isMonday(i)));
  let chosen = candidates;
  for (const stride of short ? [1, 2, 3, 4, 7] : [1, 2, 4, 8]) {
    chosen = candidates.filter((_, n) => (candidates.length - 1 - n) % stride === 0);
    const shown = chosen.filter((i) => !today || apart(extentOf(i), today));
    if (shown.every((i, n) => n === 0 || apart(extentOf(shown[n - 1]!), extentOf(i)))) break;
  }
  return chosen.map((i) => ({ i, x: x(i), text: label(i), anchor: anchorAt(x(i)), shown: !today || apart(extentOf(i), today) }));
}

/**
 * Straight lines from point to point: each day (or week) is its own number, so the line never bends between two of
 * them into a value nobody sold (user 2026-12-07, pic/reports-trend/07).
 */
export function linePath(points: [number, number][]): string {
  const f = (v: number) => Number(v.toFixed(2));
  return points.map(([x, y], i) => `${i ? "L" : "M"}${f(x)},${f(y)}`).join(" ");
}

/** Runs of consecutive indexes whose value is not null. */
export function runs(values: Series): number[][] {
  const out: number[][] = [];
  let run: number[] = [];
  values.forEach((v, i) => { if (v === null) { if (run.length) out.push(run); run = []; } else run.push(i); });
  if (run.length) out.push(run);
  return out;
}

/** A round axis top just above `max`, in 4 equal steps of a round size (1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 8 × 10ⁿ). */
export function niceTop(max: number): number {
  if (max <= 0) return 4;
  const magnitude = Math.pow(10, Math.floor(Math.log10(max / 4)));
  return ([1, 1.2, 1.5, 2, 2.5, 3, 4, 5, 6, 7.5, 8, 10].find((n) => n * magnitude >= max / 4) ?? 10) * magnitude * 4;
}

/**
 * Next month's forecast (pic/reports-trend/09) spread over its days, and the rest of this month's: each day gets its
 * month's RM × its weekday's share, the weekday shares from the 8 weeks up to `through` (the last imported day).
 * Returns RM per day index, from the day after `through` to the last day of `month`. Empty without a forecast.
 */
export function monthForecastDays(values: Series, date: (i: number) => string, through: number, nm: TrendNextMonth): Map<number, number> {
  const out = new Map<number, number>();
  if (!nm.run || nm.next === null || nm.thisMonth === null) return out;
  const byWeekday = Array.from({ length: 7 }, () => [] as number[]);
  for (let i = Math.max(0, through - WEEKS * 7 + 1); i <= through; i++) {
    const v = values[i];
    if (v !== null && v !== undefined) byWeekday[weekdayOf(date(i))]!.push(v);
  }
  const all = byWeekday.flat();
  const overall = all.length ? mean(all) : 0;
  // A weekday never seen takes the overall mean; nothing sold at all spreads evenly.
  const weight = byWeekday.map((g) => overall === 0 ? 1 : g.length ? mean(g) : overall);
  const end = `${nm.month}-${String(daysBetween(`${nm.month}-01`, nextMonth(`${nm.month}-01`))).padStart(2, "0")}`;
  const from = through + 1;
  // This month: the one before next month. Imports that stopped before it began leave the gap unforecast: none drawn.
  const [y, m] = nm.month.split("-").map(Number) as [number, number];
  const current = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  if (date(from).slice(0, 7) < current || date(from) > end) return out;
  const last = from + daysBetween(date(from), end);
  for (const [month, amount] of [[current, nm.thisMonth], [nm.month, nm.next]] as const) {
    const first = `${month}-01`, days = daysBetween(first, nextMonth(first));
    let sum = 0;
    for (let d = 0; d < days; d++) sum += weight[weekdayOf(shiftDate(first, d))]!;
    for (let i = from; i <= last; i++) if (date(i).slice(0, 7) === month) out.set(i, sum > 0 ? (amount * weight[weekdayOf(date(i))]!) / sum : 0);
  }
  return out;
}

/** One week or month of the forecast: its days, what it is expected to sell in all, and what it sold already. */
export type ForecastBucket = { first: number; last: number; value: number; sold: number | null };

/**
 * The forecast days by week (Monday first) or calendar month. A week or month that has begun counts what it sold
 * so far (`actual` before the first forecast day) plus the forecast of its other days.
 */
export function forecastBuckets(days: Map<number, number>, actual: Series, unit: "week" | "month", date: (i: number) => string): ForecastBucket[] {
  const keys = [...days.keys()].sort((a, b) => a - b);
  if (!keys.length) return [];
  const startOf = (i: number) => {
    const d = date(i);
    return i - (unit === "month" ? +d.slice(8, 10) - 1 : (weekdayOf(d) + 6) % 7);
  };
  const out: ForecastBucket[] = [];
  for (const i of keys) {
    const s = startOf(i), last = out.at(-1);
    if (last && last.first === s) { last.last = i; last.value += days.get(i)!; continue; }
    let sold: number | null = null;
    for (let j = s; j < i; j++) { const v = actual[j]; if (v !== null && v !== undefined) sold = (sold ?? 0) + v; }
    out.push({ first: s, last: i, value: (sold ?? 0) + days.get(i)!, sold });
  }
  return out;
}
