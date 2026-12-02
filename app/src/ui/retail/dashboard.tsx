"use client";

import { useLanguage, useSampleFormat } from "./i18n";
import { useMemo, useState, type ReactNode } from "react";
import { NotificationPriorities } from "./notifications";
import { insightHref } from "./navigation";
import { RevenueChart } from "./revenue-chart";
import { basketRules, forecastProducts, salesSeries, salesSummary } from "../../retail/development/analytics";
import { DEMO_TODAY, incomingStatuses, inventoryRows, shiftDate, type DemoState } from "../../retail/development/model";
import { Empty, Glyph, PageHead, Panel, Tag, type ScreenProps } from "./view";
import { ProductIdentity, ProductThumb } from "./product-identity";

const dateObject = (date: string) => new Date(`${date}T00:00:00Z`);

function Metric({ label, value, detail, icon, color }: { label: string; value: string; detail: ReactNode; icon: string; color: string }) {
  const { t } = useLanguage();
  return <section className="rp-metric">
    <div className="rp-metric-top"><h2>{t(label)}</h2><span className={`rp-tile rp-tile-${color}`}><Glyph name={icon} size={18} /></span></div>
    <strong>{value}</strong><p>{detail}</p>
  </section>;
}

export function SalesPerformance({ state, fixedDays, wide = false }: { state: DemoState; fixedDays?: number; wide?: boolean }) {
  const { money, dayLabel } = useSampleFormat();
  const { t } = useLanguage();
  const [chartDays, setDays] = useState(7);
  const days = fixedDays ?? chartDays;
  const data = useMemo(() => salesSeries(state, days), [state, days]);
  const total = data.reduce((sum, day) => sum + day.revenue, 0);
  return <Panel className="rp-performance" title={t("Sales performance")} description={t("Revenue recorded by day")}
    action={fixedDays === undefined && <label className="rp-range"><span className="rp-sr-only">{t("Sales chart period")}</span><Glyph name="calendar" size={15} /><select value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={7}>{t("Last 7 days")}</option><option value={14}>{t("Last 14 days")}</option><option value={30}>{t("Last 30 days")}</option></select></label>}>
    <div className="rp-chart-total"><strong>{money(total)}</strong><span>{dayLabel(shiftDate(DEMO_TODAY, 1 - days))} – {dayLabel(DEMO_TODAY)}</span></div>
    <RevenueChart data={data} formatMoney={money} formatDate={dayLabel} wide={wide} />
  </Panel>;
}

export function Dashboard({ state, role }: ScreenProps) {
  const { money, number, percent, dayLabel, longDate } = useSampleFormat();
  const { t } = useLanguage();
  const isOwner = role === "owner";
  const rows = useMemo(() => inventoryRows(state).filter(({ product }) => product.active), [state]);
  const forecast = useMemo(() => isOwner ? forecastProducts(state) : [], [state, isOwner]);
  const rules = useMemo(() => isOwner ? basketRules(state) : [], [state, isOwner]);
  const today = salesSummary(state, 1);
  const past = salesSummary(state, 7);
  const yesterday = salesSeries(state, 2)[0]?.revenue ?? 0;
  const change = yesterday > 0 ? (today.revenue - yesterday) / yesterday : null;
  const low = rows.filter(({ status }) => status === "Low stock" || status === "Out of stock");
  const expired = rows.filter((row) => row.expiring > 0);
  const openOrders = state.orders.filter(({ status }) => status !== "Received" && status !== "Cancelled");
  const urgent = rows.filter((row) => row.stock === 0 || row.status === "Low stock" || row.expiring || row.status === "Overstock").sort((a, b) => a.stock - b.stock);
  const rising = forecast.filter(({ change }) => change !== null && change > 0).sort((a, b) => (b.change ?? 0) - (a.change ?? 0))[0];
  const association = rules.find((rule) => rule.antecedent.length > 1) ?? rules[0];
  const budget = rows.reduce((sum, row) => sum + row.value, 0);
  const receivingOrders = openOrders.filter(({ status }) => incomingStatuses.has(status));

  return <>
    <PageHead title={t("Business overview")} description={t("Your shop at a glance · {0}", [longDate.format(dateObject(DEMO_TODAY))])}
      action={<>{isOwner && <a className="rp-btn rp-outline" href="#reports"><Glyph name="chart" size={17} /> {" " + t("View reports")}</a>}<a className="rp-inline-link" href="#sales/integration">{t("Sales data sources")}</a></>} />
    <div className="rp-metrics">
      <Metric label={t("Sales today")} value={money(today.revenue)} icon="wallet" color="blue" detail={<>{change !== null ? <span className={change >= 0 ? "rp-positive" : "rp-negative"}>{change >= 0 && "+"}{percent.format(change)}</span> : null} {change !== null ? t("vs yesterday") : t("{0} transactions", [today.transactions])}</>} />
      <Metric label={isOwner ? t("Inventory value") : t("Expiry checks")} value={isOwner ? money(budget) : number.format(expired.length)} detail={t(isOwner ? "Available stock at cost" : "Products expiring within 7 days")} icon="layers" color="violet" />
      <Metric label={t("Active products")} value={number.format(rows.length)} detail={<><span className="rp-warning-text">{t("{0} low or out of stock", [number.format(low.length)])}</span> · {t("{0} categories", [number.format(new Set(rows.map(({ product }) => product.category)).size)])}</>} icon="box" color="green" />
      <Metric label={isOwner ? t("Open purchase orders") : t("Incoming deliveries")} value={number.format(isOwner ? openOrders.length : receivingOrders.length)} detail={isOwner ? t("{0} awaiting review", [openOrders.filter(({ status }) => status === "Pending Confirmation" || status === "Draft").length]) : t("Available for receiving")} icon="clipboard" color="amber" />
    </div>
    <div className="rp-overview-main">
      <section className="rp-brief" aria-labelledby="rp-brief-title">
        <div className="rp-brief-head"><span className="rp-tile"><Glyph name={isOwner ? "sparkle" : "clipboard"} size={19} /></span><Tag tone="violet">{t("Sample records")}</Tag></div>
        <h2 id="rp-brief-title">{t("Today’s tasks")}</h2>
        <NotificationPriorities />
        <div className="rp-brief-list">
          {isOwner && rising && <a href={insightHref("forecast", rising.product.id)}><span className="rp-brief-icon"><Glyph name="trend" size={18} /></span><span><strong>{t("{0} demand", [rising.product.name])}</strong><small>{t("Estimated {0} {1} · +{2} vs prior week", [number.format(rising.predictedDemand ?? 0), rising.product.unit, percent.format(rising.change ?? 0)])}</small></span><Glyph name="chevron" size={16} /></a>}
          <a href={isOwner ? "#optimization" : "#inventory"}><span className="rp-brief-icon rp-brief-amber"><Glyph name="alert" size={18} /></span><span><strong>{isOwner ? t("Stock actions") : t("{0} low-stock alerts", [number.format(low.length)])}</strong><small>{t("{0} products have batches expiring within 7 days", [number.format(expired.length)])}</small></span><Glyph name="chevron" size={16} /></a>
          {isOwner && association
            ? <a href={insightHref("basket", association.consequent.id)}><span className="rp-brief-icon rp-brief-mint"><Glyph name="box" size={18} /></span><span><strong>{t("Find products to promote together")}</strong><small>{t("Review the association with {0}", [association.consequent.name])}</small></span><Glyph name="chevron" size={16} /></a>
            : <a href="#orders"><span className="rp-brief-icon rp-brief-mint"><Glyph name="truck" size={18} /></span><span><strong>{t("{0} incoming orders", [number.format(receivingOrders.length)])}</strong><small>{t("Check and record actual quantities on arrival")}</small></span><Glyph name="chevron" size={16} /></a>}
        </div>
        <a className="rp-brief-action" href={isOwner ? "#purchasing" : "#orders"}>{isOwner ? t("Review purchasing") : t("Open receiving")}<Glyph name="arrow" size={16} /></a>
      </section>
      <SalesPerformance state={state} wide />
    </div>
    <div className="rp-dashboard-grid rp-dashboard-lower">
      <Panel title={t("Inventory watchlist")} description={t("Stock and expiry exceptions")} action={<a className="rp-inline-link" href="#inventory">{t("View inventory") + " "}<Glyph name="arrow" size={15} /></a>}>
        {urgent.length ? <div className="rp-table-wrap"><table><thead><tr><th scope="col">{t("Product")}</th><th scope="col">{t("Available")}</th><th scope="col">{t("Status")}</th></tr></thead><tbody>{urgent.slice(0, 5).map(({ product, stock, status, expiring }) => <tr key={product.id}>
          <th scope="row"><ProductIdentity name={product.name} detail={[product.brand, product.packaging, product.sku].filter(Boolean).join(" · ")} src={product.image} /></th>
          <td>{number.format(stock)} {product.unit}</td><td><Tag tone={status === "Out of stock" ? "red" : status === "Overstock" ? "violet" : "amber"}>{status === "In stock" && expiring ? t("Expiring soon") : status}</Tag></td>
        </tr>)}</tbody></table></div> : <Empty title={t("No inventory exceptions")} description={t("Available stock and expiry dates are within their thresholds.")} />}
      </Panel>
      <Panel title={t("Best sellers")} description={t("By quantity · last 7 days")} action={<a className="rp-inline-link" href="#sales/products">{t("View sales") + " "}<Glyph name="arrow" size={15} /></a>}>
        {past.bestSellers.length ? <ol className="rp-rank-list">{past.bestSellers.slice(0, 4).map(({ product, quantity }) =>
          <li key={product.id}><ProductThumb name={product.name} src={product.image} /><div><strong>{product.name}</strong><small className="rp-bookmark-detail">{[product.brand, product.packaging].filter(Boolean).join(" · ")}</small><div className="rp-meter" aria-hidden="true"><i style={{ width: `${100 * quantity / (past.bestSellers[0]?.quantity || 1)}%` }} /></div></div><strong>{number.format(quantity)}</strong></li>)}</ol> : <Empty title={t("No recorded sales")} />}
      </Panel>
    </div>
    <Panel title={t("Recent activity")} description={t("The latest inventory movements")}>
      {state.movements.length ? <ul className="rp-activity-list">{state.movements.slice(0, 4).map((movement) => <li key={movement.id}><span className="rp-tile rp-tile-blue"><Glyph name="clock" size={16} /></span><div><strong>{state.products.find(({ id }) => id === movement.productId)?.name ?? t("Product")}</strong><small>{movement.note || t(movement.type.replace("-", " "))}</small></div><span>{dayLabel(movement.date)}</span></li>)}</ul> : <Empty title={t("Stock movements will appear here")} />}
    </Panel>
  </>;
}
