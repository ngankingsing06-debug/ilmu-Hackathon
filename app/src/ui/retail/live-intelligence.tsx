"use client";

import { useLanguage } from "./i18n";
import { LivePurchaseOrdersEntry } from "./order-entry";
import { useState } from "react";
import type { CommandResult, ReadResult } from "../../retail/contracts";
import { useRead, useRetail } from "../../retail/live-state";
import { AmountField, DataTable, FormModal, LabelStatus, RecordPicker, RemoteState, ResourceTable, numericField, stringField, useAllowed, useDisplay } from "./live-controls";
import { Empty, Glyph, Modal, PageHead, Panel, Tabs, Tag } from "./view";
import { BasketRelationship, DemandTimeline, SourceTag } from "./demand-visuals";
import { ProductIdentity } from "./product-identity";
import { ProcurementStages, PurchasePlansLive, purchasingHref, purchasingLocation } from "./procurement";
import { OrderRegister } from "./live-orders";
import { InsightLinks } from "./workflow";
import { hashRecord, insightLocation, optimizationHref } from "./navigation";
import { SignalsUnavailable, TradingSignals } from "./trading-signals";
import { WhatsAppDraftLink } from "./whatsapp-draft";

const insightTabs = [{ id: "forecast", label: "Demand forecast" }, { id: "basket", label: "Market basket" }, { id: "risk", label: "Inventory risks" }, { id: "signals", label: "Trading signals" }];
type Forecast = ReadResult<"forecast">["items"][number];
type Quote = ReadResult<"quotes">["items"][number];
type Suggestion = ReadResult<"replenishment">["items"][number];
type Comparison = ReadResult<"comparison">["items"][number];

export function InsightsLive({ tab }: { tab?: string }) {
  const { t } = useLanguage();
  const { go, session } = useRetail();
  const { date, quantity, percentage, money } = useDisplay();
  const [forecast, setForecast] = useState<Forecast>();
  const [basket, setBasket] = useState<ReadResult<"basket">["items"][number]>();
  const canViewSignals = session.actions.includes("viewTradingSignals");
  const { view, productId } = insightLocation(tab);
  const selected = view === "basket" || view === "risk" || view === "signals" ? view : "forecast";
  const summary = useRead("riskSummary", {}, selected === "risk" && session.actions.includes("viewRiskSummary"));
  const riskData = selected === "risk" && summary.result.status === "ready" ? summary.result.data : undefined;
  return <>
    <PageHead title={t("Trading insights")} description={t("Plan for changes in demand, find products sold together and catch stock risks early.")} />
    <div className="rp-viewbar"><Tabs items={insightTabs} value={selected} onChange={(next) => { setForecast(undefined); setBasket(undefined); go(`insights/${next}`); }} /><InsightLinks items={[...(session.sections.includes("promotions") ? [{ href: "#optimization", label: "Stock actions", icon: "tag" }] : []), ...(session.sections.includes("purchasing") ? [{ href: "#purchasing", label: "Replenishment", icon: "cart" }] : [])]} /></div>
    {selected === "signals" && (canViewSignals ? <TradingSignals /> : <SignalsUnavailable />)}
    {riskData && <dl className="rp-op-stats rp-risk-stats">{[["Out of stock", riskData.outOfStock], ["Stockout forecast", riskData.stockout], ["Expiring soon", riskData.expiring], ["Expired", riskData.expired], ["Overstock", riskData.overstock], ["Slow-moving", riskData.slow]].map(([label, value]) => <div key={label}><dt>{t(String(label))}</dt><dd>{quantity(Number(value))}</dd></div>)}{riskData.lossExposure !== undefined && <div><dt>{t("Loss exposure")}</dt><dd>{money(riskData.lossExposure)}</dd></div>}</dl>}
    {selected === "forecast" && <ResourceTable key={productId} resource="forecast" title={t("Demand outlook")} rowKey={(item) => item.id} query={{ horizon: 7, productId }}
      filters={[{ name: "horizon", label: "Forecast days", options: ["7", "14", "30"] }]}
      columns={[
        { label: "Product", render: (item) => <button type="button" className="rp-btn rp-outline" onClick={() => setForecast(item)}><ProductIdentity name={item.productName} src={item.imageUrl} detail={[item.brand, item.packaging, item.sku].filter(Boolean).join(" · ")} /></button> },
        { label: "Observed", render: (item) => `${quantity(item.observedUnits)} ${item.unit}` },
        { label: "Forecast", render: (item) => item.result.status === "ready" ? <>{quantity(item.result.demand)} {item.unit}<br /><SourceTag source={item.result.source} /></> : <Tag>{item.result.status === "insufficient-data" ? t("Insufficient data") : t("Unavailable")}</Tag> },
        { label: "Range", render: (item) => item.result.status === "ready" ? `${quantity(item.result.low)} – ${quantity(item.result.high)}` : "—" },
        { label: "Estimated stockout", render: (item) => item.result.status === "ready" ? date(item.result.stockoutOn) : "—" },
      ]} />}
    {selected === "basket" && <ResourceTable resource="basket" title={t("Market basket associations")} description={t("Support and confidence are shares of recorded transactions. Lift compares the likelihood of buying items together with the usual purchase rate.")}
      rowKey={(item) => item.id} columns={[
        { label: "Purchased items", render: (item) => <div className="rp-basket-products">{item.antecedent.map((name, index) => <ProductIdentity key={index} name={name} src={item.antecedentImageUrls?.length === item.antecedent.length ? item.antecedentImageUrls[index] : undefined} />)}</div> }, { label: "Often bought with", render: (item) => <ProductIdentity name={item.consequent} src={item.consequentImageUrl} /> },
        { label: "Support", render: (item) => percentage(item.support) }, { label: "Confidence", render: (item) => percentage(item.confidence) },
        { label: "Lift", render: (item) => `${quantity(item.lift)}×` }, { label: "Baskets", render: (item) => quantity(item.transactions) }, { label: "Suggested action", render: (item) => item.action || "—" },
        { label: "Evidence", render: (item) => <button type="button" className="rp-btn rp-outline" onClick={() => setBasket(item)}>{t("Review evidence")}<span className="rp-sr-only"> {item.consequent}</span></button> },
      ]} />}
    {selected === "risk" && <ResourceTable resource="risks" title={t("Inventory risk register")} rowKey={(item) => item.id} filters={[{ name: "status", label: "Severity", options: ["high", "medium", "low"] }]}
      columns={[
        { label: "Product", render: (item) => <ProductIdentity name={item.productName} src={item.imageUrl} /> }, { label: "Risk", render: (item) => <>{item.risk}<br /><LabelStatus value={item.severity} /></> },
        { label: "Expected", render: (item) => <>{date(item.expectedOn)}{item.daysRemaining !== undefined && <><br /><small>{quantity(item.daysRemaining)} {" " + t("days remaining")}</small></>}</> }, { label: "Reason", render: (item) => item.reason }, { label: "Suggested action", render: (item) => <>{item.action}<br /><SourceTag source={item.source} />{item.exposure !== undefined && <p className="rp-muted">{money(item.exposure)} {" " + t("at risk")}</p>}</> },
        { label: "Review", render: (item) => {
          const supplyRisk = item.riskCode ? item.riskCode === "supply" : /stockout|low stock|out of stock/i.test(item.risk);
          const requiresBatch = item.riskCode ? ["expired", "unsafe"].includes(item.riskCode) : /expired|unsafe/i.test(item.risk);
          const stockLink = session.sections.includes("inventory") && item.batchId ? hashRecord("inventory", "batch:" + item.batchId)
            : session.sections.includes("inventory") && item.sku ? hashRecord("inventory", "sku:" + item.sku)
              : session.sections.includes("products") ? hashRecord("products", item.productId) : undefined;
          return <div className="rp-stack">
            {stockLink && <a className="rp-inline-link" href={stockLink}>{t("Review stock")}</a>}
            {session.sections.includes("purchasing") && supplyRisk && <a className="rp-inline-link" href={purchasingHref("planning", item.productId)}>{t("Replenish")}</a>}
            {session.sections.includes("promotions") && !supplyRisk && (!requiresBatch || item.batchId) &&
              <a className="rp-inline-link" href={optimizationHref(item.productId, item.batchId)}>{t("Compare stock recovery options")}</a>}
          </div>;
        } },
      ]} />}
    {basket && <Modal title={t("Cross-selling opportunity")} onClose={() => setBasket(undefined)}>
      <BasketRelationship antecedent={basket.antecedent.map((name, index) => ({ key: String(index), name, photo: basket.antecedentImageUrls?.length === basket.antecedent.length ? basket.antecedentImageUrls[index] : undefined, detail: [basket.antecedentDetails?.[index]?.brand, basket.antecedentDetails?.[index]?.packaging].filter(Boolean).join(" · ") }))}
        consequent={{ key: basket.id, name: basket.consequent, photo: basket.consequentImageUrl, detail: [basket.consequentBrand, basket.consequentPackaging].filter(Boolean).join(" · ") }}
        lift={`${quantity(basket.lift)}×`} confidence={percentage(basket.confidence)} support={percentage(basket.support)} baskets={quantity(basket.transactions)} />
      {basket.action && <p>{basket.action}</p>}<SourceTag source={basket.source} />
      {session.sections.includes("promotions") && basket.consequentProductId &&
        <a className="rp-btn rp-outline" onClick={() => setBasket(undefined)} href={optimizationHref(basket.consequentProductId, undefined, true,
          basket.antecedent.length === 1 && basket.antecedentProductIds?.length === 1 ? basket.antecedentProductIds[0] : undefined)}>
          {t(basket.antecedent.length === 1 && basket.antecedentProductIds?.length === 1 ? "Compare a promotion" : "Simulate an offer for this SKU")}</a>}
    </Modal>}
    {forecast && <ForecastDetail item={forecast} close={() => setForecast(undefined)} />}
  </>;
}

function ForecastDetail({ item, close }: { item: Forecast; close: () => void }) {
  const { t } = useLanguage();
  const { session } = useRetail();
  const { date, quantity } = useDisplay();
  const result = item.result;
  const ready = result.status === "ready" ? result : undefined;
  const max = ready ? Math.max(1, ready.high, ready.demand, item.observedUnits) : 1;
  return <Modal title={t("Demand for {0}", [item.productName])} description={t("{0}-day forecast · {1}", [item.horizonDays, item.unit])} onClose={close}>
    {result.status !== "ready" ? <Empty title={result.status === "unavailable" ? t("Forecast unavailable") : t("Insufficient sales history")} description={result.reason} /> : <div className="rp-stack">
      <div className="rp-scenario-product"><ProductIdentity name={item.productName} src={item.imageUrl} detail={[item.brand, item.packaging, item.sku].filter(Boolean).join(" · ")} /> <SourceTag source={result.source} /></div>
      <DemandTimeline observed={result.historicalSeries} prediction={result.forecastSeries} formatUnits={quantity} formatDate={date} />
      <figure className="rp-live-forecast"><figcaption>{t("Forecast and observed volume")}</figcaption>
        {[{ label: "Observed", value: item.observedUnits }, { label: "Forecast", value: result.demand }].map(({ label, value }) => <div key={label}><span>{t(label)}</span><div className="rp-meter" aria-hidden="true"><i style={{ width: `${100 * value / max}%` }} /></div><strong>{quantity(value)}</strong></div>)}
      </figure>
      <dl className="rp-definition"><div><dt>{t("Estimated range")}</dt><dd>{quantity(result.low)} – {quantity(result.high)}</dd></div><div><dt>{t("Expected stockout")}</dt><dd>{date(result.stockoutOn)}</dd></div><div><dt>{t("Generated on")}</dt><dd>{date(result.generatedOn)}</dd></div></dl>
      <dl className="rp-op-stats">{[["Available", item.available], ["Incoming", item.incoming], ["Safety stock", item.safetyStock], ["Stock target", item.stockTarget]].filter(([, value]) => value !== undefined).map(([label, value]) => <div key={label}><dt>{t(String(label))}</dt><dd>{quantity(Number(value))}</dd></div>)}</dl>
      <p>{result.rationale}</p>
      <InsightLinks items={[...(session.sections.includes("inventory") ? [{ href: `#inventory/sku:${encodeURIComponent(item.sku)}`, label: "View stock", icon: "inventory" }] : []), ...(item.productId && session.sections.includes("purchasing") ? [{ href: purchasingHref("planning", item.productId), label: "Review replenishment", icon: "cart" }] : []), ...(item.productId && session.sections.includes("promotions") ? [{ href: optimizationHref(item.productId), label: "Stock optimization", icon: "tag" }] : [])]} />
    </div>}
  </Modal>;
}

type PurchasingDialog =
  | { kind: "quote"; quote?: Quote }
  | { kind: "draft"; quote: Comparison; requestedQuantity: number; recommendationId?: string }
  | { kind: "message"; mode: "rfq" }
  | { kind: "message"; mode: "negotiation"; quote: Comparison }
  | { kind: "dismiss"; recommendation: Suggestion };

export function PurchasingLive({ tab }: { tab?: string }) {
  return <PurchasingContent tab={tab} />;
}

function PurchasingContent({ tab }: { tab?: string }) {
  const { stage, record } = purchasingLocation(tab);
  const productId = stage === "planning" || stage === "compare" ? record : undefined;
  const { t } = useLanguage();
  const { go, session, submit } = useRetail();
  const { date, quantity, money } = useDisplay();
  const saveQuote = useAllowed("saveQuote");
  const draftOrder = useAllowed("draftOrderFromQuote");
  const draftMessage = useAllowed("draftMessage");
  const dismiss = useAllowed("dismissRecommendation");
  const [comparison, setComparison] = useState<{ productId: string; quantity: number; recommendationId?: string }>();
  const [selector, setSelector] = useState<{ id: string; label: string; value?: number } | undefined>(productId ? { id: productId, label: productId } : undefined);
  const selectedProduct = productId && selector?.id !== productId ? { id: productId, label: productId } : selector;
  const compared = !productId || comparison?.productId === productId ? comparison : undefined;
  const [dialog, setDialog] = useState<PurchasingDialog>();
  const queries = useRead("comparison", compared ? { productId: compared.productId, quantity: compared.quantity } : {}, stage === "compare" && !!compared);
  const current = queries.result.status === "ready" ? queries.result.data : undefined;
  const close = () => setDialog(undefined);

  function compareSuggestion(suggestion: Suggestion) {
    setSelector({ id: suggestion.productId, label: suggestion.productName, value: suggestion.suggestedQuantity });
    setComparison({ productId: suggestion.productId, quantity: suggestion.suggestedQuantity, recommendationId: suggestion.id });
    go(purchasingHref("compare", suggestion.productId));
  }

  return <>
    <PageHead title={t("Purchasing")} description={t("Review replenishment recommendations and compare recorded supplier quotations.")}
      action={session.sections.includes("orders") && <a className="rp-btn rp-outline rp-desktop-only" href="#orders">{t("Purchase orders") + " "}<Glyph name="arrow" /></a>} />
    {session.sections.includes("orders") && <LivePurchaseOrdersEntry />}
    {stage === "approval" && <PurchasePlansLive key={record ?? ""} id={record} />}
    <ProcurementStages stage={stage} product={selectedProduct?.id} />
    {session.sections.includes("insights") && <InsightLinks items={[{ href: "#insights/forecast", label: "Demand forecast" }, { href: "#insights/risk", label: "Stock risks", icon: "alert" }]} />}
    {stage === "approval" && session.sections.includes("orders") && <details className="rp-panel rp-progressive"><summary>{t("Orders awaiting approval")}</summary><OrderRegister key="approval" kind="approval" /></details>}
    {stage === "execution" && (session.sections.includes("orders") ? <OrderRegister key="execution" kind="execution" /> : <Empty title={t("Order tracking unavailable")} description={t("Access to purchase orders is required to track execution.")} />)}
    {stage === "planning" && <ResourceTable key={productId ?? "all"} resource="replenishment" query={{ productId }} title={t("Replenishment queue")} rowKey={(item) => item.id}
      filters={[{ name: "status", label: "Priority", options: ["urgent", "soon", "monitor"] }]}
      columns={[
        { label: "Product", render: (item) => <ProductIdentity name={item.productName} src={item.imageUrl} detail={item.reason} /> },
        { label: "Stock / inbound", render: (item) => <>{quantity(item.available)} / {quantity(item.incoming)}
          {item.usable !== undefined && <p className="rp-muted">{t("Usable for plan: {0}", [quantity(item.usable)])}</p>}
          {!!item.expiryExcluded && <p className="rp-muted">{t("Excluded before use: {0}", [quantity(item.expiryExcluded)])}</p>}</> },
        { label: "Demand / safety stock", render: (item) => `${quantity(item.demand)} / ${quantity(item.safetyStock)}` },
        { label: "Estimated stockout", render: (item) => date(item.stockoutOn ?? null) },
        { label: "Suggested", render: (item) => `${quantity(item.suggestedQuantity)} ${item.unit}` }, { label: "Due", render: (item) => date(item.dueOn) },
        { label: "Priority", render: (item) => <LabelStatus value={item.priority} /> },
        { label: "Action", render: (item) => <div className="rp-actions"><button type="button" className="rp-btn rp-outline" onClick={() => compareSuggestion(item)}>{t("Review quotes")}</button>{dismiss && <button type="button" className="rp-btn rp-outline" onClick={() => setDialog({ kind: "dismiss", recommendation: item })}>{t("Dismiss")}</button>}</div> },
      ]} />}
    {stage === "compare" && <><div id="supplier-comparison" tabIndex={-1}>
      <Panel title={t("Supplier comparison")} description={t("Compare landed cost and arrival against the stock deadline. Review quantities and recorded supplier terms before drafting.")}
        action={saveQuote && <button type="button" className="rp-btn rp-outline" onClick={() => setDialog({ kind: "quote" })}>{t("Record quote")}</button>}>
        <form key={selectedProduct?.id ?? ""} className="rp-live-comparison-form" onSubmit={(event) => {
          event.preventDefault();
          const fields = new FormData(event.currentTarget);
          const selectedId = stringField(fields, "product");
          const amount = numericField(fields, "quantity");
          setSelector({ id: selectedId, label: selectedId, value: amount });
          setComparison({ productId: selectedId, quantity: amount, recommendationId: comparison?.productId === selectedId ? comparison.recommendationId : undefined });
          if (productId !== selectedId) go(purchasingHref("compare", selectedId));
        }}>
          <RecordPicker resource="productOptions" label={t("Product")} name="product" existing={selectedProduct} />
          <AmountField label={t("Requested quantity")} name="quantity" value={selectedProduct?.value} min={.001} step=".001" />
          <button type="submit" className="rp-btn rp-primary">{t("Compare quotes")}</button>
        </form>
        {!compared ? <Empty title={t("Choose a product and quantity")} description={t("The comparison uses recorded supplier offers.")} />
          : !current ? <RemoteState loading={queries.result.status === "loading"} error={queries.result.status === "error" ? queries.result.error : undefined} retry={queries.retry} />
            : <div className="rp-stack">
              {current.rationale && <aside className="rp-item"><strong>{t("Supplier recommendation")}</strong><p>{current.rationale}</p></aside>}
              {draftMessage && <div><button type="button" className="rp-btn rp-outline" onClick={() => setDialog({ kind: "message", mode: "rfq" })}>{t("Draft request for quotation")}</button></div>}
              <DataTable label={t("Supplier quote comparison")} items={current.items} rowKey={(item) => item.quoteId}
                columns={[
                  { label: "Supplier", render: (item) => <>{item.supplierName}{item.quoteId === current.recommendedQuoteId && <><br /><Tag tone="green">{t("Recommended")}</Tag></>}</> },
                  { label: "Order quantity", render: (item) => quantity(item.quantity) }, { label: "Unit cost", render: (item) => money(item.unitCost) },
                  { label: "Minimum / pack size", render: (item) => `${quantity(item.minimum)} / ${quantity(item.packSize)}` },
                  { label: "Delivery", render: (item) => money(item.deliveryFee) }, { label: "Discount", render: (item) => money(item.discount) },
                  { label: "Landed total", render: (item) => money(item.total) }, { label: "Expected", render: (item) => <>{date(item.arrivesOn)}<br /><LabelStatus value={item.onTime ? "On time" : "Late"} />{item.transport && <p>{item.transport}</p>}{item.risk && <p>{item.risk}</p>}</> },
                  { label: "Quote", render: (item) => <><LabelStatus value={item.quoteState ?? "Status unavailable"} />{item.quoteExpiresOn && <p>{date(item.quoteExpiresOn)}</p>}</> },
                  { label: "Action", render: (item: Comparison) => <div className="rp-actions">
                    {draftOrder && (!item.quoteState || item.quoteState === "confirmed") && (!item.quoteExpiresOn || item.quoteExpiresOn >= session.workspace.businessDate) &&
                      <button type="button" className="rp-btn rp-outline" onClick={() => setDialog({ kind: "draft", quote: item, requestedQuantity: current.requestedQuantity, recommendationId: compared.recommendationId })}>{t("Review draft")}</button>}
                    {draftMessage && (item.isContract === false
                      ? <button type="button" className="rp-btn rp-outline" onClick={() => setDialog({ kind: "message", mode: "negotiation", quote: item })}>{t("Draft negotiation")}</button>
                      : <small>{t(item.isContract === true ? "Contract supplier · Fixed terms" : "Negotiation eligibility not reported")}</small>)}
                    {item.supplierId && session.sections.includes("suppliers") && <a className="rp-inline-link" href={hashRecord("suppliers", item.supplierId)}>{t("View supplier")}</a>}
                  </div> },
                ]} />
            </div>}
      </Panel>
    </div>
    <ResourceTable resource="quotes" query={{ productId: selectedProduct?.id }} title={t("Recorded quotations")} rowKey={(item) => item.id} columns={[
      { label: "Product", render: (item) => <ProductIdentity name={item.productName} src={item.imageUrl} /> }, { label: "Supplier", render: (item) => item.supplierName },
      { label: "Unit cost", render: (item) => money(item.unitCost) }, { label: "Minimum / pack size", render: (item) => `${quantity(item.minimum)} / ${quantity(item.packSize)}` },
      { label: "Delivery", render: (item) => money(item.deliveryFee) }, { label: "Lead days", render: (item) => item.leadDays },
      { label: "Recorded", render: (item) => date(item.recordedOn) },
      ...(saveQuote ? [{ label: "Action", render: (item: Quote) => <button type="button" className="rp-btn rp-outline" onClick={() => setDialog({ kind: "quote", quote: item })}>{t("Revise quotation")}</button> }] : []),
    ]} /></>}
    {dialog?.kind === "quote" && <QuoteEditor quote={dialog.quote} close={close} />}
    {dialog?.kind === "message" && compared && draftMessage &&
      (dialog.mode === "rfq" || current?.items.some((item) => item.quoteId === dialog.quote.quoteId && item.quoteVersion === dialog.quote.quoteVersion && item.isContract === false)) &&
      <MessageDraft mode={dialog.mode} productId={compared.productId} quantity={compared.quantity} quote={dialog.mode === "negotiation" ? dialog.quote : undefined} close={close} />}
    {dialog?.kind === "draft" && <FormModal title={t("Review purchase draft")} description={t("The server will revalidate the selected offer and create a draft for an authorized buyer to approve.")} submitLabel={t("Create draft")} close={close}
      save={async () => {
        const saved = await submit("draftOrderFromQuote", { quoteId: dialog.quote.quoteId, quoteVersion: dialog.quote.quoteVersion, requestedQuantity: dialog.requestedQuantity, recommendationId: dialog.recommendationId }, "Purchase order draft created.");
        if (saved?.id && session.sections.includes("orders")) go(`orders/${encodeURIComponent(saved.id)}`);
        return !!saved;
      }}><dl className="rp-definition"><div><dt>{t("Supplier")}</dt><dd>{dialog.quote.supplierName}</dd></div><div><dt>{t("Order quantity")}</dt><dd>{quantity(dialog.quote.quantity)}</dd></div><div><dt>{t("Landed cost")}</dt><dd>{money(dialog.quote.total)}</dd></div><div><dt>{t("Expected arrival")}</dt><dd>{date(dialog.quote.arrivesOn)}</dd></div></dl></FormModal>}
    {dialog?.kind === "dismiss" && <FormModal title={t("Dismiss replenishment suggestion?")} description={dialog.recommendation.productName} submitLabel={t("Dismiss suggestion")} close={close}
      save={async () => !!await submit("dismissRecommendation", { id: dialog.recommendation.id, version: dialog.recommendation.version }, "Suggestion dismissed.")}>
      <p>{t("This records your decision on this recommendation.")}</p></FormModal>}
  </>;
}

function QuoteEditor({ quote, close }: { quote?: Quote; close: () => void }) {
  const { t } = useLanguage();
  const { submit } = useRetail();
  return <FormModal title={quote ? t("Revise quotation") : t("Record supplier quotation")} description={t("Enter terms the supplier has provided.")} submitLabel={t("Save quotation")} close={close}
    save={async (fields) => !!await submit("saveQuote", {
      id: quote?.id, version: quote?.version, supplierId: stringField(fields, "supplier"), productId: stringField(fields, "product"),
      unitCost: numericField(fields, "cost"), minimum: numericField(fields, "min"), packSize: numericField(fields, "pack"),
      deliveryFee: numericField(fields, "delivery"), discount: numericField(fields, "discount"), leadDays: numericField(fields, "lead"),
    }, "Supplier quotation saved.")}>
    <div className="rp-stack">
      <RecordPicker resource="supplierOptions" name="supplier" label={t("Supplier")} existing={quote ? { id: quote.supplierId, label: quote.supplierName } : undefined} />
      <RecordPicker resource="productOptions" name="product" label={t("Product")} existing={quote ? { id: quote.productId, label: quote.productName } : undefined} />
      <div className="rp-fields"><AmountField label={t("Unit cost")} name="cost" value={quote?.unitCost} /><AmountField label={t("Minimum quantity")} name="min" step=".001" value={quote?.minimum} /><AmountField label={t("Pack size")} name="pack" min={.001} step=".001" value={quote?.packSize} /><AmountField label={t("Delivery fee")} name="delivery" value={quote?.deliveryFee ?? 0} /><AmountField label={t("Discount")} name="discount" value={quote?.discount ?? 0} /><AmountField label={t("Lead time (days)")} name="lead" step="1" value={quote?.leadDays} /></div>
    </div>
  </FormModal>;
}

function MessageDraft({ mode, productId, quantity, quote, close }: { mode: "rfq" | "negotiation"; productId: string; quantity: number; quote?: Comparison; close: () => void }) {
  const { t } = useLanguage();
  const { saving, submit, session } = useRetail();
  const [draft, setDraft] = useState<CommandResult<"draftMessage">>();
  const [text, setText] = useState("");
  const [feedback, setFeedback] = useState("");
  const supplier = useRead("supplier", { id: quote?.supplierId }, !!quote?.supplierId && session.sections.includes("suppliers"));
  const contact = supplier.result.status === "ready" && supplier.result.data.id === quote?.supplierId && supplier.result.data.active ? supplier.result.data : undefined;
  return <Modal title={mode === "rfq" ? t("Request for quotation") : t("Negotiation draft")} description={t("Review the draft and the terms it references before using it.")} onClose={close}>
    <div className="rp-stack">
      {!draft ? <button type="button" className="rp-btn rp-primary" disabled={saving} onClick={async () => {
        const generated = await submit("draftMessage", { kind: mode, productId, quantity, quoteId: quote?.quoteId });
        if (generated) { setDraft(generated); setText(generated.text); }
      }}>{saving ? t("Preparing draft…") : t("Prepare draft")}</button> : <>
        <label className="rp-field">{t("Message draft")}<textarea name="message-draft" rows={7} value={text} onChange={(event) => setText(event.target.value)} /></label>
        {draft.sourceQuoteIds.length > 0 && <p className="rp-muted">{t("Source quote references") + " "}{draft.sourceQuoteIds.join(", ")}</p>}
        <div className="rp-actions"><button type="button" className="rp-btn rp-outline" onClick={async () => {
          try { await navigator.clipboard.writeText(text); setFeedback("Draft copied."); }
          catch { setFeedback("Could not access the clipboard. Select and copy the draft text."); }
        }}>{t("Copy draft")}</button></div>
        <WhatsAppDraftLink phone={contact?.whatsapp ?? contact?.phone} message={text} />
      </>}
      <p role="status">{t(feedback)}</p>
    </div>
  </Modal>;
}
