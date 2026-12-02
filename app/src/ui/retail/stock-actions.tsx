"use client";

import type { ReactNode } from "react";
import { supplierWindowClosed, type RecoveryCase } from "../../retail/stock-optimization";
import { useLanguage } from "./i18n";
import { ProductIdentity } from "./product-identity";
import { Empty, Glyph, Panel, Tag } from "./view";

export function RecoveryMetrics({ recommendation, currency, compact = false }: {
  recommendation: NonNullable<RecoveryCase["recommendation"]>; currency: string; compact?: boolean;
}) {
  const { t, locale } = useLanguage();
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });
  const quantity = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const { estimated } = recommendation;
  const values = [
    { label: "Potential write-off", value: recommendation.baselineLoss, format: money },
    { label: "Estimated purchase cost", value: estimated?.purchaseCost, format: money },
    { label: "Estimated net contribution", value: estimated?.contribution, format: money },
    { label: "Inventory cost recovery", value: estimated?.recovered, format: money },
    { label: "Estimated revenue", value: estimated?.revenue, format: money },
    { label: "Execution cost", value: estimated?.expenses, format: money },
    { label: "Units potentially saved from disposal", value: estimated?.wasteAvoided, format: quantity },
  ].flatMap(({ label, value, format }) => value === undefined ? [] : [{ label, value: format.format(value) }]);
  return values.length ? <dl className="rp-recommendation-metrics">
    {(compact ? values.slice(0, 2) : values).map(({ label, value }) => <div key={label}><dt>{t(label)}</dt><dd>{value}</dd></div>)}
  </dl> : compact ? <p className="rp-muted">{t("Financial estimate unavailable")}</p> : null;
}

export function StockActionQueue({ items, currency, sample, footer }: {
  items: { record: RecoveryCase; problem?: string; image?: string; action?: { href: string; label: string } }[];
  currency: string; sample?: boolean; footer?: ReactNode;
}) {
  const { t, locale } = useLanguage();
  const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" });
  return <Panel title={t("Inventory decisions")} action={sample && <Tag tone="blue">{t("Sample analytics")}</Tag>}>
    {items.length ? <ul className="rp-stock-actions">{items.map(({ record, problem, image, action }) => {
      const recommendation = record.recommendation;
      const closedRecommendation = recommendation?.nextAction?.kind === "supplier-inquiry" && supplierWindowClosed(record.returnRequestBy);
      const restricted = record.condition === "expired" || record.condition === "unsafe";
      const issue = problem ?? (record.condition === "expired" ? "Expired" : record.condition === "unsafe" ? "Unsafe" :
        record.condition === "unknown" ? "Condition unverified" : record.exposed > 0 ? "Expiring soon" : undefined);
      return <li key={JSON.stringify([record.productId, record.batchId, recommendation?.id])}>
        <div className="rp-stock-action-identity">
          <ProductIdentity name={record.productName ?? record.sku ?? record.productId} src={image} detail={[record.sku, record.batchCode].filter(Boolean).join(" · ")} />
          {record.expiresOn && <small className="rp-muted">{t("Expiry date")} · {date.format(new Date(record.expiresOn))}</small>}
        </div>
        <div className="rp-stock-action-detail">
          <div className="rp-stock-action-tags">
            {issue && <Tag tone={restricted || issue === "Out of stock" ? "red" : "amber"}>{t(issue)}</Tag>}
            {recommendation?.source === "ai" && <Tag tone="violet"><Glyph name="sparkle" size={14} /> {" " + t("AI recommendation")}</Tag>}
            {recommendation && <Tag>{t(closedRecommendation ? "Unavailable" : recommendation.status === "review" ? "Ready for review" : recommendation.status)}</Tag>}
          </div>
          <h3>{t(restricted ? "Stock write-off" : closedRecommendation ? "Supplier recovery" : recommendation?.title ?? "No recommendation ready")}</h3>
          {restricted ? <p>{t("Use the inventory record to confirm disposal for this batch.")}</p> : closedRecommendation
            ? <p>{t("The recorded supplier return window has closed.")}</p> : recommendation && <p>{t(recommendation.reason)}</p>}
          {!restricted && !closedRecommendation && recommendation?.evidence?.[0] && <p className="rp-muted">{t(recommendation.evidence[0])}</p>}
          {recommendation && (!closedRecommendation || restricted) && <RecoveryMetrics recommendation={restricted ? { ...recommendation, estimated: undefined } : recommendation} currency={currency} compact />}
        </div>
        {action && <a className="rp-btn rp-outline rp-stock-action-link" href={action.href}>{t(action.label)} <Glyph name="chevron" size={15} /></a>}
      </li>;
    })}</ul> : <Empty title={t("No stock decisions reported")} description={t("Open inventory to check stock or batch history.")} />}
    {footer}
  </Panel>;
}
