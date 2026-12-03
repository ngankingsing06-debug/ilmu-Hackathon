"use client";

import { useLanguage } from "./i18n";
import { useState } from "react";
import { useRead, useRetail } from "../../retail/live-state";
import { promotionScenario } from "../../retail/promotion-simulator";
import { ProductIdentity } from "./product-identity";
import { AmountField, PageControls, RecordPicker, RemoteState, numericField, useDisplay } from "./live-controls";
import { Empty, Glyph, PageHead, Panel, Tag } from "./view";
import { InsightLinks, InventoryViews } from "./workflow";
import { hashRecord, optimizationHref, optimizationLocation } from "./navigation";
import { purchasingHref } from "./procurement";
import { StockActionQueue } from "./stock-actions";
import { LiveSupplierRecovery, OptimizationCase, RecoveryApproval } from "./recovery";

type ScenarioProduct = { name: string; price?: number; cost?: number; available?: number; exposed?: number; src?: string; detail?: string };
const strategies = [
  ["clearance", "Clearance or limited-time discount"],
  ["volume", "Volume tier / buy more, save more"],
  ["bundle", "Multi-product bundle"],
  ["placement", "Cross-selling or product placement"],
] as const;
type Strategy = (typeof strategies)[number][0];
type Scenario = NonNullable<ReturnType<typeof promotionScenario>>;

export function Simulator({ primary, currency, selectedCompanion, companionPicker, companionPending = false }: {
  primary?: ScenarioProduct; currency: string; selectedCompanion?: ScenarioProduct;
  companionPicker?: React.ReactNode;
  companionPending?: boolean;
}) {
  const { t, locale } = useLanguage();
  const [strategy, setStrategy] = useState<Strategy>("clearance");
  const [results, setResults] = useState<{ base: Scenario; proposal: Scenario; baseline: number; proposed: number }>();
  const [issue, setIssue] = useState("");
  const format = new Intl.NumberFormat(locale, { style: "currency", currency });
  const money = (value: number) => format.format(value);
  const minorUnits = format.resolvedOptions().maximumFractionDigits ?? 2;
  const step = String(10 ** -minorUnits);
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const bundle = strategy === "bundle";
  const input = (fields: FormData, key: string) => numericField(fields, key);
  function compare(form: HTMLFormElement, showIssue: boolean) {
    const invalid = Array.from(form.elements).some((element) => element instanceof HTMLInputElement && !element.validity.valid);
    if (invalid) {
      setResults(undefined);
      setIssue("");
      return;
    }
    const fields = new FormData(form);
    const items = [{ units: strategy === "volume" ? input(fields, "offer-units") : 1, unitPrice: input(fields, "regular"), unitCost: input(fields, "cost"), eligibleStock: input(fields, "stock") }];
    if (bundle) items.push({ units: input(fields, "companion-units"), unitPrice: input(fields, "companion-price"), unitCost: input(fields, "companion-cost"), eligibleStock: input(fields, "companion-stock") });
    const regular = items.reduce((sum, item) => sum + item.unitPrice * item.units, 0);
    const shared = { items, exposedPrimaryUnits: input(fields, "exposed"), minorUnits };
    const baseline = input(fields, "baseline");
    const proposed = input(fields, "proposed");
    const base = promotionScenario({ ...shared, price: regular, sold: baseline, operatingCost: 0 });
    const proposal = promotionScenario({ ...shared, price: strategy === "placement" ? regular : input(fields, "offer-price"), sold: proposed, operatingCost: input(fields, "expense") });
    if (!base || !proposal) {
      setResults(undefined);
      setIssue(showIssue ? "Check sellable stock for every item, exposed units, and the offer price. Expected sales must fit the available stock and the offer price must be at or below the regular price." : "");
      return;
    }
    setIssue("");
    setResults({ base, proposal, baseline, proposed });
  }
  const rows: { label: string; show: (row: Scenario, sold: number) => string }[] = [
    { label: "Estimated offers sold", show: (_row, sold) => number.format(sold) },
    { label: "Estimated revenue", show: (row) => money(row.revenue) },
    { label: "Cost of goods sold", show: (row) => money(row.cost) },
    { label: "Gross profit", show: (row) => money(row.profit) },
    { label: "Gross margin", show: (row) => row.margin === undefined ? "—" : percent.format(row.margin) },
    { label: "Customer discount", show: (row) => money(row.customerDiscount) },
    { label: "Remaining primary units", show: (row) => number.format(row.remainingPrimaryUnits) },
    { label: "Potential write-off", show: (row) => money(row.writeOff) },
    { label: "Units at risk of write-off", show: (row) => number.format(row.writeOffUnits) },
    { label: "Expiry-exposed units sold", show: (row) => number.format(row.avoidedWriteOffUnits) },
    { label: "At-risk inventory cost recovered", show: (row) => money(row.recoveredStockCost) },
    { label: "Break-even offers", show: (row) => row.breakEven === undefined ? "Not reached within sellable stock" : number.format(row.breakEven) },
    { label: "Estimated net contribution", show: (row) => money(row.contribution) },
    { label: "Estimated net loss", show: (row) => money(Math.max(0, -row.contribution)) },
  ];

  return <Panel title={t("Financial impact simulator")} description={t("Compare an offer with regular pricing using your own volume assumptions.")} action={<Tag tone="blue">{t("What-if only")}</Tag>}>
    {primary && <div className="rp-scenario-product"><ProductIdentity name={primary.name} src={primary.src} detail={primary.detail} /></div>}
    <form className="rp-stack" onSubmit={(event) => { event.preventDefault(); compare(event.currentTarget, true); }}
      onChange={(event) => {
        if (event.target instanceof HTMLInputElement && !(bundle && companionPending)) compare(event.currentTarget, !!results);
        else { setResults(undefined); setIssue(""); }
      }}>
      <div className="rp-sim-fields">
        <fieldset className="rp-item"><legend>{t("Offer and stock")}</legend><div className="rp-fields">
          <label className="rp-field rp-full">{t("Strategy")}<select value={strategy} onChange={(event) => setStrategy(event.target.value as Strategy)}>{strategies.map(([id, label]) => <option value={id} key={id}>{t(label)}</option>)}</select></label>
          <AmountField label={t("Regular unit price")} name="regular" value={primary?.price} step={step} />
          <AmountField label={t("Unit cost")} name="cost" value={primary?.cost} step={step} />
          <AmountField label={t("Sellable units during offer")} name="stock" value={primary?.available} max={primary?.available} step=".001" />
          <AmountField label={t("Units at risk of expiry")} name="exposed" value={primary?.exposed ?? 0} step=".001" />
          {strategy === "volume" && <AmountField label={t("Units per offer")} name="offer-units" min={2} max={1000} step="1" />}
          {strategy !== "placement" && <AmountField label={t("Offer price")} name="offer-price" step={step} />}
        </div>
        <p className="rp-muted">{t("Exclude expired or otherwise unsellable stock. Prioritize the soonest-expiring sellable units.")}</p></fieldset>
        <fieldset className="rp-item"><legend>{t("Sales assumptions")}</legend><div className="rp-fields">
          <AmountField label={t("Expected offers sold at regular price")} name="baseline" step="1" />
          <AmountField label={t("Expected offers sold with promotion")} name="proposed" step="1" />
          <AmountField label={t("Additional campaign cost")} name="expense" step={step} value={0} />
        </div><p className="rp-muted">{t("Each volume tier can be tested separately. Bundle comparisons use the same items at regular prices.")}</p></fieldset>
      </div>
      {bundle && <fieldset className="rp-item"><legend>{t("Second SKU in the bundle")}</legend>{companionPicker}<div className="rp-fields" key={selectedCompanion?.name ?? "manual"}>
        <AmountField label={t("Second SKU unit price")} name="companion-price" value={selectedCompanion?.price} step={step} />
        <AmountField label={t("Second SKU unit cost")} name="companion-cost" value={selectedCompanion?.cost} step={step} />
        <AmountField label={t("Second SKU sellable stock")} name="companion-stock" value={selectedCompanion?.available} max={selectedCompanion?.available} step=".001" />
        <AmountField label={t("Second SKU units per bundle")} name="companion-units" value={1} min={.001} max={1000} step=".001" />
      </div></fieldset>}
      {issue && <p role="alert" className="rp-inline-error">{t(issue)}</p>}
      <div><button type="submit" className="rp-btn rp-primary" disabled={bundle && companionPending}><Glyph name="chart" /> {" " + t("Compare scenarios")}</button></div>
    </form>
    {results && <div className="rp-scenario-results" aria-live="polite">
      <div className="rp-source-banner"><div><strong>{money(results.proposal.contribution - results.base.contribution)} {" " + t("change in estimated contribution")}</strong><p>{t("Gross profit less potential write-off and campaign costs. Volumes use your assumptions. Set approved prices in your POS.")}</p></div></div>
      <div className="rp-table-wrap"><table aria-label={t("Scenario comparison")}><thead><tr><th scope="col">{t("Measure")}</th><th scope="col">{t("Regular price")}</th><th scope="col">{t("Proposed offer")}</th></tr></thead>
        <tbody>{rows.map(({ label, show }) => <tr key={label}><th scope="row">{t(label)}</th><td>{show(results.base, results.baseline)}</td><td>{show(results.proposal, results.proposed)}</td></tr>)}</tbody>
      </table></div>
    </div>}
  </Panel>;
}

export function PromotionsHead({ inventory, basket, detail = false }: { inventory: boolean; basket: boolean; detail?: boolean }) {
  const { t } = useLanguage();
  return <><PageHead title={t("Stock actions")} description={t(detail ? "Review the prepared action and its evidence before deciding." : "Review inventory problems, recommended actions and estimated financial impact.")} />
    {inventory && <InventoryViews active="actions" showActions />}
    <InsightLinks items={[
      ...(detail ? [{ href: optimizationHref(), label: "All stock actions", icon: "inventory" }] : []),
      ...(basket ? [{ href: "#insights/risk", label: "Stock risks", icon: "alert" }] : []),
    ]} />
    {!detail && <details className="rp-progressive rp-stock-tools">
      <summary>{t("More stock tools")}</summary>
      <InsightLinks items={[{ href: optimizationHref(undefined, undefined, true), label: "Open what-if simulator", icon: "chart" }]} />
    </details>}
  </>;
}

export function PromotionsLive({ productId: tab }: { productId?: string }) {
  return tab ? <LiveCase key={tab} tab={tab} /> : <LiveStockQueue />;
}

function LiveStockQueue() {
  const { t } = useLanguage();
  const { session } = useRetail();
  const [cursor, setCursor] = useState<string>();
  const allowed = session.actions.includes("viewStockRecoveryCases");
  const inventory = session.sections.includes("inventory");
  const priorities = useRead("stockRecoveryCases", { cursor, limit: 12 }, allowed);
  const result = priorities.result;
  return <>
    <PromotionsHead inventory={inventory} basket={session.sections.includes("insights")} />
    {!allowed ? <Empty title={t("Recommendations unavailable")} description={t("Stock recovery evidence requires a connected service. What-if scenarios use your inputs.")} />
      : result.status === "ready" ? <StockActionQueue currency={session.workspace.currency}
        footer={<PageControls page={result.data} move={setCursor} />}
        items={result.data.items.map((record) => {
          const next = record.recommendation?.nextAction;
          const restricted = record.condition === "expired" || record.condition === "unsafe";
          const canOpenPlan = record.condition === "sellable" && next?.kind === "purchase-plan" &&
            session.sections.includes("purchasing") && session.actions.includes("viewPurchasePlans");
          return {
            record, problem: record.recommendation?.issue, image: record.imageUrl,
            action: restricted && record.batchId && inventory
              ? { href: hashRecord("inventory", `batch:${record.batchId}`), label: "Review write-off batches" }
              : canOpenPlan ? { href: purchasingHref("approval", next.planId), label: "Review replenishment" }
              : session.actions.includes("viewStockRecovery") ? {
                href: optimizationHref(record.productId, record.batchId),
                label: record.condition === "sellable" && next?.kind === "supplier-inquiry" && session.sections.includes("suppliers") ? "Review supplier inquiry" : "Review recommendation",
              } : undefined,
          };
        })} /> : <RemoteState loading={result.status === "loading"} error={result.status === "error" ? result.error : undefined} retry={priorities.retry} />}
  </>;
}

function LiveCase({ tab }: { tab: string }) {
  const { t } = useLanguage();
  const { session, go } = useRetail();
  const showProducts = session.sections.includes("products");
  const { productId, batchId, marketing, companionId } = optimizationLocation(tab);
  const recoveryAllowed = session.actions.includes("viewStockRecovery");
  const [companion, selectCompanion] = useState(companionId ?? "");
  const product = useRead("product", { id: productId }, showProducts && !!productId);
  const second = useRead("product", { id: companion }, showProducts && !!companion && companion !== productId);
  const stock = useRead("stockRecovery", { productId, batchId }, !!productId && recoveryAllowed, 30_000);
  const record = stock.result.status === "ready" && stock.result.data.productId === productId &&
    (!batchId || stock.result.data.batchId === batchId) ? stock.result.data : undefined;
  const selected = showProducts && productId && product.result.status === "ready" ? product.result.data : undefined;
  const related = companion !== productId && second.result.status === "ready" ? second.result.data : undefined;
  const primary = selected && { name: selected.name, price: selected.sellingPrice, cost: selected.costPrice, available: selected.available, src: selected.imageUrl, detail: [selected.brand, selected.packaging, selected.sku].filter(Boolean).join(" · ") };
  const recoveryProduct = selected ? { id: selected.id, name: selected.name, sku: selected.sku, cost: selected.costPrice, price: selected.sellingPrice }
    : record?.productName && record.sku ? { id: record.productId, name: record.productName, sku: record.sku } : undefined;
  const waiting = !!productId && recoveryAllowed && stock.result.status === "loading";
  const showOffers = record?.condition !== "expired" && record?.condition !== "unsafe" && (!batchId || record?.condition === "sellable");
  return <>
    <PromotionsHead inventory={session.sections.includes("inventory")} basket={session.sections.includes("insights")} detail />
    {productId && (stock.result.status === "error"
      ? <RemoteState error={stock.result.error} retry={stock.retry} />
      : !recoveryAllowed && <p className="rp-source-banner">{t("Stock recovery evidence requires a connected service. What-if scenarios use your inputs.")}</p>)}
    <OptimizationCase controls={<div className="rp-optimization-inputs">
    {showProducts && <Panel title={t("Catalog inputs")}>
      <RecordPicker resource="productOptions" name="simulation-product" label={t("Primary SKU")} key={productId ?? "none"} existing={productId ? { id: productId, label: selected?.name ?? productId } : undefined}
        onPick={(id) => { selectCompanion(""); go(optimizationHref(id)); }} />
      {productId && product.result.status === "error" && <p role="alert" className="rp-inline-error">{t("Catalog values could not be loaded. Enter assumptions manually or select another SKU.")}</p>}
    </Panel>}
    {showOffers && <details className="rp-panel rp-optimization-opportunities"><summary>{t("View marketing opportunities")}</summary>
      {session.actions.includes("viewPromotionCandidates") ? <PromotionOpportunities /> : <Empty title={t("Recommendations unavailable")} description={t("This workspace has no marketing feed. Compare offers using your own assumptions.")} />}
    </details>}
    </div>} key={tab ?? ""} record={record} product={recoveryProduct} startMarketing={marketing} currency={session.workspace.currency}
      approval={record?.recommendation && record.condition === "sellable" && <RecoveryApproval recommendation={record.recommendation} />}
      waiting={waiting} blocked={!!batchId && !waiting && (!record || record.condition === "unknown")}
      showInventory={session.sections.includes("inventory")} showPurchasing={session.sections.includes("purchasing")}
      supplierRecovery={recoveryProduct && <LiveSupplierRecovery key={JSON.stringify([recoveryProduct.id, record?.batchId, record?.supplierId, record?.recommendation?.version])} product={recoveryProduct} record={record} />}
      marketing={<Simulator key={selected?.id ?? productId ?? "manual"} primary={primary && record ? { ...primary, available: record.available, exposed: record.exposed } : primary} currency={session.workspace.currency}
      selectedCompanion={related && { name: related.name, price: related.sellingPrice, cost: related.costPrice, available: related.available }}
      companionPending={showProducts && !!companion && (companion === productId || second.result.status === "loading")}
      companionPicker={showProducts && <><RecordPicker resource="productOptions" name="bundle-product" label={t("Bundle SKU")} onPick={selectCompanion} />
        {companion && companion === productId && <p className="rp-inline-error" role="alert">{t("Choose a different SKU, or use a volume tier for several units of the same SKU.")}</p>}</>} />} />
  </>;
}

function PromotionOpportunities() {
  const { t } = useLanguage();
  const [cursor, setCursor] = useState<string>();
  const { date } = useDisplay();
  const { session } = useRetail();
  const result = useRead("promotionCandidates", { cursor, limit: 8 });
  return <Panel title={t("Marketing opportunities")} description={t("Review stock and sales evidence before comparing an offer.")}>
    {result.result.status === "ready" ? <>
      {result.result.data.items.length ? <ul className="rp-action-list">{result.result.data.items.map((row) => <li key={row.id}>
        <ProductIdentity name={row.productName} src={row.imageUrl} detail={row.sku} />
        <div><strong>{row.strategy}</strong><p>{row.rationale}</p><small>{row.evidence}</small></div>
        {row.source === "ai" && <Tag tone="violet"><Glyph name="sparkle" size={14} /> {" " + t("AI recommendation")}</Tag>}
        {row.sellableUntil && row.sellableUntil < session.workspace.businessDate
          ? <Tag tone="red">{t("Expired")}</Tag>
          : <a href={optimizationHref(row.productId, undefined, true)} className="rp-inline-link">{t("Simulate offer")}{row.sellableUntil && t(" · until {0}", [date(row.sellableUntil)])}</a>}
      </li>)}</ul> : <Empty title={t("No eligible offers reported")} />}
      <PageControls page={result.result.data} move={setCursor} />
    </> : <RemoteState loading={result.result.status === "loading"} error={result.result.status === "error" ? result.result.error : undefined} retry={result.retry} />}
  </Panel>;
}
