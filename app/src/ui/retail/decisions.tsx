"use client";

import { useLanguage, useSampleFormat } from "./i18n";
import { SignalsUnavailable } from "./trading-signals";
import { useMemo, useRef, useState } from "react";
import { DEMO_TODAY, inventoryRows, shiftDate } from "../../retail/development/model";
import { BasketRelationship, DemandTimeline } from "./demand-visuals";
import { InsightLinks } from "./workflow";
import { hashRecord, insightLocation, optimizationHref } from "./navigation";
import { purchasingHref } from "./procurement";
import { basketRules, forecastProducts, inventoryRisks } from "../../retail/development/analytics";
import { Empty, PageHead, Panel, Tabs, Tag, type ScreenProps } from "./view";
import { ProductName, Table } from "./operations-shared";
import styles from "./decisions.module.css";

export { Orders } from "./decisions-orders";
export { Purchasing } from "./decisions-purchasing";

const tabs = [{ id: "forecast", label: "Demand forecast" }, { id: "basket", label: "Market basket" }, { id: "risk", label: "Inventory risks" }, { id: "signals", label: "Trading signals" }];
function Forecast({ state, productId }: Pick<ScreenProps, "state"> & { productId?: string }) {
  const { percent, units, orderDate } = useSampleFormat();
  const { t } = useLanguage();
  const [horizon, setHorizon] = useState(7);
  const [query, setQuery] = useState("");
  const [selection, setSelection] = useState(productId ?? "");
  const forecasts = useMemo(() => forecastProducts(state, horizon, t), [state, horizon, t]);
  const term = query.trim().toLowerCase();
  const filtered = forecasts.filter(({ product }) => `${product.name} ${product.sku}`.toLowerCase().includes(term));
  const selected = filtered.find((row) => row.product.id === selection) ?? filtered[0];
  const stock = selected ? inventoryRows(state).find((row) => row.product.id === selected.product.id) : undefined;
  const daily = new Map<string, number>();
  if (selected) for (const sale of state.sales) for (const line of sale.lines) if (line.productId === selected.product.id) daily.set(sale.date, (daily.get(sale.date) ?? 0) + line.quantity);
  const observed = selected?.historyDays ? Array.from({ length: Math.min(14, selected.historyDays) }, (_, index) => { const date = shiftDate(DEMO_TODAY, 1 + index - Math.min(14, selected.historyDays)); return { date, units: daily.get(date) ?? 0 }; }) : [];
  const comparableBaseline = selected ? selected.recentDemand * horizon / 7 : 0;
  const max = selected ? Math.max(1, comparableBaseline, selected.high ?? 0, selected.predictedDemand ?? 0) : 1;
  const scale = (value: number) => value / max * 100;

  return <div className="rp-stack">
    <Panel title={t("Demand outlook")} description={t("Observed demo sales feed a trend estimate and an uncertainty range for each SKU.")}
      action={<Tag tone="violet">{t("Sample analytics")}</Tag>}>
      <div className="rp-toolbar">
        <label className="rp-field">{t("Search products")}<input type="search" name="forecastSearch" autoComplete="off" value={query} placeholder={t("Product or SKU…")} onChange={(event) => setQuery(event.target.value)} /></label>
        <label className="rp-field">{t("Forecast period")}<select name="forecastHorizon" value={horizon} onChange={(event) => setHorizon(Number(event.target.value))}><option value={7}>{t("Next 7 days")}</option><option value={14}>{t("Next 14 days")}</option><option value={30}>{t("Next 30 days")}</option></select></label>
      </div>
      {selected && <div className={styles.forecastFocus}>
        <div>
          <ProductName product={selected.product} />
          {stock && <p><strong>{units(stock.stock)}</strong> {" " + t("available ·") + " "}<strong>{units(stock.incoming)}</strong> {" " + t("incoming")}</p>}
          <p className="rp-muted">{selected.explanation}</p>
          <p>{selected.stockoutDate ? <>{t("Estimated stockout") + " "}<strong>{orderDate(selected.stockoutDate)}</strong></> : t("No stockout date estimated.")}</p>
        </div>
        {selected.predictedDemand === null ? <Empty title={t("Insufficient sales history")} description={t("Add more sales records to estimate demand for this product.")} /> : <figure className={styles.forecastFigure}>
          <figcaption>{t("{0}-day outlook · {1}", [horizon, selected.product.unit])}</figcaption>
          <div className={styles.barRow}><span>{t("Recent pace, projected")}</span><div className={styles.barTrack} aria-hidden="true"><span style={{ width: `${scale(comparableBaseline)}%` }} /></div><strong>{units(comparableBaseline)}</strong></div>
          <div className={`${styles.barRow} ${styles.barPrediction}`}><span>{t("Forecast demand")}</span><div className={styles.barTrack} aria-hidden="true"><span style={{ width: `${scale(selected.predictedDemand)}%` }} /></div><strong>{units(selected.predictedDemand)}</strong></div>
          {selected.low !== null && selected.high !== null && <div className={styles.barRow}><span>{t("Estimated range")}</span><div className={styles.rangeTrack} aria-hidden="true"><span style={{ left: `${scale(selected.low)}%`, right: `${100 - scale(selected.high)}%` }} /></div><strong>{units(selected.low)}–{units(selected.high)}</strong></div>}
        </figure>}
      </div>}
      <DemandTimeline observed={observed} formatDate={orderDate} formatUnits={units} />
      {selected && <InsightLinks items={[{ href: `#inventory/sku:${selected.product.sku}`, label: "View stock", icon: "inventory" }, { href: purchasingHref("planning", selected.product.id), label: "Review replenishment", icon: "cart" }, { href: optimizationHref(selected.product.id), label: "Stock optimization", icon: "tag" }]} />}
      {filtered.length ? <Table label="Demand forecasts by product" columns={["Product", "Last 7 days", "Forecast", "Estimated range", horizon === 7 ? "Change vs. prior week" : "Change vs. prior week’s pace", "Stock target"]}>
        {filtered.map((row) => <tr key={row.product.id}>
          <td><button type="button" aria-pressed={row.product.id === selected?.product.id} className={styles.textAction} onClick={() => setSelection(row.product.id)}>{row.product.name}</button><br /><small className="rp-muted" translate="no">{row.product.sku} · {row.product.unit}</small></td>
          <td>{units(row.recentDemand)}</td><td>{row.predictedDemand === null ? <Tag tone="neutral">{t("Insufficient data")}</Tag> : <strong>{units(row.predictedDemand)}</strong>}</td>
          <td>{row.low === null || row.high === null ? "—" : `${units(row.low)}–${units(row.high)}`}</td>
          <td>{row.change === null ? "—" : <Tag tone={row.change > 0 ? "green" : row.change < 0 ? "amber" : "neutral"}>{row.change > 0 ? "+" : ""}{percent.format(row.change)}</Tag>}</td>
          <td>{row.recommendedStock === null ? "—" : units(row.recommendedStock)}</td>
        </tr>)}
      </Table> : <Empty title={t("No matching products")} description={t("Try searching for a product name or SKU.")} />}
    </Panel>
  </div>;
}

function Basket({ state, productId }: Pick<ScreenProps, "state"> & { productId?: string }) {
  const { percent } = useSampleFormat();
  const { t } = useLanguage();
  const rules = useMemo(() => basketRules(state), [state]);
  const [focusRule, setFocusRule] = useState<string | null>(null);
  const opportunity = useRef<HTMLDivElement>(null);
  const keyFor = (rule: (typeof rules)[number]) => [...rule.antecedent.map((product) => product.id), rule.consequent.id].join("/");
  const selected = rules.find((rule) => keyFor(rule) === focusRule) ??
    rules.find((rule) => rule.consequent.id === productId) ?? rules.find((rule) => rule.antecedent.length > 1) ?? rules[0];
  return <div className="rp-stack">
    {selected && <div tabIndex={-1} ref={opportunity} className={styles.focusArea}><Panel title={t("Cross-selling opportunity")} description={t("Use transaction associations to choose which products to promote together.")} action={<Tag tone="violet">{t("Sample analytics")}</Tag>}>
      <BasketRelationship antecedent={selected.antecedent.map((item) => ({ key: item.id, name: item.name, detail: [item.brand, item.packaging].filter(Boolean).join(" · "), photo: item.image }))}
        consequent={{ key: selected.consequent.id, name: selected.consequent.name, detail: [selected.consequent.brand, selected.consequent.packaging].filter(Boolean).join(" · "), photo: selected.consequent.image }}
        confidence={percent.format(selected.confidence)} support={percent.format(selected.support)} lift={`${selected.lift.toFixed(2)}×`} baskets={`${selected.count} / ${selected.total}`} />
      <InsightLinks items={[{ href: optimizationHref(selected.consequent.id, undefined, true, selected.antecedent.length === 1 ? selected.antecedent[0]?.id : undefined),
        label: selected.antecedent.length === 1 ? "Compare a promotion" : "Simulate an offer for this SKU", icon: "tag" }]} />
    </Panel></div>}
    <Panel title={t("Basket associations")} description={t("Support is the share of all transactions containing the full combination. Confidence measures how often the consequent appears given the first item or group. Lift compares that likelihood with the consequent’s usual purchase rate.")}>
      {rules.length ? <Table label="Market basket association rules" columns={["Given these products", "Also purchased", "Baskets", "Support", "Confidence", "Lift", "Action"]}>
        {rules.map((rule) => <tr key={keyFor(rule)}><td>{rule.antecedent.map((item) => item.name).join(" + ")}</td><td><strong>{rule.consequent.name}</strong></td><td>{rule.count} / {rule.total}</td><td>{percent.format(rule.support)}</td><td>{percent.format(rule.confidence)}</td><td><Tag tone="blue">{rule.lift.toFixed(2)}×</Tag></td><td><button type="button" className={styles.textAction} onClick={() => { setFocusRule(keyFor(rule)); opportunity.current?.focus(); }}>{t("Show opportunity")}</button></td></tr>)}
      </Table> : <Empty title={t("Insufficient basket data")} description={t("Record more multi-product sales to find associations with meaningful support.")} />}
    </Panel>
  </div>;
}

const riskTypes = ["Out of stock", "Stockout forecast", "Low stock", "Expiring soon", "Expired", "Overstock", "Slow-moving", "Dead stock"] as const;

function Risk({ state }: Pick<ScreenProps, "state">) {
  const { units } = useSampleFormat();
  const { t } = useLanguage();
  const [filter, setFilter] = useState("all");
  const risks = useMemo(() => inventoryRisks(state, t), [state, t]);
  const visible = filter === "all" ? risks : risks.filter((risk) => risk.type === filter);
  const applicableBatch = (productId: string, expired: boolean) => state.batches.filter((batch) => batch.productId === productId && batch.quantity > 0 && batch.expiry && (expired ? batch.expiry < DEMO_TODAY : batch.expiry >= DEMO_TODAY)).sort((a, b) => a.expiry!.localeCompare(b.expiry!))[0];
  return <>
    <InsightLinks items={[{ href: optimizationHref(), label: "Stock actions", icon: "tag" }]} />
    <dl className="rp-op-stats rp-risk-stats">{riskTypes.filter((type) => type !== "Dead stock" && type !== "Low stock").map((type) => <div key={type}><dt>{t(type)}</dt><dd><button type="button" className="rp-op-link" aria-pressed={filter === type} onClick={() => setFilter(filter === type ? "all" : type)}>{risks.filter((risk) => risk.type === type).length}<span className="rp-sr-only"> {t("{0} risks", [t(type)])}</span></button></dd></div>)}</dl>
    <Panel title={t("Inventory signals")} description={t("Priorities reflect available stock, sales velocity, expiry dates and supplier lead times.")} action={<Tag tone="violet">{t("Sample analytics")}</Tag>}>
    <div className="rp-toolbar"><label className="rp-field">{t("Risk type")}<select name="riskType" value={filter} onChange={(event) => setFilter(event.target.value)}><option value="all">{t("All risks ({0})", [risks.length])}</option>{riskTypes.map((type) => <option key={type} value={type}>{t("{0} ({1})", [t(type), risks.filter((risk) => risk.type === type).length])}</option>)}</select></label></div>
    {visible.length ? <Table label="Inventory risks by product" columns={["Product", "Signal", "Available", "Days remaining", "Reason", "Recommended action"]}>
      {visible.map((risk) => <tr key={`${risk.product.id}-${risk.type}`}>
        <td><ProductName product={risk.product} detail={risk.product.sku} /></td>
        <td><Tag tone={risk.severity === "High" ? "red" : risk.severity === "Medium" ? "amber" : "blue"}>{t(risk.type)}</Tag></td><td>{units(risk.stock)} {risk.product.unit}</td>
        <td>{risk.days ?? "—"}</td><td>{risk.reason}</td><td>{risk.action}<br />
          {["Out of stock", "Stockout forecast", "Low stock"].includes(risk.type) ? <a className={styles.textAction} href={purchasingHref("planning", risk.product.id)}>{t("Review replenishment")}</a>
            : risk.type === "Expired" ? <a className={styles.textAction} href={applicableBatch(risk.product.id, true) ? hashRecord("inventory", "batch:" + applicableBatch(risk.product.id, true)!.id) : "#inventory/batches"}>{t("Review write-off batches")}</a>
              : risk.stock > 0 ? <a className={styles.textAction} href={optimizationHref(risk.product.id, risk.type === "Expiring soon" ? applicableBatch(risk.product.id, false)?.id : undefined)}>{t("Compare stock recovery options")}</a> : <a className={styles.textAction} href="#inventory">{t("View stock")}</a>}</td>
      </tr>)}
    </Table> : <Empty title={t("No matching stock risks")} description={t("Try another risk category to see other inventory signals.")} />}
  </Panel></>;
}

export function Insights({ state, role, go, tab }: ScreenProps) {
  const { t } = useLanguage();
  const { view, productId } = insightLocation(tab);
  const active = tabs.find((item) => item.id === view)?.id ?? "forecast";
  if (role !== "owner") return <Empty title={t("Owner access required")} description={t("Business analysis is available in the owner workspace.")} />;
  return <>
    <PageHead title={t("Trading insights")} description={t("Plan for changes in demand, find products sold together and catch stock risks early.")} />
    <div className="rp-viewbar"><Tabs items={tabs} value={active} onChange={(value) => go(`insights/${value}`)} /><InsightLinks items={[{ href: "#optimization", label: "Stock optimization", icon: "tag" }]} /></div>
    {active === "forecast" && <Forecast key={productId ?? ""} state={state} productId={productId} />}
    {active === "basket" && <Basket key={productId ?? ""} state={state} productId={productId} />}
    {active === "risk" && <Risk state={state} />}
    {active === "signals" && <SignalsUnavailable />}
  </>;
}
