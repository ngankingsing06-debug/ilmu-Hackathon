"use client";

// The Reports sales trend (design result/prototypes/reports-trend, boards pic/reports-trend/01–04, approved
// 2026-12-07). The numbers and words come from sales-trend-model.ts; this file draws them. The chart is drawn at the
// width it really has, so its 12 px labels stay 12 px on a phone.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { localeTags, translate, type Locale } from "../locale";
import { bucketHighLow, buckets, compareShift, dayReason, festivalLift, predictionNotes, unitFor, LONG_RANGE,
  SHORT_RANGE, daysBetween, forecast, forecastBuckets, highLow, labelWidth, matched, mean, linePath, monthForecastDays, niceTop, runs, sameWeekday,
  summarize, summaryText, ticks, total, trendIndex, weekdayOf,
  type Bucket, type ForecastBucket, type Metric, type Note, type NoteLine, type Period, type Segment, type Series, type TrendData, type Unit, type Who, type Words,
} from "./sales-trend-model";

const METRICS: { key: Metric; label: string }[] = [
  { key: "revenue", label: "Revenue" }, { key: "receipts", label: "Receipts" }, { key: "units", label: "Selling packs" },
];
const CUSTOMERS: { key: Who; label: string; short: string }[] = [
  { key: "all", label: "All customers", short: "All" }, { key: "shop", label: "Shop customers", short: "In shop" }, { key: "trade", label: "Trade orders", short: "Trade" },
];
/** "High · RM 3.2k on 3 days": a value several days share. */
const TIES: Record<string, string> = {
  High: "High · {amount} on {n} days", Highest: "Highest · {amount} on {n} days",
  Low: "Low · {amount} on {n} days", Lowest: "Lowest · {amount} on {n} days",
};
const WORDS: Record<string, string> = { High: "High", Highest: "Highest", Low: "Low", Lowest: "Lowest" };
/** Below this width the chart is the phone's: fewer gridlines, high and low under the chart, not on it. */
const COMPACT = 560;

export type ReportTrendProps = {
  trend: TrendData; period: Period; locale: Locale;
  /** The product scope: "" for every product. */
  scope: { value: string; label: string; category: string | null };
  /** The range part of the Reports address (days=28, or range=custom&from&to), for the category cards' links. */
  range: Record<string, string>;
  lostRevenue: string | null;
};

export function ReportTrend({ trend, period, locale, scope, range, lostRevenue }: ReportTrendProps) {
  const [metric, setMetric] = useState<Metric>("revenue");
  const [who, setWho] = useState<Who>("all");
  const [compare, setCompare] = useState(false);
  const [view, setView] = useState<"chart" | "table">("chart");
  const [active, setActive] = useState<number | null>(null);
  // 6 months and 1 year: one point per week by default (pic/reports-trend/08); the page remounts on a new range.
  const [grain, setGrain] = useState<Unit>(() => unitFor(daysBetween(period.from, period.to) + 1));
  const [width, setWidth] = useState<number | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const observer = new ResizeObserver(([entry]) => setWidth(Math.floor(entry!.contentRect.width)));
    observer.observe(el);
    return () => observer.disconnect();
  }, [view]);

  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const tag = localeTags[locale];
  // A range outside this year shows years (review app r1 important 2: 366 days read "7 Dec – 7 Dec").
  const withYear = period.from.slice(0, 4) !== trend.today.slice(0, 4) || period.to.slice(0, 4) !== trend.today.slice(0, 4);
  const f = useMemo(() => formats(tag, withYear), [tag, withYear]);
  // Under RM 1 the sen show, so a RM 0.10 change is not "RM 0 more" (review app r2 nit 3).
  const words: Words = { t, percent: f.percent, whole: (v) => v > 0 && v < 1 ? v.toFixed(2) : f.whole(v), longDate: f.longDate };
  const index = useMemo(() => trendIndex(trend), [trend]);
  const start = index.at(period.from), len = daysBetween(period.from, period.to) + 1;
  const values = useMemo(() => index.series(metric, who), [index, metric, who]);
  const endsToday = period.to === trend.today;
  // No forecast (and no "Plan restock") for something that sold nothing in the range (review app r1 nit 14).
  const outlook = endsToday && total(values, start, len) > 0 ? forecast(values, index.today) : null;
  const compact = width !== null && width < COMPACT;
  const summary = summarize(index, period, { categories: !scope.value });
  const change = matched(values, start, len);
  const fmt = (v: number, m: Metric = metric) => m === "revenue" ? f.rm(v) : f.whole(v);
  const short = (v: number, m: Metric = metric) => m === "revenue" ? f.kRM(v) : f.whole(v);
  const rows = index.rows.slice(start, start + len);
  const trade = rows.reduce((n, r) => n + (r?.tradeReceipts ?? 0), 0), unmarked = rows.reduce((n, r) => n + (r?.unmarkedTrade ?? 0), 0);
  const lastImported = values.findLastIndex((v, i) => i >= start && i < start + len && v !== null);
  const importedInRange = lastImported >= 0;
  // Compare sets each day over the same weekday of the previous period (pic/reports-trend/07).
  const shift = compareShift(len);
  // A series by week or month. Months: whole calendar months only, so a month cut by the range never reads as a drop
  // (pic/reports-trend/08), each compared with the same month back.
  const periodsOf = (s: Series, unit: "week" | "month") => {
    const all = buckets(s, start, len, unit, { date: index.date, closed: index.closed, shift, months: Math.round(len / 30.44) });
    return unit === "week" ? all : all.filter((b) => index.date(b.first).endsWith("-01") && index.date(b.last + 1).endsWith("-01"));
  };
  const points = grain === "day" ? null : periodsOf(values, grain);
  const lastPoint = points ? points.findLastIndex((b) => b.value !== null) : -1;
  // Next month on the week and month charts (pic/reports-trend/09): the selection's revenue, every customer, Compare
  // off. It goes on from the day after the last import to the end of next month, in the same weeks or months.
  const nm = trend.nextMonth ?? null;
  const fcPoints: ForecastBucket[] = points && nm?.run && endsToday && !compare && metric === "revenue" && who === "all" && index.importedTo !== null
    ? forecastBuckets(monthForecastDays(values, index.date, index.at(index.importedTo), nm), values, grain as "week" | "month", index.date) : [];
  // A forecast week that has begun shares its slot with the actual part week; the others follow.
  const fcJoin = points && fcPoints.length ? points.findIndex((b) => b.first === fcPoints[0]!.first) : -1;
  const fcSlot0 = points ? (fcJoin >= 0 ? fcJoin : points.length) : 0;
  const slotCount = points ? Math.max(points.length, fcSlot0 + fcPoints.length) : 0;
  const fcAt = (slot: number) => fcPoints.length && slot >= fcSlot0 ? fcPoints[slot - fcSlot0] ?? null : null;
  const monthName = nm ? f.monthLong(`${nm.month}-01`) : "";
  const shown = active ?? (points ? (lastPoint >= 0 ? lastPoint : null) : lastImported >= 0 ? lastImported - start : null);
  const rangeText = period.from === period.to ? f.shortDate(period.from) : `${f.shortDate(period.from)} – ${f.shortDate(period.to)}`;
  const what = [scope.value ? t(scope.label) : null, who === "all" ? null : t(CUSTOMERS.find((c) => c.key === who)!.label)].filter(Boolean).join(" · ");

  // No import in the range is not "no earlier data" (review app r1 important 4).
  const changeText = (c: { pct: number | null; n: number; previous: number; current: number }) =>
    !importedInRange ? t("not imported") : c.n === 0 ? t("no earlier data") : c.previous === 0 && c.current === 0 ? t("none sold") : c.pct === null ? t("new") : Math.abs(c.pct) < 0.0005 ? t("no change") : f.signed(c.pct);
  const versus = (c: { pct: number | null; n: number; previous: number; current: number }) => !(c.n && c.pct !== null) || Math.abs(c.pct) < 0.0005 ? changeText(c)
    : len === 1 ? t("{change} vs the day before", { change: f.signed(c.pct) })
    : t(c.n === 1 ? "{change} vs previous {days} days · 1 matched day" : "{change} vs previous {days} days · {n} matched days", { change: f.signed(c.pct), days: len, n: c.n });
  const count = (n: number, one: string, many: string) => t(n === 1 ? one : many, { n: f.whole(n) });
  const unit = (v: number) => metric === "revenue" ? f.rm(v) : metric === "receipts" ? count(v, "1 receipt", "{n} receipts") : count(v, "1 pack", "{n} packs");
  // Over 90 days the 7 forecast days would be a sliver at the edge: the tile keeps the total (review app r2 nit 10).
  const fcOnChart = !compare && outlook !== null && len <= 90 && grain === "day";
  const lastSlot = points ? slotCount - 1 : len - 1 + (fcOnChart ? 7 : 0);
  // The festival the next 7 days fall in, and how last year's same weeks ran: told, not added (festivalLift).
  const fest = trend.festival ?? null;
  const festival = (() => {
    if (!fest) return null;
    const known = new Map<string, number>();
    values.forEach((v, i) => { if (v !== null && v !== undefined) known.set(index.date(i), v); });
    const lift = fest.lastYear ? festivalLift(known, fest.lastYear, fest.lastYear.normal) : null;
    return { name: fest.name, to: f.longDate(fest.to), pct: lift === null ? null : f.percent(Math.abs(lift - 1)), up: lift === null || lift >= 1 };
  })();
  const allProducts = `/owner/workspace?${new URLSearchParams({ view: "reports", ...range, scope: "" })}`;
  /** "Jan 2026" for a whole month in the range, else its days: "19 Jan – 25 Jan". */
  const bucketLabel = (b: Bucket) => {
    const from = index.date(b.first), to = index.date(b.last);
    if (grain === "month" && from.endsWith("-01") && index.date(b.last + 1).endsWith("-01")) return f.month(from);
    return from === to ? f.shortDate(from) : f.span(from, to);
  };
  const chart = width === null ? <div className="trend-chart-wait" /> : points && highLow(values, start, len).kind === "days" ? drawBuckets({
    width, compact, points, unit: grain as "week" | "month", index, compare, active, f, t, fmt: short, label: bucketLabel,
    fc: fcPoints.length ? { points: fcPoints, slot0: fcSlot0, slots: slotCount, month: nm!.month, label: monthName } : null,
  }) : drawChart({
    width, compact, values, start, len, index, metric, short: len <= SHORT_RANGE, compare, shift, forecastOn: fcOnChart,
    outlook, active, f, t, fmt: short, empty: (kind, imported) => empty(kind, imported),
  });
  function empty(kind: "none" | "zero", imported: number): ReactNode {
    if (kind === "none") return <p>{t("No sales imported for {range}.", { range: rangeText })}<br />{t("Import a POS export, or pick another period.")}<br />
      <Link className="trend-empty-link" href="/owner#pos">{t("Import POS sales")} ›</Link></p>;
    const before = matched(values, start, len), previousTotal = total(values, start - len, len);
    return <p>
      {imported === 1 ? t("Nothing sold in {range}: 1 day was imported and it was 0.", { range: rangeText }) : t("Nothing sold in {range}: {n} days were imported and every one was 0.", { range: rangeText, n: imported })}
      {previousTotal > 0 && <><br />{len === 1 ? t("The day before sold {amount}.", { amount: fmt(previousTotal) }) : t("The previous {days} days sold {amount}.", { days: len, amount: fmt(previousTotal) })}{before.n > 0 && before.pct !== null && <> <b>{f.signed(before.pct)}</b></>}</>}
      {scope.value && <><br /><Link className="trend-empty-link" href="/owner/workspace?view=catalog">{t("Check its stock")} ›</Link></>}
    </p>;
  }

  const hl = highLow(values, start, len);
  const reason = (i: number) => {
    const r = index.rows[i];
    if (!r) return "";
    if (!r.bigReceipts) return t("no order over RM 1,000; the largest was {amount}", { amount: f.rm0(r.largest) });
    const base = t(r.bigReceipts === 1 ? "1 order over RM 1,000 made {amount}" : "{n} orders over RM 1,000 made {amount}", { n: r.bigReceipts, amount: f.kRM(r.bigRevenue) });
    if (r.bigTrade === r.bigReceipts) return base + t(r.bigReceipts === 1 ? ", a trade order" : ", all trade orders");
    return r.bigTrade ? base + " " + t("({n} trade)", { n: r.bigTrade }) : base;
  };
  // The highest and lowest day as bullets; a low day is read against the usual same weekday (review app r2 nit 8).
  const dayLines = (i: number, low: boolean): NoteLine[] => {
    const r = index.rows[i], u = sameWeekday(values, i);
    return r ? dayReason(r, { low, usual: u.length ? { weekday: f.weekday(index.date(i)), amount: f.kRM(mean(u)) } : null, rm0: f.rm0 }) : [];
  };
  const say = (l: NoteLine) => t(l.key, l.values);
  const sentences = (lines: NoteLine[]) => lines.map(say).join(locale === "zh" ? "；" : ". ");
  const reasons = !points && metric === "revenue" && who === "all" && hl.kind === "days" && hl.labelled
    ? [hl.high.days.length === 1 ? { cls: "hi", day: start + hl.high.days[0]!, word: "high" } : null, hl.low.days.length === 1 ? { cls: "lo", day: start + hl.low.days[0]!, word: "low" } : null].filter((x) => x !== null)
    : [];
  // A week or month: the highest and lowest whole one, with its best day (pic/reports-trend/08).
  const bhl = points && hl.kind === "days" ? bucketHighLow(points) : null;
  const PERIOD_WORDS = grain === "month"
    ? { each: "Each month", part: "Part month", high: "Highest month", low: "Lowest month", point: "Point at a month, or use ← → on the chart, to read it." }
    : { each: "Each week", part: "Part week", high: "Highest week", low: "Lowest week", point: "Point at a week, or use ← → on the chart, to read it." };
  const UNIT_WORDS = { day: "Each day", week: "Each week", month: "Each month" };

  return (
    <section className="trend" aria-labelledby="report-trend-title">
      <div className="card trend-card">
        <header className="trend-head">
          <div>
            <h2 className="heading" id="report-trend-title">{scope.value ? <>{t("Sales trend")}: {t(scope.label)} <Link className="trend-clear" href={allProducts} prefetch={false}>{t("Clear")} ✕</Link></> : t("Sales trend")}</h2>
            <p className="caption">{t(scope.label)} · {rangeText}{index.importedTo === null ? " · " + t("No POS import yet")
              : index.importedTo < period.to ? " · " + t("POS imported to {date}", { date: f.longDate(index.importedTo) }) : ""}</p>
          </div>
          <div className="trend-tools">
            <div className="trend-seg" role="group" aria-label={t("Sales metric")}>
              {METRICS.map(({ key, label }) => <button key={key} type="button" aria-pressed={metric === key} onClick={() => { setMetric(key); setActive(null); }}>{t(label)}</button>)}
            </div>
            <label className="trend-toggle"><input type="checkbox" checked={compare} onChange={(e) => { setCompare(e.target.checked); setActive(null); }} /> {t("Compare previous period")}</label>
            <div className="trend-seg" role="group" aria-label={t("Show as")}>
              {(["chart", "table"] as const).map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)}>{t(v === "chart" ? "Chart" : "Table")}</button>)}
            </div>
          </div>
        </header>

        <div className="trend-who" role="group" aria-label={t("Customers")}>
          {CUSTOMERS.map(({ key, label, short: brief }) => {
            const c = matched(index.series(metric, key), start, len);
            return <button key={key} type="button" aria-pressed={who === key} onClick={() => { setWho(key); setActive(null); }}>
              <span className="trend-who-name"><span className="trend-long">{t(label)}</span><span className="trend-brief">{t(brief)}</span></span>
              <span className="trend-who-change">{changeText(c)}</span>
            </button>;
          })}
        </div>
        {trade > 0 && <p className="caption trend-unmarked">{trade === 1
          ? t(unmarked ? "1 trade order, not marked by the POS: found by size (more than 15 products on one receipt)." : "1 trade order, marked by the POS.")
          : !unmarked ? t("{all} trade orders, all marked by the POS.", { all: trade })
          : t(unmarked === 1 ? "{all} trade orders: 1 was not marked by the POS and was found by size (more than 15 products on one receipt)."
            : "{all} trade orders: {n} were not marked by the POS and were found by size (more than 15 products on one receipt).", { all: trade, n: unmarked })}</p>}

        <p className="trend-insight"><span className="trend-long">{strong(summaryText(summary, words))}</span><span className="trend-brief">{strong(summaryText(summary, words, { brief: true }))}</span></p>
        {lostRevenue && <p className="trend-lost">{t("Early sell-outs in this range cost an estimated {amount}.", { amount: lostRevenue })} <Link href="/owner/replenishment">{t("Review restock")} ›</Link></p>}

        <dl className={outlook ? "trend-kpis" : "trend-kpis three"}>
          {METRICS.map(({ key, label }) => {
            const series = index.series(key, who), c = matched(series, start, len), sum = total(series, start, len);
            return <div key={key} className={key === metric ? "on" : undefined}>
              <dt>{t(label)}{who !== "all" && <> · {t(CUSTOMERS.find((x) => x.key === who)!.short)}</>}</dt>
              <dd className={fmt(sum, key).length > 13 ? "trend-long-number" : undefined}>{rows.some((r) => r) ? fmt(sum, key) : "—"}</dd>
              <small>{versus(c)}</small>
            </div>;
          })}
          {outlook && <div className="trend-fc">
            <dt>{t("Next 7 days · forecast")}</dt>
            <dd><small className="trend-approx">≈</small>{short(outlook.sum)}</dd>
            <small>{t("likely {low} – {high}", { low: short(outlook.low), high: short(outlook.high) })}
              {who === "all" && (() => {
                const shop = forecast(index.series(metric, "shop"), index.today), trade = forecast(index.series(metric, "trade"), index.today);
                return shop && trade && trade.sum >= 0.5 ? <><br />{t("shop {shop} · trade orders {trade}", { shop: short(shop.sum), trade: short(trade.sum) })}</> : null;
              })()}</small>
            {!outlook.sparse && <Link href="/owner/replenishment">{t("Plan restock for next week")} ›</Link>}
          </div>}
        </dl>

        {view === "chart" ? <>
          {len > LONG_RANGE && hl.kind === "days" && <div className="trend-seg trend-unit" role="group" aria-label={t("Show each")}>
            {(["day", "week", "month"] as const).map((u) => <button key={u} type="button" aria-pressed={grain === u} onClick={() => { setGrain(u); setActive(null); }}>{t(UNIT_WORDS[u])}</button>)}
          </div>}
          {hl.kind === "days" && (points ? <ul className="trend-legend" aria-hidden="true">
            <li><i className="l-line" />{t(PERIOD_WORDS.each)}</li>
            {compare && <li><i className="l-prev" />{t("Previous period")}</li>}
            {points.some((b) => !b.complete && b.value !== null) && <li><i className="l-part" />{t(PERIOD_WORDS.part)}</li>}
            {fcPoints.length > 0 && <li><i className="l-fc" />{t("Forecast")}</li>}
            {grain === "month" && fcPoints.some((b, j) => b.sold !== null && fcSlot0 + j >= points.length) && <li><i className="l-part" />{t("Sold so far this month")}</li>}
          </ul> : <ul className="trend-legend" aria-hidden="true">
            <li><i className={hl.imported.length < 2 ? "l-dot" : "l-line"} />{t("Each day")}</li>
            {compare && <li><i className="l-prev" />{t("Previous period")}</li>}
            {fcOnChart && <li><i className="l-fc" />{t("Prediction")}</li>}
            {rows.some((r, k) => r === null && !index.closed(start + k)) && <li><i className="l-gap" />{t("Not imported")}</li>}
            {rows.some((_, k) => index.closed(start + k)) && <li><i className="l-closed" />{t("Shop closed")}</li>}
          </ul>)}
          <div className="trend-plot" ref={box}
            tabIndex={0} role="group" aria-label={t("Use arrow keys to inspect daily values")}
            onPointerMove={(e) => pick(e)} onPointerDown={(e) => pick(e)}
            onPointerLeave={(e) => { if (e.pointerType === "mouse") setActive(null); }}
            onKeyDown={(e) => {
              if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
              e.preventDefault();
              setActive((i) => Math.max(0, Math.min(lastSlot, (i ?? shown ?? 0) + (e.key === "ArrowRight" ? 1 : -1))));
            }}>
            {chart}
          </div>
          {compact && points && bhl && <p className="trend-hl">
            <span><i className="hi" />{t("High")} {bucketLabel(points[bhl.high]!)} · {short(points[bhl.high]!.value!)}</span>
            <span><i className="lo" />{t("Low")} {bucketLabel(points[bhl.low]!)} · {short(points[bhl.low]!.value!)}</span>
          </p>}
          {compact && !points && hl.kind === "days" && hl.labelled && <p className="trend-hl">
            <span><i className="hi" />{tieText(hl.high, "High", "Highest")}</span>
            <span><i className="lo" />{tieText(hl.low, "Low", "Lowest")}</span>
          </p>}
          {hl.kind === "days" && hl.imported.length < 3 && <p className="caption trend-note">{t("The line needs 2 days with sales; the high and low labels need 3 days with different values.")}</p>}
          {shown !== null && hl.kind === "days" && <p className="trend-readout">{points ? slotReadout(shown) : shown >= len ? forecastReadout(shown - len) : readout(start + shown)}</p>}
          {points && nm && monthTiles(nm)}
          {(reasons.length > 0 || bhl || (outlook && !compare)) && <div className="trend-notes">
            {reasons.length > 0 && <section>
              <h3>{t("Highs and lows")}</h3>
              <ul>{reasons.map((r) => <li key={r.cls}><i className={r.cls} aria-hidden="true" />
                <b>{t(r.word === "high" ? "Highest" : "Lowest")} · {f.longDate(index.date(r.day))} · {short(values[r.day]!)}</b>
                <span>{sentences(dayLines(r.day, r.word === "low"))}</span></li>)}</ul>
            </section>}
            {points && bhl && <section>
              <h3>{t("Highs and lows")}</h3>
              <ul>{([["hi", bhl.high, PERIOD_WORDS.high], ["lo", bhl.low, PERIOD_WORDS.low]] as const).map(([cls, i, word]) => {
                const b = points[i]!;
                return <li key={cls}><i className={cls} aria-hidden="true" />
                  <b>{t(word)} · {bucketLabel(b)} · {short(b.value!)}</b>
                  {b.best !== null && <span>{t("Best day {date} · {amount}", { date: f.longDate(index.date(b.best)), amount: short(values[b.best]!) })}</span>}</li>;
              })}</ul>
            </section>}
            {outlook && !compare && <section className="trend-notes-fc">
              <h3>{t("Prediction · {from} – {to}", { from: f.shortDate(index.date(index.today + 1)), to: f.shortDate(index.date(index.today + 7)) })}</h3>
              <ul>{predictionNotes(outlook, { short, festival }).map((n: Note) => <li key={n.title.key}><b>{say(n.title)}</b><span>{say(n.text)}</span></li>)}</ul>
            </section>}
          </div>}
        </> : table()}
        {/* Nothing imported: nothing to point at or export (review app r1, own walk). */}
        {rows.some((r) => r !== null) && <p className="caption trend-foot"><span>{view === "chart" && hl.kind === "days" ? t(points ? PERIOD_WORDS.point : "Point at a day, or use ← → on the chart, to read it.") : ""}</span>
          <button type="button" className="trend-export" onClick={exportCsv}>{t("Export CSV")}</button></p>}
      </div>
      {categories()}
    </section>
  );

  function pick(e: React.PointerEvent<HTMLDivElement>) {
    if (width === null) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const { X, slots } = points ? bucketAxis(width, compact, slotCount) : xAxis(width, compact, len, fcOnChart);
    const px = e.clientX - rect.left;
    let best = 0;
    for (let i = 1; i < slots; i++) if (Math.abs(X(i) - px) < Math.abs(X(best) - px)) best = i;
    setActive(best);
  }

  /** A forecast day read on the chart (review app r1 nit 12). */
  function forecastReadout(k: number): ReactNode {
    if (!outlook) return null;
    const date = index.date(index.today + 1 + k);
    return <><b>{f.longDate(date)}</b>{what ? " · " + what : ""} · {t("prediction")} <b>≈ {short(outlook.days[k]!)}</b>
      <span className="trend-muted"> · {t(outlook.sparse ? "the 8-week daily average" : "the average {weekday} of the last 8 weeks", { weekday: f.weekday(date) })}</span></>;
  }

  function exportCsv() {
    const head = ["date", "revenue", "receipts", "packs", "trade_revenue", "trade_receipts", "trade_packs", "status"];
    const lines = Array.from({ length: len }, (_, k) => start + k).map((i) => {
      const r = index.rows[i];
      if (!r) return [index.date(i), "", "", "", "", "", "", index.closed(i) ? "shop closed" : "not imported"];
      return [r.date, r.revenue.toFixed(2), r.receipts, r.units, r.tradeRevenue.toFixed(2), r.tradeReceipts, r.tradeUnits, ""];
    });
    const csv = [head, ...lines].map((row) => row.join(",")).join("\n") + "\n";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    a.download = `sales-${period.from}-to-${period.to}${scope.value ? "-" + scope.label.replace(/[^\w-]+/g, "-") : ""}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  function tieText(side: { value: number; days: number[] }, word: string, wordLong: string) {
    return side.days.length > 1
      ? t(TIES[word]!, { amount: short(side.value), n: side.days.length })
      : `${t(WORDS[compact ? word : wordLong]!)} ${f.shortDate(index.date(start + side.days[0]!))} · ${short(side.value)}`;
  }

  function readout(day: number): ReactNode {
    const v = values[day] ?? null, date = f.longDate(index.date(day));
    if (v === null) return <><b>{date}</b> · {t(index.closed(day) ? "Shop closed: the POS export covers this day and it has no receipt" : "Not imported")}</>;
    const r = index.rows[day]!;
    const extra: string[] = [];
    if (metric === "revenue" && who === "all") extra.push(count(r.receipts, "1 receipt", "{n} receipts") + " · " + count(r.units, "1 pack", "{n} packs"));
    if (who === "all") {
      const shopV = index.series(metric, "shop")[day] ?? 0, tradeV = index.series(metric, "trade")[day] ?? 0;
      if (tradeV) extra.push(t("shop {shop}, trade {trade}", { shop: short(shopV), trade: short(tradeV) }));
      else if (shopV) extra.push(t("all shop customers"));
    }
    const usual = sameWeekday(values, day);
    const prev = compare ? values[day - shift] ?? null : null;
    return <>
      <b>{date}</b>{what ? " · " + what : ""} · <b>{unit(v)}</b>{extra.length ? " · " + extra.join(" · ") : ""}
      <span className="trend-muted">{usual.length ? " · " + t("usual {weekday} {amount}", { weekday: f.weekday(index.date(day)), amount: short(mean(usual)) }) : ""}</span>
      {compare && <span className="trend-muted"> · {t("previous period, {date}: {amount}", { date: f.longDate(index.date(day - shift)), amount: prev === null ? t("Not imported") : unit(prev) })}</span>}
      {metric === "revenue" && who === "all" && r.largest > 0 && <span className="trend-muted"> · {reason(day)}</span>}
    </>;
  }

  /** A week or month slot read on the chart: what it sold, and its forecast when it has one (pic/reports-trend/09). */
  function slotReadout(slot: number): ReactNode {
    const actual = points![slot], fb = fcAt(slot);
    if (actual && (actual.value !== null || !fb)) return <>{bucketReadout(actual)}
      {fb && <span className="trend-muted"> · {t(grain === "month" ? "forecast for the whole month: {amount}" : "forecast for the whole week: {amount}", { amount: "≈" + short(fb.value) })}</span>}</>;
    return fb ? forecastBucketReadout(fb) : null;
  }

  /** A forecast week or month: what it is expected to sell, from which run, and how far past months were off. */
  function forecastBucketReadout(b: ForecastBucket): ReactNode {
    const from = index.date(b.first), to = index.date(b.last);
    const label = grain === "month" ? f.month(from) : f.span(from, to);
    return <>
      <b>{t("Forecast")} · {label} · ≈{short(b.value)}</b>
      {b.sold !== null && <span className="trend-muted"> · {t("sold so far {amount}", { amount: short(b.sold) })}</span>}
      <span className="trend-muted"> · {t("from the monthly forecast of {date}", { date: f.longDate(nm!.run!.asOf) })}
        {nm!.run!.wape !== null && " · " + t("past months were off by about {pct} of sales", { pct: f.percent(nm!.run!.wape) })}</span>
    </>;
  }

  /** Under the week and month chart: next month's forecast sales, and the materials the Monthly buy plan buys for it. */
  function monthTiles(n: NonNullable<typeof nm>): ReactNode {
    const m = n.materials;
    const firstOrder = m && m.orderBy && m.supplier ? m.late
      ? t("The first order is late: order today ({supplier} needs {days} days).", { supplier: m.supplier, days: m.leadDays ?? 0 })
      : t("First orders by {date} ({supplier} needs {days} days).", { date: f.longDate(m.orderBy), supplier: m.supplier, days: m.leadDays ?? 0 }) : "";
    return <div className="trend-month-tiles">
      <div className="trend-month-tile">
        <p className="trend-month-label">{t("Next month · {month} · forecast sales", { month: monthName })}</p>
        {n.run && n.next !== null ? <>
          <p className="trend-month-big"><small className="trend-approx">≈</small>{short(n.next)}</p>
          <p className="caption">{[n.lastYear !== null ? t("Same month last year: {amount}.", { amount: short(n.lastYear) }) : null,
            n.run.wape !== null ? t("Usually within ±{pct} (how far past months were off).", { pct: f.percent(n.run.wape) }) : null].filter(Boolean).join(" ")}</p>
        </> : <p className="trend-month-none">{t("No forecast for {month} yet", { month: monthName })}</p>}
      </div>
      <div className="trend-month-tile">
        <p className="trend-month-label">{t("Materials to buy for {month}", { month: monthName })}</p>
        {m && m.items > 0 ? <>
          <p className="trend-month-big">{f.rm0(m.cost)}</p>
          <p className="caption">{t(m.suppliers === 1 ? "{packs} packs · {items} items · 1 Supplier." : "{packs} packs · {items} items · {suppliers} Suppliers.", { packs: f.whole(m.packs), items: f.whole(m.items), suppliers: m.suppliers })}
            {m.unpriced > 0 && " " + t("The amount counts the {priced} items with a Supplier price; {n} have none yet.", { priced: f.whole(m.items - m.unpriced), n: f.whole(m.unpriced) })}
            {firstOrder && " " + firstOrder}</p>
        </> : <p className="trend-month-none">{t(m ? "Nothing to buy for {month}: the stock covers it." : "No forecast for {month} yet", { month: monthName })}</p>}
        <Link className="trend-month-link" href="/owner/buy/month">{t("Monthly buy plan")} ›</Link>
      </div>
    </div>;
  }

  /** A week or month read on the chart: its total, how many days are in, its best day, the previous period's same days. */
  function bucketReadout(b: Bucket): ReactNode {
    const label = bucketLabel(b);
    if (b.value === null) return <><b>{label}</b> · {t("Not imported")}</>;
    const extra: string[] = [];
    const trades = index.series(metric, "trade");
    let receipts = 0, packs = 0, tradeV = 0;
    for (let i = b.first; i <= b.last; i++) {
      receipts += index.rows[i]?.receipts ?? 0; packs += index.rows[i]?.units ?? 0; tradeV += trades[i] ?? 0;
    }
    if (metric === "revenue" && who === "all") extra.push(count(receipts, "1 receipt", "{n} receipts") + " · " + count(packs, "1 pack", "{n} packs"));
    if (who === "all" && tradeV) extra.push(t("shop {shop}, trade {trade}", { shop: short(b.value - tradeV), trade: short(tradeV) }));
    const known = Array.from({ length: b.days }, (_, k) => b.first + k).filter((i) => values[i] !== null || index.closed(i)).length;
    return <>
      <b>{label}</b>{what ? " · " + what : ""} · <b>{unit(b.value)}</b>{extra.length ? " · " + extra.join(" · ") : ""}
      {b.best !== null && <span className="trend-muted"> · {t("Best day {date} · {amount}", { date: f.longDate(index.date(b.best)), amount: short(values[b.best]!) })}</span>}
      {compare && <span className="trend-muted"> · {t("previous period, {from} – {to}: {amount}", { from: f.shortDate(index.date(b.prevFirst)), to: f.shortDate(index.date(b.prevLast)), amount: b.prev === null ? t("Not imported") : unit(b.prev) })}
        {b.complete && b.prev ? <b> {f.signed((b.value - b.prev) / b.prev)}</b> : null}</span>}
      {known < b.days && <span className="trend-muted"> · {t("{n} of {days} days imported", { n: known, days: b.days })}</span>}
    </>;
  }

  function table() {
    const usual = (i: number) => { const u = sameWeekday(values, i); return u.length ? short(mean(u)) : "—"; };
    return <div className="trend-table-wrap"><table className="trend-table">
      <caption className="visually-hidden">{t("Sales trend")} · {rangeText}</caption>
      <thead><tr><th scope="col">{t("Day")}</th><th scope="col">{t(METRICS.find((m) => m.key === metric)!.label)}</th>
        {who === "all" && <><th scope="col">{t("In shop")}</th><th scope="col">{t("Trade")}</th></>}
        {metric === "revenue" && who === "all" && <><th scope="col">{t("Receipts")}</th><th scope="col">{t("Packs")}</th></>}
        <th scope="col">{t("Usual weekday")}</th></tr></thead>
      <tbody>{Array.from({ length: len }, (_, k) => start + len - 1 - k).map((i) => {
        const r = index.rows[i], v = values[i] ?? null;
        if (!r || v === null) return <tr key={i} className="gap"><th scope="row">{f.longDate(index.date(i))}</th><td colSpan={1 + (who === "all" ? 2 : 0) + (metric === "revenue" && who === "all" ? 2 : 0) + 1}>{t(index.closed(i) ? "Shop closed" : "Not imported")}</td></tr>;
        const tradeV = index.series(metric, "trade")[i] ?? 0;
        return <tr key={i}><th scope="row">{f.longDate(index.date(i))}</th><td>{fmt(v)}</td>
          {who === "all" && <><td>{short(v - tradeV)}</td><td>{tradeV ? short(tradeV) : "—"}</td></>}
          {metric === "revenue" && who === "all" && <><td>{f.whole(r.receipts)}</td><td>{f.whole(r.units)}</td></>}
          <td>{usual(i)}</td></tr>;
      })}</tbody>
    </table></div>;
  }

  function categories() {
    const named = index.categories.filter(Boolean);
    if (!named.length) return null;
    const cards = named.map((name) => { const s = index.category(name, who); return { name, s, sum: total(s, start, len), c: matched(s, start, len) }; })
      .filter((x) => x.sum > 0).sort((a, b) => b.sum - a.sum).slice(0, 4);
    if (!cards.length) return null;
    // The cards draw what the chart draws: each day, or each whole week or month (a part one is left out).
    const line = (s: Series): Series => grain === "day" ? s.slice(start, start + len)
      : periodsOf(s, grain).map((b) => b.complete ? b.value : null);
    const lines = new Map(cards.map((x) => [x.name, line(x.s)]));
    const max = Math.max(1, ...[...lines.values()].flatMap((l) => l.filter((v): v is number => v !== null)));
    return <section className="trend-cats" aria-labelledby="trend-cats-title">
      <header><h3 id="trend-cats-title" className="heading">{t("By category")}</h3><span className="caption">{t("Revenue · top 4 · same scale · tap one to show only it")}</span></header>
      <ul>{cards.map((x) => {
        const href = `/owner/workspace?${new URLSearchParams({ view: "reports", ...range, scope: "category:" + x.name })}`;
        return <li key={x.name}><Link href={href} prefetch={false} aria-current={scope.category === x.name ? "true" : undefined}>
          <span className="trend-cat-name">{t(x.name)} <span aria-hidden="true">›</span></span>
          {spark(lines.get(x.name)!, max)}
          <span className="trend-cat-total">{f.rm0(x.sum)}</span>
          <span className="trend-cat-change">{!(x.c.n && x.c.pct !== null) ? changeText(x.c) : len === 1 ? t("{change} vs the day before", { change: f.signed(x.c.pct) }) : t("{change} vs previous {days} days", { change: f.signed(x.c.pct), days: len })}</span>
        </Link></li>;
      })}</ul>
    </section>;
  }
}

function strong(parts: Segment[]): ReactNode {
  return parts.map((p, i) => p.strong ? <b key={i}>{p.text}</b> : <span key={i}>{p.text}</span>);
}

/** English month and weekday names, as the design writes them ("Sep", not Intl's "Sept"; no comma after the weekday). */
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

function formats(tag: string, withYear = false) {
  const two = new Intl.NumberFormat(tag, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const whole = new Intl.NumberFormat(tag, { maximumFractionDigits: 0 });
  const one = new Intl.NumberFormat(tag, { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const year = withYear ? { year: "numeric" } as const : {};
  const short = new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", timeZone: "UTC", ...year });
  const long = new Intl.DateTimeFormat(tag, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC", ...year });
  const wd = new Intl.DateTimeFormat(tag, { weekday: "short", timeZone: "UTC" });
  const date = (d: string) => new Date(d + "T00:00:00Z");
  const english = tag.startsWith("en");
  const dm = (d: string) => `${date(d).getUTCDate()} ${MONTHS[date(d).getUTCMonth()]}${withYear ? " " + date(d).getUTCFullYear() : ""}`;
  const weekday = (d: string) => english ? WEEKDAYS[date(d).getUTCDay()]! : wd.format(date(d));
  return {
    rm: (v: number) => "RM\u00a0" + two.format(Math.round(v * 100 + 1e-6) / 100),
    rm0: (v: number) => "RM\u00a0" + whole.format(v),
    kRM: (v: number) => "RM\u00a0" + (Math.abs(v) >= 1000 ? one.format(v / 1000) + "k" : whole.format(v)),
    whole: (v: number) => whole.format(v),
    percent: (share: number) => one.format(share * 100) + "%",
    signed: (share: number) => (share >= 0 ? "▲ +" : "▼ −") + one.format(Math.abs(share) * 100) + "%",
    axis: (v: number) => v === 0 ? "0" : v >= 1000 ? `${Number((v / 1000).toFixed(2))}k` : String(Number(v.toFixed(2))),
    shortDate: (d: string) => english ? dm(d) : short.format(date(d)),
    longDate: (d: string) => english ? `${weekday(d)} ${dm(d)}` : long.format(date(d)),
    weekday,
    // The 1st carries its month, so a range across months reads (review app r2 nit 9).
    tick: (d: string) => {
      const day = date(d).getUTCDate();
      if (english) return day === 1 ? `${weekday(d)} 1 ${MONTHS[date(d).getUTCMonth()]}` : `${weekday(d)} ${day}`;
      return day === 1 ? `${date(d).getUTCMonth() + 1}月1日` : `${day}日${weekday(d)}`;
    },
    /**
     * A week: "19–25 Jan 2026", "26 Jan – 1 Feb". Written out by hand, not Intl's formatRange: the server's and the
     * browser's ICU space it differently, and the page would not hydrate (React error 418).
     */
    span: (from: string, to: string) => {
      const a = date(from), b = date(to), y = withYear ? " " + b.getUTCFullYear() : "";
      if (!english) return `${short.format(a)} – ${short.format(b)}`;
      if (a.getUTCFullYear() !== b.getUTCFullYear()) return `${dm(from)} – ${dm(to)}`;
      return a.getUTCMonth() === b.getUTCMonth() ? `${a.getUTCDate()}–${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]}${y}`
        : `${a.getUTCDate()} ${MONTHS[a.getUTCMonth()]} – ${b.getUTCDate()} ${MONTHS[b.getUTCMonth()]}${y}`;
    },
    /** "January 2027": next month's name on the tiles. */
    monthLong: (d: string) => english ? `${MONTHS_LONG[date(d).getUTCMonth()]} ${date(d).getUTCFullYear()}` : new Intl.DateTimeFormat(tag, { month: "long", year: "numeric", timeZone: "UTC" }).format(date(d)),
    /** "Jan 2026", a whole month's name. */
    month: (d: string) => english ? `${MONTHS[date(d).getUTCMonth()]} ${date(d).getUTCFullYear()}` : new Intl.DateTimeFormat(tag, { month: "short", year: "numeric", timeZone: "UTC" }).format(date(d)),
    /** A month under the week and month chart: "Jan", with the year when asked. */
    monthTick: (d: string, year: boolean) => english ? MONTHS[date(d).getUTCMonth()]! + (year ? ` ${date(d).getUTCFullYear()}` : "")
      : new Intl.DateTimeFormat(tag, { month: "short", ...(year ? { year: "numeric" } as const : {}), timeZone: "UTC" }).format(date(d)),
    /** An axis label: day and month only, the range's caption carries the year. */
    tickDate: (d: string) => english ? `${date(d).getUTCDate()} ${MONTHS[date(d).getUTCMonth()]}` : new Intl.DateTimeFormat(tag, { day: "numeric", month: "short", timeZone: "UTC" }).format(date(d)),
  };
}
type Formats = ReturnType<typeof formats>;

const margins = (compact: boolean) => ({ left: compact ? 40 : 52, right: compact ? 8 : 16 });

/**
 * Where each day sits: the range's days, then (with a forecast) its 7 days. The forecast takes at most 30% of the
 * plot, so a 7-day range is not half forecast (review app r1 nit 10).
 */
function xAxis(width: number, compact: boolean, len: number, withForecast: boolean) {
  const { left: L, right: R } = margins(compact), plot = width - L - R;
  const slots = len + (withForecast ? 7 : 0);
  if (!withForecast) {
    const step = slots === 1 ? 0 : plot / (slots - 1);
    return { slots, step, X: (i: number) => slots === 1 ? L + plot / 2 : L + i * step };
  }
  const ahead = Math.min(plot * 7 / (len + 6), plot * 0.3), past = plot - ahead;
  const step = len === 1 ? 0 : past / (len - 1);
  return { slots, step, X: (i: number) => i < len ? L + i * step : L + past + (i - len + 1) * ahead / 7 };
}

type ChartInput = {
  width: number; compact: boolean; values: Series; start: number; len: number; index: ReturnType<typeof trendIndex>; metric: Metric;
  short: boolean; compare: boolean; shift: number; forecastOn: boolean; outlook: ReturnType<typeof forecast>; active: number | null;
  f: Formats; t: (key: string, values?: Record<string, string | number>) => string; fmt: (v: number) => string;
  empty: (kind: "none" | "zero", imported: number) => ReactNode;
};

/** The chart as SVG at its real size. Rules: the design's trend.js drawTrend (result/prototypes/reports-trend). */
function drawChart(c: ChartInput): ReactNode {
  const { width, compact, values, start, len, index, short, compare, shift, f, t } = c;
  const height = compact ? 240 : 340;
  const win = (i: number) => values[start + i] ?? null;
  const hl = highLow(values, start, len);
  if (hl.kind !== "days") return <div className="trend-empty" style={{ height }}>{c.empty(hl.kind, hl.kind === "zero" ? hl.imported : 0)}</div>;
  const fc = c.forecastOn ? c.outlook : null;
  const today = index.today;
  // Each day's own number: no 7-day average (user 2026-12-07, pic/reports-trend/07). Compare draws the previous
  // period's same weekdays, in red.
  const prev: Series = compare ? Array.from({ length: len }, (_, i) => values[start + i - shift] ?? null) : [];
  const { left: L, right: R } = margins(compact);
  const { slots, step, X } = xAxis(width, compact, len, fc !== null);
  /** A dot on each day while the days are 8 px apart or more. */
  const dots = step >= 8;

  // High and low pills (desktop): above and below the plot, beside the forecast pill when there is room.
  const pillW = (text: string) => labelWidth(text) + 34;
  const tie = (side: { value: number; days: number[] }, word: [string, string], level: number) => side.days.length > 1
    ? t(TIES[word[level]!]!, { amount: c.fmt(side.value), n: side.days.length })
    : `${t(WORDS[word[level]!]!)} ${level ? f.shortDate(index.date(start + side.days[0]!)) : "· " + f.longDate(index.date(start + side.days[0]!))} · ${c.fmt(side.value)}`;
  // ◀── Prediction ──▶ over the predicted days, from the Today line to the last one (user 2026-12-07, pic/reports-trend/05).
  const fcText = fc ? t("Prediction") : "";
  const fcBox = fc ? { x: X(index.today - start) + 6, w: width - R - (X(index.today - start) + 6) } : null;
  const near = (i: number, w: number, limit: number) => Math.min(Math.max(X(i) - w / 2, 0), limit - w);
  type Pill = { x: number; w: number; text: string };
  let hiBox = null as Pill | null, loBox = null as Pill | null, rowsUp = 1;
  if (hl.labelled && !compact) {
    const limit = fcBox ? fcBox.x - 8 : width - R;
    for (let level = 0; level <= 1 && !hiBox; level++) { const text = tie(hl.high, ["Highest", "High"], level), w = pillW(text), x = near(hl.high.days[0]!, w, limit); if (x >= 0) hiBox = { x, w, text }; }
    if (!hiBox && fcBox) { rowsUp = 2; const text = tie(hl.high, ["Highest", "High"], 0), w = pillW(text); hiBox = { x: near(hl.high.days[0]!, w, width - R), w, text }; }
    for (let level = 0; level <= 1 && !loBox; level++) { const text = tie(hl.low, ["Lowest", "Low"], level), w = pillW(text), x = near(hl.low.days[0]!, w, width - R); if (x >= 0) loBox = { x, w, text }; }
  }
  const TOP = compact ? (fc ? 34 : 12) : rowsUp === 2 ? 76 : 48, B = loBox ? 62 : 28, plotH = height - TOP - B;
  const peak = Math.max(...hl.imported.map((i) => win(i)!), ...prev.filter((v): v is number => v !== null), ...(fc ? fc.days : []));
  const yTop = niceTop(peak * 1.02);
  const Y = (v: number) => TOP + (1 - v / yTop) * plotH;
  const r2 = (v: number) => Number(v.toFixed(2));
  const parts: ReactNode[] = [];
  let k = 0;
  const add = (node: ReactNode) => parts.push(<g key={k++}>{node}</g>);

  for (const share of compact ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]) {
    const v = yTop * share;
    add(<><line className="tg-grid" x1={L} x2={width - R} y1={r2(Y(v))} y2={r2(Y(v))} /><text className="tg-axis" x={L - 8} y={r2(Y(v) + 4)} textAnchor="end">{f.axis(v)}</text></>);
  }
  const todayX = fc ? X(today - start) : null;
  const todayText = t("Today");
  const axis = ticks({
    slots, short, x: X, left: L, right: width - R, todayX, todayText,
    label: (i) => short ? f.tick(index.date(start + i)) : f.tickDate(index.date(start + i)),
    isMonday: (i) => weekdayOf(index.date(start + i)) === 1,
    // The squeezed forecast days keep only their last label.
    only: (i) => i < len || i === slots - 1,
  });
  for (const tick of axis) add(<>
    <line className="tg-vgrid" x1={r2(tick.x)} x2={r2(tick.x)} y1={TOP} y2={TOP + plotH} />
    {tick.shown && <text className="tg-axis" x={r2(tick.x)} y={height - 8} textAnchor={tick.anchor}>{tick.text}</text>}
  </>);
  // Days with no POS import (hatched), and days an import covers with no receipt: the shop was closed (plain).
  // A run that reaches today stops at the Today line.
  const gaps = [
    ...runs(Array.from({ length: len }, (_, i) => win(i) === null && !index.closed(start + i) ? 1 : null)).map((g) => ({ g, closed: false })),
    ...runs(Array.from({ length: len }, (_, i) => win(i) === null && index.closed(start + i) ? 1 : null)).map((g) => ({ g, closed: true })),
  ];
  for (const { g: gap, closed } of gaps) {
    const half = slots > 1 ? step / 2 : 0, toToday = start + gap.at(-1)! === today;
    const x0 = Math.max(L, X(gap[0]!) - half), x1 = toToday && fc ? X(gap.at(-1)!) : Math.min(width - R, X(gap.at(-1)!) + half);
    const label = t(closed ? "Shop closed" : toToday ? "Not imported yet" : "Not imported"), w = labelWidth(label) + 14, lx = (x0 + x1) / 2 - w / 2;
    add(<>
      <rect className={closed ? "tg-closed" : "tg-gap"} x={r2(x0)} y={TOP} width={r2(Math.max(0, x1 - x0))} height={plotH} />
      {!compact && x1 - x0 >= w + 12 && <><rect className="tg-gap-pill" x={r2(lx)} y={TOP + 4} width={r2(w)} height={20} rx={10} /><text className="tg-gap-text" x={r2(lx + w / 2)} y={TOP + 18} textAnchor="middle">{label}</text></>}
    </>);
  }
  if (todayX !== null) add(<>
    <line className="tg-today" x1={r2(todayX)} x2={r2(todayX)} y1={TOP} y2={TOP + plotH} />
    <text className="tg-today-text" x={r2(todayX)} y={height - 8} textAnchor={width - R - todayX < 22 ? "end" : "middle"}>{todayText}</text>
  </>);
  if (fc && fcBox) {
    const xs = fc.days.map((_, j) => X(today - start + 1 + j));
    const pts = fc.days.map((v, j) => [xs[j]!, Y(v)] as [number, number]);
    const py = compact ? 4 : rowsUp === 2 ? TOP - 66 : TOP - 38, my = py + 11;
    const x0 = fcBox.x, x1 = fcBox.x + fcBox.w, pw = labelWidth(fcText) + 22, cx = (x0 + x1) / 2;
    // The pill stays inside the chart; the arrows show only when there is room on both sides of it.
    const px = Math.min(Math.max(cx - pw / 2, 0), width - pw), arrows = px - x0 >= 14 && x1 - (px + pw) >= 14;
    add(<>
      <rect className="tg-fc-band" x={r2(todayX!)} y={TOP} width={r2(x1 - todayX!)} height={plotH} />
      <path className="tg-fc" d={linePath(pts)} />
      {fc.days.map((_, j) => <circle key={j} className="tg-fc-dot" cx={r2(xs[j]!)} cy={r2(pts[j]![1])} r={3.5} />)}
      {arrows && <>
        <path className="tg-fc-bracket" d={`M${r2(x0)},${my} H${r2(px - 4)} M${r2(px + pw + 4)},${my} H${r2(x1)}`} />
        <path className="tg-fc-arrow" d={`M${r2(x0)},${my} l7,-4.5 v9 z M${r2(x1)},${my} l-7,-4.5 v9 z`} />
        <path className="tg-fc-edge" d={`M${r2(x1)},${my + 5} V${TOP + plotH}`} />
      </>}
      <rect className="tg-fc-pill" x={r2(px)} y={py} width={r2(pw)} height={22} rx={11} />
      <text className="tg-fc-text" x={r2(px + pw / 2)} y={py + 15} textAnchor="middle">{fcText}</text>
    </>);
  }
  if (compare) for (const run of runs(prev)) add(<>
    <path className="tg-prev" d={linePath(run.map((i) => [X(i), Y(prev[i]!)]))} />
    {dots && run.map((i) => <circle key={i} className="tg-prev-dot" cx={r2(X(i))} cy={r2(Y(prev[i]!))} r={2.5} />)}
  </>);
  const main: Series = Array.from({ length: len }, (_, i) => win(i));
  for (const run of runs(main)) {
    const p = run.map((i) => [X(i), Y(main[i]!)] as [number, number]), d = linePath(p);
    add(<>
      {p.length > 1 && <path className="tg-area" d={`${d} L${r2(p.at(-1)![0])},${r2(Y(0))} L${r2(p[0]![0])},${r2(Y(0))} Z`} />}
      <path className="tg-line" d={d} />
      {dots && p.map(([x, y], j) => <circle key={j} className="tg-line-dot" cx={r2(x)} cy={r2(y)} r={3} />)}
    </>);
  }
  if (hl.imported.length === 1) { const i = hl.imported[0]!; add(<circle className="tg-single" cx={r2(X(i))} cy={r2(Y(win(i)!))} r={5} />); }
  const lead = (d: string) => <path className="tg-lead" d={d} />;
  const pill = (b: { x: number; w: number; text: string }, y: number, hi: boolean) => <>
    <rect className={hi ? "tg-pill-hi" : "tg-pill-lo"} x={r2(b.x)} y={y} width={r2(b.w)} height={22} rx={11} />
    <circle className={hi ? "tg-mark-hi" : "tg-mark-lo"} cx={r2(b.x + 13)} cy={y + 11} r={4} />
    <text className={hi ? "tg-pill-hi-text" : "tg-pill-lo-text"} x={r2(b.x + 24)} y={y + 15}>{b.text}</text>
  </>;
  if (hiBox) {
    const i = hl.high.days[0]!, px = X(i), cx = hiBox.x + hiBox.w / 2;
    add(<>{hl.high.days.length === 1 && lead(px >= hiBox.x + 14 && px <= hiBox.x + hiBox.w - 14
      ? `M${r2(px)},${r2(Y(win(i)!) - 7)} V${TOP - 16}` : `M${r2(px)},${r2(Y(win(i)!) - 7)} V${TOP - 10} H${r2(cx)} V${TOP - 16}`)}{pill(hiBox, TOP - 38, true)}</>);
  }
  if (loBox) {
    const i = hl.low.days[0]!, px = X(i), cx = loBox.x + loBox.w / 2, py = TOP + plotH + 8;
    add(<>{hl.low.days.length === 1 && lead(px >= loBox.x + 14 && px <= loBox.x + loBox.w - 14
      ? `M${r2(px)},${r2(Y(win(i)!) + 7)} V${py}` : `M${r2(px)},${r2(Y(win(i)!) + 7)} V${py - 3} H${r2(cx)} V${py}`)}{pill(loBox, py, false)}</>);
  }
  // Tied days are marked up to 3; beyond that the pill's "on N days" says it.
  if (hl.labelled) for (const [side, hi] of [[hl.high, true], [hl.low, false]] as const) {
    if (side.days.length <= 3) for (const i of side.days) add(<circle className={hi ? "tg-tie-hi" : "tg-tie-lo"} cx={r2(X(i))} cy={r2(Y(win(i)!))} r={side.days.length > 1 ? 4 : 5} />);
  }
  // The day being read: a crosshair and a ring, so a gold or hollow mark under it stays visible.
  if (fc && c.active !== null && c.active >= len) {
    const j = c.active - len, x = X(c.active), v = fc.days[j]!;
    add(<><line className="tg-cross" x1={r2(x)} x2={r2(x)} y1={TOP} y2={TOP + plotH} /><circle className="tg-ring" cx={r2(x)} cy={r2(Y(v))} r={8} /></>);
  } else if (c.active !== null && c.active < len && win(c.active) !== null) {
    const x = X(c.active);
    add(<><line className="tg-cross" x1={r2(x)} x2={r2(x)} y1={TOP} y2={TOP + plotH} /><circle className="tg-ring" cx={r2(x)} cy={r2(Y(win(c.active)!))} r={8} /></>);
  }
  return <svg className="trend-svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
    <defs>
      <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="tg-fill-top" /><stop offset="1" className="tg-fill-bottom" /></linearGradient>
      <pattern id="trend-hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line className="tg-hatch" x1="0" y1="0" x2="0" y2="6" /></pattern>
    </defs>
    {parts}
  </svg>;
}

/** Where each week or month sits: edge to edge, like the days. */
function bucketAxis(width: number, compact: boolean, n: number) {
  const { left: L, right: R } = margins(compact), plot = width - L - R;
  const step = n === 1 ? 0 : plot / (n - 1);
  return { slots: n, step, X: (i: number) => n === 1 ? L + plot / 2 : L + i * step };
}

type BucketChartInput = {
  width: number; compact: boolean; points: Bucket[]; unit: "week" | "month"; index: ReturnType<typeof trendIndex>; compare: boolean;
  active: number | null; f: Formats; t: (key: string, values?: Record<string, string | number>) => string; fmt: (v: number) => string;
  label: (b: Bucket) => string;
  /** Next month's forecast after the actual (pic/reports-trend/09): its points from slot `slot0`, `slots` in all. */
  fc: { points: ForecastBucket[]; slot0: number; slots: number; month: string; label: string } | null;
};

/**
 * 6 months and 1 year, one point per week or month (user 2026-12-07, pic/reports-trend/08): the line joins the whole
 * ones; a part one (cut by the range, or a day not imported) is a hollow dot on a dashed end, so it never reads as a drop.
 */
function drawBuckets(c: BucketChartInput): ReactNode {
  const { width, compact, points, unit, index, compare, f, t } = c;
  const height = compact ? 240 : 340;
  const { left: L, right: R } = margins(compact);
  const fc = c.fc;
  const { slots, step, X } = bucketAxis(width, compact, fc ? fc.slots : points.length);
  const whole: Series = points.map((b) => b.complete ? b.value : null);
  const fcValue = (slot: number) => fc && slot >= fc.slot0 ? fc.points[slot - fc.slot0]?.value ?? null : null;
  const prev: Series = compare ? points.map((b) => b.complete ? b.prev : null) : [];
  const dots = step >= 8;
  const hl = bucketHighLow(points);
  const [hiWord, loWord] = unit === "month" ? ["Highest month", "Lowest month"] : ["Highest week", "Lowest week"];
  type Pill = { i: number; x: number; w: number; text: string };
  const box = (i: number, word: string): Pill => {
    const text = `${t(word)} · ${c.label(points[i]!)} · ${c.fmt(points[i]!.value!)}`, w = labelWidth(text) + 34;
    return { i, w, text, x: Math.min(Math.max(X(i) - w / 2, 0), width - R - w) };
  };
  const hiBox = hl && !compact ? box(hl.high, hiWord) : null, loBox = hl && !compact ? box(hl.low, loWord) : null;
  const TOP = compact ? 12 : 48, B = loBox ? 62 : 28, plotH = height - TOP - B;
  const peak = Math.max(...points.map((b) => b.value ?? 0), ...prev.filter((v): v is number => v !== null), ...(fc ? fc.points.map((b) => b.value) : []));
  const yTop = niceTop(peak * 1.02);
  const Y = (v: number) => TOP + (1 - v / yTop) * plotH;
  const r2 = (v: number) => Number(v.toFixed(2));
  const parts: ReactNode[] = [];
  let k = 0;
  const add = (node: ReactNode) => parts.push(<g key={k++}>{node}</g>);

  for (const share of compact ? [0, 0.5, 1] : [0, 0.25, 0.5, 0.75, 1]) {
    const v = yTop * share;
    add(<><line className="tg-grid" x1={L} x2={width - R} y1={r2(Y(v))} y2={r2(Y(v))} /><text className="tg-axis" x={L - 8} y={r2(Y(v) + 4)} textAnchor="end">{f.axis(v)}</text></>);
  }
  // A month's name under its first week (the week holding its 1st–7th); January and the first label carry the year.
  const date = (i: number) => index.date(i < points.length ? points[i]!.first : fc!.points[i - fc!.slot0]!.first);
  const named = Array.from({ length: slots }, (_, i) => i).filter((i) => unit === "month" || +date(i).slice(8, 10) <= 7);
  const axis = ticks({
    slots, short: true, x: X, left: L, right: width - R, todayX: null,
    label: (i) => f.monthTick(date(i), i === named[0] || date(i).slice(5, 7) === "01"),
    isMonday: () => true, only: (i) => named.includes(i),
  });
  for (const tick of axis) add(<>
    <line className="tg-vgrid" x1={r2(tick.x)} x2={r2(tick.x)} y1={TOP} y2={TOP + plotH} />
    {tick.shown && <text className="tg-axis" x={r2(tick.x)} y={height - 8} textAnchor={tick.anchor}>{tick.text}</text>}
  </>);
  if (compare) for (const run of runs(prev)) add(<>
    <path className="tg-prev" d={linePath(run.map((i) => [X(i), Y(prev[i]!)]))} />
    {dots && run.map((i) => <circle key={i} className="tg-prev-dot" cx={r2(X(i))} cy={r2(Y(prev[i]!))} r={2.5} />)}
  </>);
  if (fc) {
    // A pale "Forecast" area from the first forecast point, a dashed gold line on from the last whole actual one, hollow
    // gold points, and a bracket over next month's (pic/reports-trend/09).
    const x0 = fc.slot0 > 0 ? X(fc.slot0) - step / 2 : L;
    const lastWhole = whole.findLastIndex((v, i) => v !== null && i < fc.slot0);
    const pts = fc.points.map((b, j) => [X(fc.slot0 + j), Y(b.value)] as [number, number]);
    const line = lastWhole >= 0 ? [[X(lastWhole), Y(whole[lastWhole]!)] as [number, number], ...pts] : pts;
    const inMonth = fc.points.map((b, j) => index.date(b.last).slice(0, 7) === fc.month ? fc.slot0 + j : -1).filter((i) => i >= 0);
    add(<>
      <rect className="tg-fc-band" x={r2(x0)} y={TOP} width={r2(width - R - x0)} height={plotH} />
      <text className="tg-fc-text" x={r2(x0 + 6)} y={TOP + 14}>{t("Forecast")}</text>
      <path className="tg-fc" d={linePath(line)} />
      {pts.map(([x, y], j) => <circle key={j} className="tg-fc-dot" cx={r2(x)} cy={r2(y)} r={3.5} />)}
      {unit === "month" && fc.points.map((b, j) => b.sold !== null && fc.slot0 + j >= points.length
        ? <circle key={"s" + j} className="tg-part" cx={r2(X(fc.slot0 + j))} cy={r2(Y(b.sold))} r={4} /> : null)}
    </>);
    if (inMonth.length) {
      const a = X(inMonth[0]!) - (inMonth.length > 1 ? 0 : 10), b = X(inMonth.at(-1)!) + (inMonth.length > 1 ? 0 : 10);
      const pw = labelWidth(fc.label) + 22, cx = (a + b) / 2, py = compact ? 4 : TOP - 38, my = py + 11;
      const px = Math.min(Math.max(cx - pw / 2, 0), width - pw), arrows = px - a >= 14 && b - (px + pw) >= 14;
      add(<>
        {arrows && <>
          <path className="tg-fc-bracket" d={`M${r2(a)},${my} H${r2(px - 4)} M${r2(px + pw + 4)},${my} H${r2(b)}`} />
          <path className="tg-fc-arrow" d={`M${r2(a)},${my} l7,-4.5 v9 z M${r2(b)},${my} l-7,-4.5 v9 z`} />
        </>}
        <rect className="tg-fc-pill" x={r2(px)} y={py} width={r2(pw)} height={22} rx={11} />
        <text className="tg-fc-text" x={r2(px + pw / 2)} y={py + 15} textAnchor="middle">{fc.label}</text>
      </>);
    }
  }
  for (const run of runs(whole)) {
    const p = run.map((i) => [X(i), Y(whole[i]!)] as [number, number]), d = linePath(p);
    add(<>
      {p.length > 1 && <path className="tg-area" d={`${d} L${r2(p.at(-1)![0])},${r2(Y(0))} L${r2(p[0]![0])},${r2(Y(0))} Z`} />}
      <path className="tg-line" d={d} />
      {(dots || p.length === 1) && p.map(([x, y], j) => <circle key={j} className="tg-line-dot" cx={r2(x)} cy={r2(y)} r={3} />)}
    </>);
  }
  points.forEach((b, i) => {
    if (b.complete || b.value === null) return;
    const x = X(i), y = Y(b.value);
    add(<>
      {[i - 1, i + 1].filter((n) => whole[n] != null).map((n) => <path key={n} className="tg-part-lead" d={`M${r2(X(n))},${r2(Y(whole[n]!))} L${r2(x)},${r2(y)}`} />)}
      <circle className="tg-part" cx={r2(x)} cy={r2(y)} r={4} />
    </>);
  });
  const lead = (d: string) => <path className="tg-lead" d={d} />;
  const pill = (b: Pill, y: number, hi: boolean) => <>
    <rect className={hi ? "tg-pill-hi" : "tg-pill-lo"} x={r2(b.x)} y={y} width={r2(b.w)} height={22} rx={11} />
    <circle className={hi ? "tg-mark-hi" : "tg-mark-lo"} cx={r2(b.x + 13)} cy={y + 11} r={4} />
    <text className={hi ? "tg-pill-hi-text" : "tg-pill-lo-text"} x={r2(b.x + 24)} y={y + 15}>{b.text}</text>
  </>;
  if (hiBox) {
    const px = X(hiBox.i), cx = hiBox.x + hiBox.w / 2, py = Y(whole[hiBox.i]!);
    add(<>{lead(px >= hiBox.x + 14 && px <= hiBox.x + hiBox.w - 14 ? `M${r2(px)},${r2(py - 7)} V${TOP - 16}` : `M${r2(px)},${r2(py - 7)} V${TOP - 10} H${r2(cx)} V${TOP - 16}`)}{pill(hiBox, TOP - 38, true)}</>);
  }
  if (loBox) {
    const px = X(loBox.i), cx = loBox.x + loBox.w / 2, py = TOP + plotH + 8, vy = Y(whole[loBox.i]!);
    add(<>{lead(px >= loBox.x + 14 && px <= loBox.x + loBox.w - 14 ? `M${r2(px)},${r2(vy + 7)} V${py}` : `M${r2(px)},${r2(vy + 7)} V${py - 3} H${r2(cx)} V${py}`)}{pill(loBox, py, false)}</>);
  }
  if (hl) {
    add(<circle className="tg-tie-hi" cx={r2(X(hl.high))} cy={r2(Y(whole[hl.high]!))} r={5} />);
    add(<circle className="tg-tie-lo" cx={r2(X(hl.low))} cy={r2(Y(whole[hl.low]!))} r={5} />);
  }
  // The week being read: a crosshair, a ring on it and, with Compare, on the previous period's.
  const a = c.active === null ? null : points[c.active];
  const af = c.active === null ? null : fcValue(c.active);
  if ((!a || a.value === null) && af !== null) {
    const x = X(c.active!);
    add(<>
      <line className="tg-cross" x1={r2(x)} x2={r2(x)} y1={TOP} y2={TOP + plotH} />
      <circle className="tg-ring" cx={r2(x)} cy={r2(Y(af))} r={8} />
    </>);
  } else if (a && a.value !== null) {
    const x = X(c.active!);
    add(<>
      <line className="tg-cross" x1={r2(x)} x2={r2(x)} y1={TOP} y2={TOP + plotH} />
      <circle className="tg-ring" cx={r2(x)} cy={r2(Y(a.value))} r={8} />
      {compare && a.complete && a.prev !== null && <circle className="tg-ring-prev" cx={r2(x)} cy={r2(Y(a.prev))} r={7} />}
    </>);
  }
  return <svg className="trend-svg" width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true">
    <defs>
      <linearGradient id="trend-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" className="tg-fill-top" /><stop offset="1" className="tg-fill-bottom" /></linearGradient>
    </defs>
    {parts}
  </svg>;
}

/** A category's line on the cards' shared scale: what the chart draws (each day, or each whole week or month). */
function spark(vals: Series, max: number): ReactNode {
  const width = 220, height = 48, len = vals.length;
  const X = (i: number) => len === 1 ? width / 2 : 1 + i * (width - 2) / (len - 1), Y = (v: number) => 3 + (1 - v / max) * (height - 6);
  return <svg className="trend-spark" viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true">
    {runs(vals.map((v) => v === null ? 1 : null)).map((g, j) => <rect key={"g" + j} className="tg-spark-gap" x={X(g[0]!) - 2} y={0} width={X(g.at(-1)!) - X(g[0]!) + 4} height={height} />)}
    {runs(vals).map((run, j) => { const p = run.map((i) => [X(i), Y(vals[i]!)] as [number, number]), d = linePath(p);
      if (p.length === 1) return <circle key={j} className="tg-spark-dot" cx={p[0]![0]} cy={p[0]![1]} r={3} />;
      return <g key={j}><path className="tg-spark-area" d={`${d} L${p.at(-1)![0]},${height} L${p[0]![0]},${height} Z`} /><path className="tg-spark-line" d={d} /></g>; })}
  </svg>;
}
