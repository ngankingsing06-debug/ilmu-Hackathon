"use client";

import Link from "next/link";
import { useState } from "react";
import { Icon } from "../icons";
import { localeTags, translate, type Locale } from "../locale";

type Metric = "revenue" | "receipts" | "units";
type Period = { from: string; to: string };
type Day = { date: string; revenue: number; receipts: number; units: number };
const metrics: { key: Metric; label: string }[] = [
  { key: "revenue", label: "Revenue" }, { key: "receipts", label: "Receipts" }, { key: "units", label: "Selling packs" },
];
const dayMs = 86_400_000;
const epoch = (date: string) => Date.parse(date + "T00:00:00Z");
const dateAt = (period: Period, index: number) => new Date(epoch(period.from) + dayMs * index).toISOString().slice(0, 10);

function plotPath(values: (number | null)[], x: (i: number) => number, y: (value: number) => number) {
  return values.map((value, i) => value === null ? "" : `${i && values[i - 1] !== null ? "L" : "M"}${x(i)},${y(value)}`).join(" ");
}

function plotArea(values: (number | null)[], x: (i: number) => number, y: (value: number) => number) {
  const baseline = y(0);
  let path = "";
  values.forEach((value, i) => {
    if (value === null) return;
    if (values[i - 1] == null) path += `M${x(i)},${baseline} `;
    path += `L${x(i)},${y(value)} `;
    if (values[i + 1] == null) path += `L${x(i)},${baseline} Z `;
  });
  return path;
}

export function SalesTrends({ daily, period, previous, previousPeriod, locale, lostRevenue, scope, dashboard = false }: {
  daily: Day[]; period: Period; previous?: Day[]; previousPeriod?: Period; locale: Locale;
  lostRevenue?: string | null; scope?: string; dashboard?: boolean;
}) {
  const [metric, setMetric] = useState<Metric>("revenue");
  const [compare, setCompare] = useState(false);
  const [active, setActive] = useState<number | null>(null);
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const number = new Intl.NumberFormat(localeTags[locale], { maximumFractionDigits: 1 });
  const percent = new Intl.NumberFormat(localeTags[locale], { style: "percent", maximumFractionDigits: 1, signDisplay: "exceptZero" });
  const money = new Intl.NumberFormat(localeTags[locale], { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const date = new Intl.DateTimeFormat(localeTags[locale], { day: "numeric", month: "short", timeZone: "UTC" });
  const days = Math.round((epoch(period.to) - epoch(period.from)) / dayMs) + 1;
  const currentMap = new Map(daily.map(row => [row.date, row]));
  const previousMap = new Map(previous?.map(row => [row.date, row]));
  const series = Array.from({ length: days }, (_, i) => currentMap.get(dateAt(period, i)) ?? null);
  const prior = previousPeriod ? series.map((_, i) => previousMap.get(dateAt(previousPeriod, i)) ?? null) : [];
  const comparable = series.flatMap((row, i) => row && prior[i] ? [[row, prior[i]] as const] : []);
  const canCompare = comparable.length >= Math.min(3, days);
  const showCompare = compare && canCompare;
  const values = series.map(row => row?.[metric] ?? null);
  const historical = prior.map(row => row?.[metric] ?? null);
  const max = Math.max(1, ...values.map(v => v ?? 0), ...(showCompare ? historical.map(v => v ?? 0) : []));
  const magnitude = Math.pow(10, Math.floor(Math.log10(max / 4)));
  const step = ([1, 2, 2.5, 5, 10].find(n => n * magnitude >= max / 4) ?? 10) * magnitude;
  const top = step * 4;
  const x = (i: number) => days === 1 ? 300 : Number((8 + i * 584 / (days - 1)).toFixed(2));
  const y = (v: number) => Number((193 - v / top * 185).toFixed(2));
  const activeDay = active === null ? null : dateAt(period, active);
  const chartLabel = t(metrics.find(item => item.key === metric)!.label);
  const amount = (value: number, key = metric) => key === "revenue" ? "RM " + money.format(value) : number.format(value);
  const hasGap = daily.length < days;
  const points = dashboard ? 7 : days > 31 ? 4 : 5;
  function inspectPoint(event: React.PointerEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    const slot = Math.round(((event.clientX - rect.left) / rect.width * 600 - 8) / 584 * (days - 1));
    setActive(Math.max(0, Math.min(days - 1, slot)));
  }
  const tickIndexes = [...new Set(Array.from({ length: points }, (_, i) => Math.round(i * (days - 1) / (points - 1))))];

  const metricControl = <div className="metric-control" role="group" aria-label={t("Sales metric")}>
    {metrics.map(({ key, label }) => <button key={key} type="button" aria-pressed={metric === key} onClick={() => setMetric(key)}>{t(label)}</button>)}
  </div>;

  return (
    <section className={dashboard ? "performance dashboard-performance" : "performance"} aria-labelledby={dashboard ? "today-sales-performance" : "report-trend-title"}>
      {!dashboard && <dl className="performance-kpis">
        {metrics.map(({ key, label }) => {
          const total = daily.reduce((sum, row) => sum + row[key], 0);
          const matchingTotal = comparable.reduce((sum, [row]) => sum + row[key], 0);
          const priorTotal = comparable.reduce((sum, [, row]) => sum + row[key], 0);
          return <div key={key}><dt>{t(label)}</dt><dd>{daily.length ? amount(total, key) : "—"}</dd>
            {canCompare && priorTotal > 0 && <small>{t("{change} vs prior · {count} matched days", {
              change: percent.format((matchingTotal - priorTotal) / priorTotal), count: comparable.length,
            })}</small>}
          </div>;
        })}
        <div className="performance-estimate"><dt>{t("Estimated lost revenue")}</dt><dd>{lostRevenue ?? "—"}</dd></div>
      </dl>}
      <div className="card performance-chart">
        <header className="performance-head">
          <div>
            <h2 className="heading" id={dashboard ? "today-sales-performance" : "report-trend-title"}>{t(dashboard ? "Sales performance" : "Sales trend")}</h2>
            <p className="caption">{scope ? t(scope) + " · " : ""}{date.format(new Date(period.from))} – {date.format(new Date(period.to))}</p>
          </div>
          {dashboard ? (
            <div className="dashboard-chart-tools">
              {metricControl}
              <Link href="/owner/workspace?view=reports" className="dashboard-report-link">{t("View report")} <Icon name="right" size={15} /></Link>
            </div>
          ) : metricControl}
        </header>
        {daily.length > 0 ? (
          <>
            <div className="chart-meta">
              <span className="chart-unit">{chartLabel}{metric === "revenue" && " · RM"}</span>
              {!dashboard && canCompare && <label className="chart-compare"><input type="checkbox" checked={compare} onChange={event => setCompare(event.target.checked)} /> {t("Compare previous period")}</label>}
            </div>
            <div className="sales-plot">
              <div className="sales-y-axis" aria-hidden="true">{[4, 3, 2, 1, 0].map(i => <span key={i}>{number.format(i * step)}</span>)}</div>
              <div className="sales-plot-region">
              <svg className="sales-plot-svg" viewBox="0 0 600 200" preserveAspectRatio="none" tabIndex={0}
                role="group" aria-label={t("Use arrow keys to inspect daily values")}
                onPointerMove={inspectPoint}
                onPointerDown={inspectPoint}
                onPointerLeave={event => { if (event.pointerType === "mouse") setActive(null); }}
                onBlur={() => setActive(null)}
                onFocus={() => setActive(i => i ?? Math.max(0, values.findLastIndex(v => v !== null)))}
                onKeyDown={event => {
                  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
                  event.preventDefault();
                  setActive(i => Math.max(0, Math.min(days - 1, (i ?? 0) + (event.key === "ArrowRight" ? 1 : -1))));
                }}>
                {dashboard && <path className="dashboard-plot-area" d={plotArea(values, x, y)} />}
                {[0, 1, 2, 3, 4].map(i => <line key={i} x1={0} x2={600} y1={y(i * step)} y2={y(i * step)} className="plot-gridline" />)}
                {showCompare && <path className="plot-previous" d={plotPath(historical, x, y)} />}
                <path className="plot-current" d={plotPath(values, x, y)} />
                {!dashboard && values.map((value, i) => value !== null && (days <= 14 || active === i || values[i - 1] == null && values[i + 1] == null)
                  ? <circle key={i} className="plot-point" cx={x(i)} cy={y(value)} r={active === i ? 4 : 2.5} /> : null)}
                {active !== null && <line className="plot-cursor" x1={x(active)} x2={x(active)} y1={8} y2={193} />}
              </svg>
                {dashboard && values.map((value, i) => value === null ? null : (
                  <span key={i} className="dashboard-plot-point" aria-hidden="true" data-active={active === i}
                    style={{ insetInlineStart: `${x(i) / 6}%`, insetBlockStart: `${y(value) / 2}%` }} />
                ))}
                {activeDay && active !== null && <output className="plot-tooltip" role="status" style={{ insetInlineStart: `clamp(77px, ${x(active) / 6}%, calc(100% - 77px))` }}>
                  <b>{date.format(new Date(activeDay))} · {values[active] == null ? t("No POS import") : amount(values[active])}</b>
                  {showCompare && previousPeriod && <span>{date.format(new Date(dateAt(previousPeriod, active)))} · {historical[active] == null ? t("No POS import") : amount(historical[active])}</span>}
                </output>}
              </div>
              <div className="sales-x-axis" aria-hidden="true">{tickIndexes.map(i =>
                <span key={i} style={dashboard ? { insetInlineStart: `${x(i) / 6}%` } : undefined}>{date.format(new Date(dateAt(period, i)))}</span>)}</div>
            </div>
            {(!dashboard || hasGap) && <div className="chart-readout caption">
              {hasGap && <span>{t("Missing POS days are shown as gaps.")}</span>}
              {showCompare && <span className="chart-legend">{t("Previous period")}</span>}
            </div>}
          </>
        ) : <p className="caption">{t("No sales recorded for this period.")}</p>}
      </div>
    </section>
  );
}
