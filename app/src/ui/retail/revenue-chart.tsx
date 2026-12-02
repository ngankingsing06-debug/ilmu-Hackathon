"use client";

import { useLanguage } from "./i18n";
import { useId, useState } from "react";

export function RevenueChart({ data, formatMoney, formatDate, wide = false }: { data: { date: string; revenue: number; transactions: number }[]; formatMoney: (amount: number) => string; formatDate: (date: string) => string; wide?: boolean }) {
  const { t } = useLanguage();
  const id = useId();
  const [hover, setHover] = useState<number | null>(null);
  const width = wide ? 1120 : 680;
  const height = wide ? 190 : 215;
  const left = 65;
  const end = width - 30;
  const top = 15;
  const bottom = height - 38;
  const high = Math.max(1, ...data.map((entry) => entry.revenue));
  const step = high <= 800 ? Math.ceil(high / 80) * 20 : Math.ceil(high / 400) * 100;
  const ceiling = step * 4;
  const points = data.map((entry, index) => ({
    ...entry,
    x: left + index / Math.max(1, data.length - 1) * (end - left),
    y: bottom - (bottom - top) * entry.revenue / ceiling,
  }));
  const coordinates = points.map(({ x, y }) => `${x},${y}`).join(" ");
  const active = hover === null ? undefined : points[hover];
  const dateLabels = new Set([0, ...Array.from({ length: 6 }, (_, index) => Math.round((index + 1) * (points.length - 1) / 6))]);

  return <figure className="rp-revenue-figure">
    <div className="rp-chart-plot">
      <svg viewBox={`0 0 ${width} ${height}`} aria-labelledby={`${id}-title ${id}-desc`} role="img">
        <title id={`${id}-title`}>{t("Daily sales revenue")}</title>
        <desc id={`${id}-desc`}>{data.length} {" " + t("days of recorded sales. Exact values are available in the daily figures table.")}</desc>
        <defs><linearGradient id={`${id}-fill`} x1="0" x2="0" y1="0" y2="1" gradientUnits="objectBoundingBox"><stop stopColor="var(--rp-accent)" stopOpacity=".2"/><stop offset="1" stopColor="var(--rp-accent)" stopOpacity=".015"/></linearGradient></defs>
        {[0, 1, 2, 3, 4].map((tick) => {
          const y = bottom - (bottom - top) * tick / 4;
          return <g key={tick}><line x1={left} x2={end} y1={y} y2={y} className="rp-chart-grid" /><text x={left - 11} y={y + 4} textAnchor="end">{formatMoney(step * tick)}</text></g>;
        })}
        <polygon points={`${left},${bottom} ${coordinates} ${end},${bottom}`} fill={`url(#${id}-fill)`} />
        <polyline points={coordinates} fill="none" stroke="var(--rp-accent)" strokeWidth="2.6" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((point, index) => <g key={point.date}>
          {dateLabels.has(index) && <text className={index === 0 || index === points.length - 1 || index === Math.round((points.length - 1) / 2) ? undefined : "rp-chart-extra-label"} x={point.x} y={bottom + 24} textAnchor="middle">{formatDate(point.date)}</text>}
          {(points.length <= 14 || index === points.length - 1 || hover === index) && <circle cx={point.x} cy={point.y} r={hover === index ? 5.7 : 3.4} fill={hover === index ? "var(--rp-gold)" : "var(--rp-accent)"} stroke={hover === index ? "var(--rp-accent)" : "white"} strokeWidth="1.6" />}
        </g>)}
        {active && <line x1={active.x} x2={active.x} y1={top} y2={bottom} className="rp-chart-cursor" />}
      </svg>
      {points.map((point, index) => <button key={point.date} type="button" className="rp-chart-point"
        style={{ left: `${point.x / width * 100}%`, top: `${point.y / height * 100}%` }}
        aria-label={t("{0}, {1}, {2} transactions", [formatDate(point.date), formatMoney(point.revenue), point.transactions])}
        onMouseEnter={() => setHover(index)} onMouseLeave={() => setHover(null)} onFocus={() => setHover(index)} onBlur={() => setHover(null)}
        onClick={() => setHover(window.matchMedia("(pointer: coarse)").matches || hover !== index ? index : null)} />)}
      {active && <div className="rp-chart-tooltip" aria-hidden="true" style={{ left: `${Math.max(15, Math.min(87, active.x / width * 100))}%`, top: `${active.y / height * 100}%` }}><strong>{formatMoney(active.revenue)}</strong><span>{formatDate(active.date)} · {active.transactions} {" " + t("sales")}</span></div>}
    </div>
    <figcaption><span className="rp-chart-swatch" /> {" " + t("Retail sales") + " "}<details><summary>{t("Daily figures")}</summary><div className="rp-table-wrap"><table><thead><tr><th scope="col">{t("Date")}</th><th scope="col">{t("Revenue")}</th><th scope="col">{t("Transactions")}</th></tr></thead><tbody>{data.map((entry) => <tr key={entry.date}><th scope="row">{formatDate(entry.date)}</th><td>{formatMoney(entry.revenue)}</td><td>{entry.transactions}</td></tr>)}</tbody></table></div></details></figcaption>
  </figure>;
}

