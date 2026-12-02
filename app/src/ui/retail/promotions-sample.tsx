"use client";

import { useLanguage } from "./i18n";
import { useMemo, useState } from "react";
import { DEMO_TODAY, inventoryRows } from "../../retail/development/model";
import { forecastProducts } from "../../retail/development/analytics";
import { sampleRecoveryCase, sampleStockActions } from "../../retail/development/stock-actions";
import { ProductIdentity } from "./product-identity";
import { PromotionsHead, Simulator } from "./promotions";
import { OptimizationCase, SupplierRecovery } from "./recovery";
import { hashRecord, optimizationHref, optimizationLocation } from "./navigation";
import { purchasingHref } from "./procurement";
import { StockActionQueue } from "./stock-actions";
import { Empty, Panel, Tag, type ScreenProps } from "./view";

export function PromotionsSample({ state, go, tab }: ScreenProps) {
  if (tab) return <SampleCase key={tab} state={state} go={go} tab={tab} />;
  return <SampleQueue state={state} />;
}

function SampleQueue({ state }: Pick<ScreenProps, "state">) {
  const { t } = useLanguage();
  const actions = useMemo(() => sampleStockActions(state, t), [state, t]);
  return <>
    <PromotionsHead inventory basket />
    <StockActionQueue currency="MYR" sample items={actions.map(({ record, problem, image }) => ({
      record, problem, image,
      action: record.condition === "expired" && record.batchId
        ? { href: hashRecord("inventory", `batch:${record.batchId}`), label: "Review write-off batches" }
        : record.recommendation?.nextAction?.kind === "purchase-plan"
          ? { href: purchasingHref("approval", record.recommendation.nextAction.planId), label: "Review replenishment" }
          : !record.batchId
            ? { href: purchasingHref("planning", record.productId), label: "Review stock and open orders" }
            : { href: optimizationHref(record.productId, record.batchId), label: "Review recommendation" },
    }))} />
  </>;
}

function SampleCase({ state, go, tab }: Pick<ScreenProps, "state" | "go" | "tab">) {
  const { t } = useLanguage();
  const { productId, batchId, marketing, companionId } = optimizationLocation(tab);
  const stock = useMemo(() => inventoryRows(state).filter(({ product, expired }) => product.active || expired > 0), [state]);
  const current = stock.find((row) => row.product.id === productId);
  const forecast = useMemo(() => productId ? forecastProducts(state).find((row) => row.product.id === productId) : undefined, [state, productId]);
  const record = current && sampleRecoveryCase(current, batchId, forecast?.velocity);
  const expiredBatch = record?.condition === "expired";
  const [secondId, setSecondId] = useState(companionId ?? "");
  const [supplier, setSupplier] = useState("");
  const second = stock.find(({ product }) => product.id !== productId && product.id === secondId);
  const suppliers = state.suppliers.filter((item) => item.active && state.quotes.some((quote) => quote.supplierId === item.id && quote.productId === productId));
  const selectedSupplier = suppliers.some((item) => item.id === supplier) ? supplier : suppliers.length === 1 ? suppliers[0]!.id : "";
  const choices = stock.filter(({ expiring, status, stock: available }) => available > 0 && (expiring > 0 || status === "Overstock"));
  return <>
    <PromotionsHead inventory basket detail />
    <OptimizationCase controls={<div className="rp-optimization-inputs">
    <Panel title={t("Catalog inputs")}><label className="rp-field">{t("Primary SKU")}<select value={current?.product.id ?? ""} onChange={(event) => { setSecondId(""); setSupplier(""); go(optimizationHref(event.target.value || undefined, undefined, !event.target.value)); }}>
      <option value="">{t("Enter assumptions manually")}</option>{stock.map(({ product }) => <option value={product.id} key={product.id}>{product.name} · {product.sku}</option>)}
    </select></label>
      {current && <label className="rp-field">{t("Batch")}<select value={batchId ?? ""} onChange={(event) => go(optimizationHref(current.product.id, event.target.value || undefined))}>
        <option value="">{t("All sellable batches")}</option>{current.batches.filter((item) => item.quantity > 0).map((item) => <option key={item.id} value={item.id}>{item.code} · {item.expiry ?? "—"}</option>)}
      </select></label>}
    </Panel>
    {!expiredBatch && (!batchId || record) && <details className="rp-panel rp-optimization-opportunities"><summary>{t("View marketing opportunities")}</summary>
    <Panel title={t("Marketing opportunities")} action={<Tag>{t("Sample records")}</Tag>} description={t("Rule-based opportunities from the current sample stock.")}>
      {!choices.length ? <Empty title={t("No sellable stock with matching signals")} /> : <ul className="rp-action-list">{choices.map(({ product, expiring, stock: ready, expired }) =>
        <li key={product.id}><ProductIdentity name={product.name} src={product.image} detail={product.sku} /><div><strong>{expiring ? t("Expiring soon") : t("Overstock")}</strong><p>{expiring ? t("{0} sellable units expire within 7 days", [expiring]) : t("{0} available · above maximum stock", [ready])}{expired ? t(" · {0} expired units excluded", [expired]) : ""}</p></div><a href={optimizationHref(product.id, undefined, true)} className="rp-inline-link">{t("Simulate offer")}</a></li>)}</ul>}
    </Panel>
    </details>}</div>} key={tab ?? ""} record={record} product={current?.product} currency="MYR" startMarketing={marketing} blocked={!!batchId && !record} sample
      supplierRecovery={current && <SupplierRecovery key={current.product.id} product={current.product} record={record} supplier={selectedSupplier}
        supplierPicker={<label className="rp-field">{t("Supplier")}<select name="recovery-supplier" value={selectedSupplier} onChange={(event) => setSupplier(event.target.value)}>
          <option value="">{t("Select supplier")}</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
        </select></label>} />}
      marketing={<Simulator key={current?.product.id ?? "manual"} primary={current && { name: current.product.name, price: current.product.price, cost: current.product.cost, available: record?.available, exposed: record?.exposed, src: current.product.image, detail: current.product.sku }}
      currency="MYR" selectedCompanion={second && { name: second.product.name, price: second.product.price, cost: second.product.cost, available: second.stock }}
      companionPicker={<label className="rp-field">{t("Bundle SKU")}<select value={secondId} onChange={(event) => setSecondId(event.target.value)}><option value="">{t("Enter assumptions manually")}</option>
        {stock.filter((row) => row.stock > 0 && row.product.id !== productId).map(({ product }) => <option value={product.id} key={product.id}>{product.name} · {product.sku}</option>)}
      </select></label>} />} />
    <p className="rp-muted">{t("Sample inventory as of") + " "}{DEMO_TODAY}{t(". Outcomes are based on your assumptions.")}</p>
  </>;
}
