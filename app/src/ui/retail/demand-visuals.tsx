"use client";

import { useLanguage } from "./i18n";
import { useId } from "react";
import { ProductThumb } from "./product-identity";
import { Glyph, Tag } from "./view";

type Observed = { date: string; units: number };
type Prediction = Observed & { low: number; high: number };

export function DemandTimeline({ observed = [], prediction = [], formatDate, formatUnits }: {
  observed?: Observed[]; prediction?: Prediction[]; formatDate: (value: string) => string; formatUnits: (value: number) => string;
}) {
  const { t } = useLanguage();
  const title = useId();
  const history = [...observed].sort((a, b) => a.date.localeCompare(b.date));
  const forecasts = [...prediction].sort((a, b) => a.date.localeCompare(b.date));
  const rows = [...history, ...forecasts];
  if (rows.length < 2) return null;
  const start = Math.min(...rows.map((point) => Date.parse(point.date)));
  const end = Math.max(...rows.map((point) => Date.parse(point.date)));
  const maximum = Math.max(1, ...history.map((point) => point.units), ...forecasts.map((point) => point.high));
  const x = (point: Observed) => 47 + (Date.parse(point.date) - start) / Math.max(1, end - start) * 740;
  const y = (units: number) => 148 - units / maximum * 126;
  const points = (values: Observed[]) => values.map((point) => `${x(point)},${y(point.units)}`).join(" ");
  const band = [...forecasts.map((point) => `${x(point)},${y(point.high)}`), ...[...forecasts].reverse().map((point) => `${x(point)},${y(point.low)}`)].join(" ");
  return <figure className="rp-demand-timeline" aria-labelledby={title}>
    <figcaption id={title}>{forecasts.length ? t("Observed sales and daily forecast") : t("Observed sales by day")}</figcaption>
    <svg viewBox="0 0 820 181" aria-hidden="true">
      {[0, .25, .5, .75, 1].map((tick) => <g key={tick}><line x1={47} x2={795} y1={y(maximum * tick)} y2={y(maximum * tick)} className="rp-chart-grid" /><text x={41} y={y(maximum * tick) + 4} textAnchor="end">{formatUnits(maximum * tick)}</text></g>)}
      {forecasts.length > 0 && <><polygon points={band} className="rp-demand-band" /><polyline points={points(forecasts)} className="rp-demand-forecast" /></>}
      {history.length > 0 && <polyline points={points(history)} className="rp-demand-observed" />}
      <text x={47} y={171}>{formatDate(new Date(start).toISOString().slice(0, 10))}</text>
      <text x={790} y={171} textAnchor="end">{formatDate(new Date(end).toISOString().slice(0, 10))}</text>
    </svg>
    <div className="rp-chart-legend"><span><i /> {" " + t("Observed units")}</span>{forecasts.length > 0 && <><span><i className="rp-legend-forecast" /> {" " + t("Forecast units")}</span><span><i className="rp-legend-range" /> {" " + t("Estimated range")}</span></>}</div>
    <details><summary>{t("View daily figures")}</summary><table aria-label={t("Daily demand figures")}>
      <thead><tr><th scope="col">{t("Date")}</th><th scope="col">{t("Source")}</th><th scope="col">{t("Units")}</th><th scope="col">{t("Estimated range")}</th></tr></thead>
      <tbody>{history.map((row) => <tr key={`observed-${row.date}`}><th scope="row">{formatDate(row.date)}</th><td>{t("Observed")}</td><td>{formatUnits(row.units)}</td><td>—</td></tr>)}
        {forecasts.map((row) => <tr key={`forecast-${row.date}`}><th scope="row">{formatDate(row.date)}</th><td>{t("Forecast")}</td><td>{formatUnits(row.units)}</td><td>{formatUnits(row.low)}–{formatUnits(row.high)}</td></tr>)}</tbody>
    </table></details>
  </figure>;
}

type BasketItem = { key: string; name: string; detail?: string; photo?: string | null };
export function BasketRelationship({ antecedent, consequent, lift, confidence, support, baskets }: {
  antecedent: BasketItem[]; consequent: BasketItem; lift: string; confidence: string; support: string; baskets: string;
}) {
  const { t } = useLanguage();
  const tile = (item: BasketItem) => <div className="rp-basket-item" key={item.key}><ProductThumb name={item.name} src={item.photo} large /><strong>{item.name}</strong>{item.detail && <small>{item.detail}</small>}</div>;
  return <div className="rp-basket-feature">
    <div className="rp-basket-relationship">
      <div><h3>{t("When a basket contains")}</h3><div className="rp-basket-pair">{antecedent.map(tile)}</div></div>
      <span className="rp-basket-arrow"><Glyph name="arrow" size={22} /></span>
      <div><h3>{t("It also tends to contain")}</h3>{tile(consequent)}</div>
    </div>
    <dl className="rp-basket-evidence">
      <div><dt>{t("Lift")}</dt><dd>{lift}</dd></div><div><dt>{t("Confidence")}</dt><dd>{confidence}</dd></div>
      <div><dt>{t("Support")}</dt><dd>{support}</dd></div><div><dt>{t("Matching baskets")}</dt><dd>{baskets}</dd></div>
    </dl>
    <p className="rp-muted">{t("Lift compares the observed purchase frequency with the item’s usual purchase frequency. Test the proposed offer before changing prices.")}</p>
  </div>;
}

export function SourceTag({ source }: { source?: "ai" | "analytics" }) {
  const { t } = useLanguage();
  return source === "ai" ? <Tag tone="violet"><Glyph name="sparkle" size={13} /> {" " + t("AI output")}</Tag> : source === "analytics" ? <Tag tone="blue">{t("Recorded analytics")}</Tag> : null;
}
