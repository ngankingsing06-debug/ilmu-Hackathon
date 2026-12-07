import Form from "next/form";
import Link from "next/link";
import { type Alerts, type Reports } from "../../../packages/screens/index";
import { localeTags, translate, explain, type Locale } from "../../../ui/locale";
import { alertCopy, alertKey } from "../../../ui/alert-copy";
import { ReportTable } from "../../../ui/report-table";
import { ReportTrend } from "../../../ui/owner/report-trend";
import "./report-trend.css";
import { ProductPhoto } from "../../../ui/product-photo";
import { BundlePromotion } from "../../../ui/owner/bundle-promotion";
import { PairsSection } from "../../../ui/owner/pairs";
import type { OwnerSetsPage } from "../../../packages/screens/shop";
import type { DemoStore } from "../../../packages/screens/index";

type Integration = Awaited<ReturnType<ReturnType<DemoStore["owner"]>["workspace"]["integration"]>>;
const statusLabels = {
  draft: "Draft", confirmed: "Confirmed", sent: "Sent", received: "Received", cancelled: "Cancelled",
  unpaid: "Unpaid", paid: "Paid", monthly_terms: "Monthly terms",
} as const;


const actionCategories = [
  { key: "inventory", label: "Inventory alerts", filter: "Inventory", kinds: ["expired", "out", "low", "expiry", "overstock"] },
  { key: "sales", label: "Sales opportunities", filter: "Sales", kinds: ["slow", "bundle"] },
  { key: "orders", label: "Order updates", filter: "Orders", kinds: ["return", "order", "draft", "supplier"] },
  { key: "operations", label: "POS and imports", filter: "POS", kinds: ["sync"] },
] as const;

export function ActionsPanel({ alerts, locale, category }: { alerts: Alerts[]; locale: Locale; category?: string }) {
  const t = (text: string) => translate(locale, text);
  const groups = actionCategories.map(group => {
    const priority: readonly string[] = group.kinds;
    const items = alerts.filter(alert => priority.includes(alert.kind)).sort((a, b) =>
      priority.indexOf(a.kind) - priority.indexOf(b.kind) ||
      (a.kind === "expiry" && b.kind === "expiry" ? (a.extra ?? "").localeCompare(b.extra ?? "") : 0));
    return { ...group, items };
  });
  const current = groups.find(group => group.key === category);
  const shown = current ? [current] : groups.filter(group => group.items.length);
  return (
    <section className="action-center">
      <div className="action-heading"><h2 className="heading">{t("Action center")}</h2><span className="count-label">{alerts.length}</span></div>
      <nav className="action-filters" aria-label={t("Action categories")}>
        <Link href="/owner/workspace?view=actions" aria-current={!current ? "page" : undefined}>{t("All")} <span>{alerts.length}</span></Link>
        {groups.map(group => <Link key={group.key} href={`/owner/workspace?view=actions&category=${group.key}`} aria-current={current?.key === group.key ? "page" : undefined}>{t(group.filter)} <span>{group.items.length}</span></Link>)}
      </nav>
      {shown.map(group => <section key={group.key} className="card action-group" data-category={group.key} aria-labelledby={`action-${group.key}`}>
        <header><h3 className="heading" id={`action-${group.key}`}>{t(group.label)}</h3><span className="count-label">{group.items.length}</span></header>
        {!group.items.length ? <p className="caption">{t("No current alerts.")}</p> : <ul className="list">
          {group.items.map(alert => {
            const copy = alertCopy(alert, locale);
            return <li className="action-row" data-kind={alert.kind} key={alertKey(alert)}>
              <span className="action-photo"><ProductPhoto name={alert.subject} knownOnly />{alert.kind === "bundle" && alert.related && <ProductPhoto name={alert.related} knownOnly />}</span>
              <div className="action-info">
                <span className="action-kind">{copy.label}</span>
                <h4 className="heading">{copy.title}</h4>
                {copy.summary && <p className="caption">{copy.summary}</p>}
              </div>
              <div className="action-controls">
                <Link className="btn quiet text-btn" href={alert.href}>{copy.action}</Link>
                {copy.detail && copy.detail !== copy.summary && <details className="inline-evidence"><summary>{t("View evidence")}</summary><p className="caption">{copy.detail}</p></details>}
              </div>
            </li>;
          })}
        </ul>}
      </section>)}
      {shown.length === 0 && <p className="caption">{t("No current alerts.")}</p>}
    </section>
  );
}

export function IntegrationPanel({ data, locale }: { data: Integration; locale: Locale }) {
  const t = (text: string) => translate(locale, text);
  const at = new Intl.DateTimeFormat(localeTags[locale], { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kuala_Lumpur" });
  const last = data.attempts.find((attempt) => attempt.result && attempt.result.lines > 0);
  return (
    <>
      <section className="card manage-stack">
        <h2 className="heading">{t("Connection status")}</h2>
        <dl className="catalog-facts">
          <div><dt>{t("External POS")}</dt><dd>{t("Not connected")}</dd></div>
          <div><dt>{t("Business database")}</dt><dd>{t("Requires configuration")}</dd></div>
          <div><dt>{t("Last successful import")}</dt><dd>{last ? at.format(new Date(last.at)) : "—"}</dd></div>
        </dl>
        <Link className="btn primary sm manage-link" href="/owner#pos">{t("Open POS CSV import")}</Link>
      </section>
      <section className="card manage-stack">
        <h2 className="heading">{t("CSV column mapping")}</h2>
        {data.format?.columns ? <dl className="catalog-facts">
          {Object.entries(data.format.columns).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
        </dl> : <p className="caption">{t("Default CSV columns")}</p>}
        <details className="caption">
          <summary>{t("Product mapping")}</summary>
          <p className="caption">{t("Import matches POS product names.")}</p>
          <div className="report-scroll" tabIndex={0} role="region" aria-label={t("Product mapping")}>
            <table className="table">
              <thead><tr><th scope="col">{t("POS product name")}</th><th scope="col">{t("Linked stock item")}</th></tr></thead>
              <tbody>{data.products.map((item) => <tr key={item.posName}><td>{item.posName}</td><td>{item.stockName}</td></tr>)}</tbody>
            </table>
          </div>
        </details>
      </section>
      <section className="card manage-stack">
        <h2 className="heading">{t("Import history")}</h2>
        {data.attempts.length ? <ul className="list">{data.attempts.map((attempt, i) => <li className="row-item" key={`${attempt.at}:${i}`}>
          <b>{t(attempt.source === "csv" ? "CSV import" : "Sample export")} · {at.format(new Date(attempt.at))}</b>
          {attempt.error && <p className="red-ink">{attempt.error}</p>}
          {attempt.result && <><p className="caption">{t("Imported receipts")} {attempt.result.receipts} · {t("Duplicate receipts")} {attempt.result.duplicates} · {t("Skipped rows")} {attempt.result.skipped.length}</p>
          {attempt.result.changedReceipts.length > 0 && <p className="caption">{t("Changed receipts")} · {attempt.result.changedReceipts.join(", ")}</p>}
          {attempt.result.unknownProducts.length > 0 && <p className="caption">{t("Unknown products")} · {attempt.result.unknownProducts.join(", ")}</p>}
          {attempt.result.skipped.length > 0 && <details className="caption"><summary>{t("Skipped rows")}</summary>
            <ul className="list">{attempt.result.skipped.slice(0, 25).map((row) => <li key={row.line}>{row.line} · {row.reason}</li>)}</ul>
          </details>}</>}
        </li>)}</ul> : <p className="caption">{t("No imports in this session.")}</p>}
      </section>
    </>
  );
}


/** The range part of a Reports address, as the filters write it. */
function reportRange(data: Reports): Record<string, string> {
  const range = data.selection.range;
  if (/^\d+$/.test(range)) return { days: range };
  return range === "custom" ? { range, from: data.period.from, to: data.period.to } : { range };
}

function ReportFilters({ data, locale }: { data: Reports; locale: Locale }) {
  const t = (key: string) => translate(locale, key);
  const range = data.selection.range;
  const categories = [...new Set(data.products.flatMap(({ category }) => category ? [category] : []))].sort();
  const rangeParam = /^\d+$/.test(range) ? { days: range } : { range };
  const scopes = <>
    <option value="">{t("All products")}</option>
    {categories.length > 0 && <optgroup label={t("Categories")}>{categories.map(category => <option key={category} value={`category:${category}`}>{t(category)}</option>)}</optgroup>}
    <optgroup label={t("Products")}>{data.products.map(product => <option value={`product:${product.id}`} key={product.id}>{product.name}</option>)}</optgroup>
  </>;
  return <section className="analytics-filters" aria-label={t("Report filters")}>
    <nav className="report-periods" aria-label={t("History window")}>
      {([["7", "7 days"], ["28", "28 days"], ["56", "56 days"], ["month", "This month"], ["last-month", "Last month"]] as const).map(([value, label]) => {
        const query = new URLSearchParams({ view: "reports", scope: data.scope.value, ...(/^\d+$/.test(value) ? { days: value } : { range: value }) });
        return <Link key={value} href={`/owner/workspace?${query}`} prefetch={false} aria-current={range === value ? "page" : undefined}>{t(label)}</Link>;
      })}
    </nav>
    <Form className="analytics-scope" action="/owner/workspace" prefetch={false} scroll={false}>
      <input type="hidden" name="view" value="reports" />
      {Object.entries(rangeParam).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      {range === "custom" && <><input type="hidden" name="from" value={data.period.from} /><input type="hidden" name="to" value={data.period.to} /></>}
      <label><span className="visually-hidden">{t("Product scope")}</span><select className="field" name="scope" defaultValue={data.scope.value}>{scopes}</select></label>
      <button className="btn sm" type="submit">{t("Apply")}</button>
    </Form>
    <details className="analytics-custom" open={range === "custom" || Boolean(data.selection.error)}>
      <summary>{t("Custom date range")}</summary>
      <Form className="analytics-dates" action="/owner/workspace" prefetch={false} scroll={false}>
        <input type="hidden" name="view" value="reports" />
        <input type="hidden" name="range" value="custom" />
        <input type="hidden" name="scope" value={data.scope.value} />
        <label>{t("Start date")}<input name="from" type="date" className="field" required max={data.today} defaultValue={data.period.from} /></label>
        <label>{t("End date")}<input name="to" type="date" className="field" required max={data.today} defaultValue={data.period.to} /></label>
        <button className="btn sm" type="submit">{t("Apply dates")}</button>
      </Form>
      {data.selection.error && <p className="caption red-ink" role="alert">{t(data.selection.error)}</p>}
    </details>
  </section>;
}

export function ReportsPanel({ data, locale, pairs }: { data: Reports; locale: Locale; pairs?: OwnerSetsPage | null }) {
  const t = (text: string) => translate(locale, text);
  const currency = new Intl.NumberFormat(localeTags[locale], { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money = (value: number | null) => value === null ? null : `RM ${currency.format(value)}`;
  const percent = (value: number) => new Intl.NumberFormat(localeTags[locale], { style: "percent", maximumFractionDigits: 1 }).format(value);
  const evidence = data.evidenceDays < 28 ? "Insufficient data" : "None detected";
  const numbers = new Intl.NumberFormat(localeTags[locale], { maximumFractionDigits: 2 });
  const selectedProducts = new Set(data.products.filter(({ id, category }) =>
    (data.scope.productId === null || data.scope.productId === id) && (data.scope.category === null || data.scope.category === category),
  ).map(({ name }) => name));
  const includes = (name: string) => !data.scope.value || selectedProducts.has(name);
  const declines = data.insights.declines.filter(item => includes(item.product));
  const bundles = data.insights.bundles.filter(item => includes(item.a) || includes(item.b));
  const available = new Map(data.items.map((item) => [item.name, item.available]));
  const sellablePair = (a: string, b: string) => (available.get(a) ?? 0) > 0 && (available.get(b) ?? 0) > 0;
  const promotion = bundles.find(({ a, b }) => sellablePair(a, b));
  const weekdaySales = data.daily.filter(({ date }) => ![0, 6].includes(new Date(date + "T00:00:00Z").getUTCDay()));
  const weekendSales = data.daily.filter(({ date }) => [0, 6].includes(new Date(date + "T00:00:00Z").getUTCDay()));
  const average = (days: typeof data.daily) => days.length ? numbers.format(days.reduce((total, day) => total + day.units, 0) / days.length) : t("Insufficient data");
  const lostRevenue = data.losses.length ? money(data.losses.reduce((total, loss) => total + loss.value, 0)) : null;
  return (
    <>
      <ReportFilters key={JSON.stringify([data.period, data.scope.value, data.selection.error])} data={data} locale={locale} />
      <ReportTrend key={JSON.stringify([data.period, data.scope.value])} trend={data.trend} period={data.period} locale={locale}
        scope={data.scope} lostRevenue={lostRevenue} range={reportRange(data)} />
      <ReportTable name="Sales report" detailsLabel="View daily sales" numericColumns={[1, 2, 3]} columns={["Date", "Receipts", "Units", "Revenue"]} rows={data.daily.map((row) => [row.date, row.receipts, row.units, money(row.revenue)])} />
      <section id="signals" className="report-insights" aria-labelledby="sales-intelligence-title">
        <header className="card manage-stack report-intro">
          <h2 id="sales-intelligence-title" className="heading">{t("Sales intelligence")}</h2>
          <dl className="report-insight-strip">
            <div><dt>{t("Weekday average")}</dt><dd>{average(weekdaySales)}</dd></div>
            <div><dt>{t("Weekend average")}</dt><dd>{average(weekendSales)}</dd></div>
            <div><dt>{t("Early stockouts")}</dt><dd>{data.losses.length || "—"}</dd></div>
            <div><dt>{t("Declining products")}</dt><dd>{declines.length || "—"}</dd></div>
          </dl>
          <p className="caption">{t("Insight windows stay fixed.")}</p>
          <Link className="btn sm manage-link" href="/owner/replenishment">{t("Review replenishment")}</Link>
        </header>
        <ReportTable name="Demand forecast" insight detailsLabel="View evidence" numericColumns={[1, 2, 3, 4, 5]} columns={["Product", "Planned packs", "Typical demand", "Trend factor", "Holiday factor", "Early sell-outs / sample days", "Forecast evidence"]} rows={data.forecast.filter(item => includes(item.product)).map((item) => [
          item.product, item.evidence ? item.planned : null, item.evidence ? numbers.format(item.typical) : null,
          item.evidence ? numbers.format(item.trend) : null, item.evidence ? numbers.format(item.festive) : null,
          item.evidence ? `${item.early} / ${item.evidence}` : null,
          item.evidence ? item.reasons.map((reason) => explain(locale, reason)).join(" ") : t("Insufficient data"),
        ])} />
        <ReportTable name="Sell-out and lost sales" insight detailsLabel="View evidence" numericColumns={[3, 4]} columns={["Date", "Product", "Time sold out", "Estimated units missed", "Estimated lost revenue"]} rows={data.losses.map((item) => [item.date, item.product, item.soldOutAt, item.units, money(item.value)])} empty={evidence} />
        <ReportTable name="Substitution" insight detailsLabel="View evidence" numericColumns={[2, 3]} columns={["Product", "Substitute", "Sales ratio", "Evidence days"]} rows={data.insights.substitutions.filter(item => includes(item.from) || includes(item.to)).map((item) => [item.from, item.to, `${item.averageRatio.toFixed(2)}×`, `${item.days} / ${item.sellOutDays}`])} empty={evidence} />
        <ReportTable name="Long-term decline" insight detailsLabel="View evidence" numericColumns={[1, 2, 3]} columns={["Product", "Recent 4 weeks", "Previous 4 weeks", "Decline"]} rows={declines.map((item) => [item.product, item.recent, item.previous, percent(item.drop)])} empty={evidence} />
        {pairs ? <PairsSection page={pairs} locale={locale} /> : <div id="baskets" className="manage-stack">
          {promotion && <BundlePromotion key={JSON.stringify([promotion.a, promotion.b])} a={promotion.a} b={promotion.b} support={percent(promotion.support)} />}
          <ReportTable name="Basket analysis" insight detailsLabel="View evidence" numericColumns={[2, 3, 4, 5, 6]} photoColumns={[0, 1]} columns={["Product A", "Product B", "Receipts", "Support", "Confidence A → B", "Confidence B → A", "Lift", "Suggested action"]} rows={bundles.map((item) => [
            item.a, item.b, item.count, percent(item.support), percent(item.confidenceAB), percent(item.confidenceBA), `${numbers.format(item.lift)}×`,
            t(sellablePair(item.a, item.b) ? "Consider a bundle promotion" : "Wait until both products are sellable"),
          ])} empty={data.evidenceDays === 0 ? "Insufficient data" : "No pairs meet the basket thresholds."} />
          <details className="report-method">
            <summary>{t("How to read basket metrics")}</summary>
            <p className="caption">{t("Basket evidence covers the last 56 days. At least 2% support and 1.5× lift qualify, with up to five pairs ranked by lift.")}</p>
            <p className="caption">{t("Confidence A → B is the share of receipts with A that also include B. Lift compares the pair with how often they would occur together by chance.")}</p>
          </details>
        </div>}
      </section>
      <section className="report-insights operational-reports" aria-labelledby="operational-reports">
        <h2 id="operational-reports" className="heading">{t("Operational reports")}</h2>
        <ReportTable name="Inventory report" insight detailsLabel="View inventory details" footnote="Reference costs are supplier quotes." numericColumns={[1, 2, 3, 4]} photoColumns={[0]} columns={["Product", "On hand", "Sellable", "Reference cost", "List price"]} rows={data.items.map((item) => [item.name, item.onHand, item.available, money(item.cost), money(item.price)])} />
        <ReportTable name="Purchasing report" insight detailsLabel="View purchase details" numericColumns={[4]} columns={["Order", "Supplier", "Date", "Status", "Total", "Payment"]} rows={data.orders.map((row) => [`PO-${row.id}`, row.supplier, row.deliverOn, t(statusLabels[row.status]), money(row.total), t(statusLabels[row.paymentStatus])])} />
        <ReportTable name="Waste and loss" insight detailsLabel="View waste details" numericColumns={[1, 2]} columns={["Product", "Units", "Waste cost"]} rows={data.waste.map((item) => [item.ingredient, item.quantity, money(item.value)])} />
      </section>
    </>
  );
}
