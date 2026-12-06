import Link from "next/link";
import { type Alerts, type Reports } from "../../../packages/screens/index";
import { localeTags, translate, explain, type Locale } from "../../../ui/locale";
import { alertCopy, alertKey } from "../../../ui/alert-copy";
import { ReportTable } from "../../../ui/report-table";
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

export function ActionsPanel({ alerts, locale }: { alerts: Alerts[]; locale: Locale }) {
  const t = (text: string) => translate(locale, text);
  return (
    <section className="card">
      <h2 className="heading">{t("Actions")}</h2>
      <p className="caption">{t("Based on the current ledger, POS history and order records. Updates when you open this page.")}</p>
      {alerts.length ? <ul className="list manage-alerts">{alerts.map((alert) => {
        const copy = alertCopy(alert, locale);
        return <li className="row-item manage-alert" key={alertKey(alert)}>
          <div><b className="caption">{copy.label}</b><h3 className="heading"><span className="alert-product-photos"><ProductPhoto name={alert.subject} knownOnly />{alert.kind === "bundle" && alert.related && <ProductPhoto name={alert.related} knownOnly />}</span>{copy.title}</h3>
          {copy.detail && <p className="caption">{copy.detail}</p>}</div>
          <Link className="btn sm" href={alert.href}>{copy.action}</Link>
        </li>;
      })}</ul> : <p className="body-text">{t("No current alerts.")}</p>}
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
        <p className="caption">{t("No connection or sync service is configured. CSV imports run in the current demo session.")}</p>
        <Link className="btn primary sm manage-link" href="/owner#pos">{t("Open POS CSV import")}</Link>
      </section>
      <section className="card manage-stack">
        <h2 className="heading">{t("CSV column mapping")}</h2>
        {data.format?.columns ? <dl className="catalog-facts">
          {Object.entries(data.format.columns).map(([key, value]) => <div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}
        </dl> : <p className="caption">{t("Default CSV columns")}</p>}
        <p className="body-text">{t("Products are matched by their existing POS product names. Local SKUs and barcodes are reference fields.")}</p>
        <details className="caption">
          <summary>{t("Product mapping")}</summary>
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

export function ReportsPanel({ data, days, locale, pairs }: { data: Reports; days: number; locale: Locale; pairs?: OwnerSetsPage | null }) {
  const t = (text: string) => translate(locale, text);
  const currency = new Intl.NumberFormat(localeTags[locale], { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const money = (value: number | null) => value === null ? null : `RM ${currency.format(value)}`;
  const percent = (value: number) => new Intl.NumberFormat(localeTags[locale], { style: "percent", maximumFractionDigits: 1 }).format(value);
  const evidence = data.evidenceDays < 28 ? "Insufficient data" : "None detected";
  const numbers = new Intl.NumberFormat(localeTags[locale], { maximumFractionDigits: 2 });
  const available = new Map(data.items.map((item) => [item.name, item.available]));
  const sellablePair = (a: string, b: string) => (available.get(a) ?? 0) > 0 && (available.get(b) ?? 0) > 0;
  const promotion = data.insights.bundles.find(({ a, b }) => sellablePair(a, b));
  const weekdaySales = data.daily.filter(({ date }) => ![0, 6].includes(new Date(date + "T00:00:00Z").getUTCDay()));
  const weekendSales = data.daily.filter(({ date }) => [0, 6].includes(new Date(date + "T00:00:00Z").getUTCDay()));
  const average = (days: typeof data.daily) => days.length ? numbers.format(days.reduce((total, day) => total + day.units, 0) / days.length) : t("Insufficient data");
  const totalSales = data.daily.reduce((total, day) => total + day.revenue, 0);
  return (
    <>
      <div className="report-controls">
        <nav className="report-periods" aria-label={t("History window")}>
          {[7, 28, 56].map((period) => <Link key={period} href={`/owner/workspace?view=reports&days=${period}`} aria-current={days === period ? "page" : undefined}>{t(`${period} days`)}</Link>)}
        </nav>
        <p className="caption">{data.period.from} – {data.period.to}</p>
      </div>
      <div className="grid2 report-metrics">
        <div className="card report-metric"><span className="caption">{t("Revenue")}</span><p className="big stat">{data.daily.length ? money(totalSales) : "—"}</p></div>
        <div className="card report-metric"><span className="caption">{t("Estimated lost revenue")}</span><p className="big stat">{data.losses.length ? money(data.losses.reduce((total, loss) => total + loss.value, 0)) : "—"}</p></div>
      </div>
      <ReportTable name="Sales report" numericColumns={[1, 2, 3]} columns={["Date", "Receipts", "Units", "Revenue"]} rows={data.daily.map((row) => [row.date, row.receipts, row.units, money(row.revenue)])} />
      <ReportTable name="Inventory report" numericColumns={[1, 2, 3, 4]} photoColumns={[0]} columns={["Product", "On hand", "Sellable", "Reference cost", "List price"]} rows={data.items.map((item) => [item.name, item.onHand, item.available, money(item.cost), money(item.price)])} />
      <p className="caption">{t("Inventory is the current ledger snapshot. Reference costs are supplier quotes, not accounting profit.")}</p>
      <ReportTable name="Purchasing report" numericColumns={[4]} columns={["Order", "Supplier", "Date", "Status", "Total", "Payment"]} rows={data.orders.map((row) => [`PO-${row.id}`, row.supplier, row.deliverOn, t(statusLabels[row.status]), money(row.total), t(statusLabels[row.paymentStatus])])} />
      <ReportTable name="Waste and loss" numericColumns={[1, 2]} columns={["Product", "Units", "Waste cost"]} rows={data.waste.map((item) => [item.ingredient, item.quantity, money(item.value)])} />
      <section id="signals" className="report-insights" aria-labelledby="sales-intelligence-title">
        <header className="card manage-stack report-intro">
          <h2 id="sales-intelligence-title" className="heading">{t("Sales intelligence")}</h2>
          <p className="caption">{t("Forecast evidence and recommendations come from existing sales and inventory rules.")}</p>
          <p className="caption">{t("Average packs sold on recorded weekdays")} <b>{average(weekdaySales)}</b> · {t("Average packs sold on recorded weekends")} <b>{average(weekendSales)}</b></p>
          <Link className="btn sm manage-link" href="/owner/replenishment">{t("Review replenishment")}</Link>
        </header>
        <ReportTable name="Demand forecast" insight numericColumns={[1, 2, 3, 4, 5]} columns={["Product", "Planned packs", "Typical demand", "Trend factor", "Holiday factor", "Early sell-outs / sample days", "Forecast evidence"]} rows={data.forecast.map((item) => [
          item.product, item.evidence ? item.planned : null, item.evidence ? numbers.format(item.typical) : null,
          item.evidence ? numbers.format(item.trend) : null, item.evidence ? numbers.format(item.festive) : null,
          item.evidence ? `${item.early} / ${item.evidence}` : null,
          item.evidence ? item.reasons.map((reason) => explain(locale, reason)).join(" ") : t("Insufficient data"),
        ])} />
        <ReportTable name="Sell-out and lost sales" insight numericColumns={[3, 4]} columns={["Date", "Product", "Time sold out", "Estimated units missed", "Estimated lost revenue"]} rows={data.losses.map((item) => [item.date, item.product, item.soldOutAt, item.units, money(item.value)])} empty={evidence} />
        <ReportTable name="Substitution" insight numericColumns={[2, 3]} columns={["Product", "Substitute", "Sales ratio", "Evidence days"]} rows={data.insights.substitutions.map((item) => [item.from, item.to, `${item.averageRatio.toFixed(2)}×`, `${item.days} / ${item.sellOutDays}`])} empty={evidence} />
        <ReportTable name="Long-term decline" insight numericColumns={[1, 2, 3]} columns={["Product", "Recent 4 weeks", "Previous 4 weeks", "Decline"]} rows={data.insights.declines.map((item) => [item.product, item.recent, item.previous, percent(item.drop)])} empty={evidence} />
        {pairs ? <PairsSection page={pairs} locale={locale} /> : <div id="baskets" className="manage-stack">
          {promotion && <BundlePromotion key={JSON.stringify([promotion.a, promotion.b])} a={promotion.a} b={promotion.b} support={percent(promotion.support)} />}
          <p className="caption" id="basket-method">{t("Basket evidence covers the last 56 days. At least 2% support and 1.5× lift qualify, with up to five pairs ranked by lift.")}</p>
          <ReportTable name="Basket analysis" insight numericColumns={[2, 3, 4, 5, 6]} photoColumns={[0, 1]} columns={["Product A", "Product B", "Receipts", "Support", "Confidence A → B", "Confidence B → A", "Lift", "Suggested action"]} rows={data.insights.bundles.map((item) => [
            item.a, item.b, item.count, percent(item.support), percent(item.confidenceAB), percent(item.confidenceBA), `${numbers.format(item.lift)}×`,
            t(sellablePair(item.a, item.b) ? "Consider a bundle promotion" : "Wait until both products are sellable"),
          ])} empty={data.evidenceDays === 0 ? "Insufficient data" : "No pairs meet the basket thresholds."} describedBy="basket-method" />
          <p className="caption">{t("Confidence A → B is the share of receipts with A that also include B. Lift compares the pair with how often they would occur together by chance.")}</p>
        </div>}
      </section>
    </>
  );
}
