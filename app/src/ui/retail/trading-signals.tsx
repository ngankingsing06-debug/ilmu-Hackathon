"use client";

import { useState } from "react";
import type { ReadResult } from "../../retail/contracts";
import { useRetail } from "../../retail/live-state";
import { SourceTag } from "./demand-visuals";
import { useLanguage } from "./i18n";
import { ResourceTable, useDisplay } from "./live-controls";
import { insightHref, optimizationHref } from "./navigation";
import { ProductIdentity } from "./product-identity";
import { purchasingHref } from "./procurement";
import { Empty, Modal, Panel, Tag } from "./view";
import { InsightLinks } from "./workflow";

type Signal = ReadResult<"tradingSignals">["items"][number];
const labels = { "sell-out": "Observed sell-out", substitution: "Possible substitution", decline: "Sustained sales decline" };
const notes = {
  "sell-out": "A recorded sell-out is separate from a future stockout forecast. Unmet demand and lost revenue are estimates.",
  substitution: "The pattern needs repeated comparisons during stockouts. A basket association alone is not substitution evidence.",
  decline: "Check stock availability and seasonal changes before treating lower sales as lower demand.",
};

export function SignalsUnavailable() {
  const { t } = useLanguage();
  return <Panel title={t("Trading signals")}>
    <Empty title={t("Trading evidence unavailable")} description={t("Recorded stockouts, time-stamped sales and comparable periods are needed to show these signals.")} />
    <InsightLinks items={[{ href: "#insights/forecast", label: "Demand forecast" }, { href: "#insights/basket", label: "Market basket", icon: "link" }]} />
  </Panel>;
}

export function TradingSignals() {
  const { t, locale } = useLanguage();
  const { session } = useRetail();
  const { date, money, quantity } = useDisplay();
  const [signal, setSignal] = useState<Signal>();
  const evidence = signal?.details?.kind === signal?.kind ? signal?.details : undefined;
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: session.workspace.timeZone });
  const units = (value: number | undefined, unit?: string) => value === undefined ? "—" : [quantity(value), unit].filter(Boolean).join(" ");
  return <>
    <ResourceTable resource="tradingSignals" title={t("Trading signals")} description={t("Review the recommended action, then open the evidence before deciding.")} searchable={false} rowKey={(item) => item.id} columns={[
      { label: "Product", render: (item) => <ProductIdentity name={item.productName} detail={item.sku} src={item.imageUrl} /> },
      { label: "Signal", render: (item) => <><Tag>{t(labels[item.kind])}</Tag><p>{date(item.observedOn)}</p>
        {item.kind === "substitution" && item.details?.kind === "substitution" && <p translate="no">{item.details.substituteName}</p>}</> },
      { label: "Suggested action", render: (item) => <>{item.action}<br /><SourceTag source={item.source} /></> },
      { label: "Evidence", render: (item) => <button type="button" className="rp-btn rp-outline" onClick={() => setSignal(item)}>
        {t("Review evidence")}<span className="rp-sr-only"> {item.productName}</span></button> },
    ]} />
    {signal && <Modal title={t(labels[signal.kind])} description={signal.productName} onClose={() => setSignal(undefined)}>
      <div className="rp-stack">
        <div className="rp-source-banner"><div><strong>{t("Suggested action")}</strong><p>{signal.action}</p></div><SourceTag source={signal.source} /></div>
        <p>{signal.evidence}</p>
        {evidence?.kind === "sell-out" && <dl className="rp-definition">
          <div><dt>{t("Actual sell-out time")}</dt><dd>{time.format(new Date(evidence.soldOutAt))}</dd></div>
          <div><dt>{t("Stockout duration (minutes)")}</dt><dd>{quantity(evidence.durationMinutes)}</dd></div>
          <div><dt>{t("Historical demand")}</dt><dd>{units(evidence.historicalDemand, evidence.unit)}</dd></div>
          <div><dt>{t("Estimated unmet demand")}</dt><dd>{units(evidence.unmetDemand, evidence.unit)}</dd></div>
          {evidence.estimatedLostRevenue !== undefined && <div><dt>{t("Estimated lost revenue")}</dt><dd>{money(evidence.estimatedLostRevenue)}</dd></div>}
        </dl>}
        {evidence?.kind === "substitution" && <dl className="rp-definition">
          <div><dt>{t("Possible substitution")}</dt><dd translate="no">{[evidence.substituteName, evidence.substituteSku].filter(Boolean).join(" · ")}</dd></div>
          <div><dt>{t("Comparable stockout days")}</dt><dd>{quantity(evidence.matchedDays)}</dd></div>
          <div><dt>{t("Sales rate vs. usual")}</dt><dd>{evidence.salesRateRatio === undefined ? "—" : `${quantity(evidence.salesRateRatio)}×`}</dd></div>
        </dl>}
        {evidence?.kind === "decline" && <dl className="rp-definition">
          <div><dt>{t("Recent comparable period ({0} days)", [quantity(evidence.windowDays)])}</dt><dd>{units(evidence.recentUnits, evidence.unit)}</dd></div>
          <div><dt>{t("Previous comparable period")}</dt><dd>{units(evidence.previousUnits, evidence.unit)}</dd></div>
          {evidence.supplyLimited === true && <div><dt>{t("Stock availability")}</dt><dd>{t("Supply constraints may explain the decline.")}</dd></div>}
        </dl>}
        <p className="rp-muted">{t(notes[signal.kind])}</p>
        <InsightLinks items={[
          { href: insightHref("forecast", signal.productId), label: "Demand forecast" },
          ...(session.sections.includes("promotions") ? [{ href: optimizationHref(signal.productId), label: "Stock actions", icon: "tag" }] : []),
          ...(session.sections.includes("purchasing") ? [{ href: purchasingHref("planning", signal.productId), label: "Review replenishment", icon: "cart" }] : []),
        ]} />
      </div>
    </Modal>}
  </>;
}
