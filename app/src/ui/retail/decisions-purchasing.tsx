"use client";

import { useLanguage, useSampleFormat } from "./i18n";
import { PurchaseOrdersEntry } from "./order-entry";
import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import { compareQuotes, orderTotals, replenishment } from "../../retail/development/analytics";
import { createOrder, recordRecommendation, saveQuote, type Product, type Quote } from "../../retail/development/model";
import { Empty, Glyph, Modal, PageHead, Panel, Tag, type ScreenProps } from "./view";
import { ProductName, Table } from "./operations-shared";
import { ProcurementStages, purchasingLocation, purchasingHref } from "./procurement";
import { InsightLinks } from "./workflow";
import { hashRecord } from "./navigation";
import { PreparedPurchase } from "./prepared-purchase";
import styles from "./decisions.module.css";

type Comparison = ReturnType<typeof compareQuotes>[number];

function QuoteForm({ quote, suppliers, product, commit, close }: {
  quote?: Quote;
  suppliers: ScreenProps["state"]["suppliers"];
  product: Product;
  commit: ScreenProps["commit"];
  close: () => void;
}) {
  const { t } = useLanguage();
  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    if (commit((current) => saveQuote(current, {
      id: quote?.id,
      supplierId: String(values.get("supplierId")),
      productId: product.id,
      unitCost: Number(values.get("unitCost")),
      minimum: Number(values.get("minimum")),
      packSize: Number(values.get("packSize")),
      deliveryFee: Number(values.get("deliveryFee")),
      leadTime: Number(values.get("leadTime")),
      discount: Number(values.get("discount")),
    }), "Quote recorded. The comparison has been recalculated.")) close();
  }

  return <Modal title={quote ? t("Record revised quote") : t("Add supplier quote")} description={t("Enter terms received for {0}. These terms apply only to the current sample session.", [product.name])} onClose={close}>
    <form className="rp-stack" onSubmit={save} autoComplete="off">
      <label className="rp-field">{t("Supplier")}<select name="supplierId" defaultValue={quote?.supplierId ?? ""} required>
        <option value="">{t("Select supplier")}</option>{suppliers.filter((supplier) => (supplier.active && !quote) || supplier.id === quote?.supplierId).map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
      </select></label>
      <div className="rp-fields">
        <label className="rp-field">{t("Unit cost (RM)")}<input name="unitCost" type="number" min="0" step="0.01" defaultValue={quote?.unitCost} required /></label>
        <label className="rp-field">{t("Minimum order")}<input name="minimum" type="number" min="0" step="0.001" defaultValue={quote?.minimum ?? 1} required /></label>
        <label className="rp-field">{t("Units per pack")}<input name="packSize" type="number" min="0.001" step="0.001" defaultValue={quote?.packSize ?? 1} required /></label>
        <label className="rp-field">{t("Lead time (days)")}<input name="leadTime" type="number" min="0" max="365" step="1" defaultValue={quote?.leadTime ?? 1} required /></label>
        <label className="rp-field">{t("Delivery fee (RM)")}<input name="deliveryFee" type="number" min="0" step="0.01" defaultValue={quote?.deliveryFee ?? 0} required /></label>
        <label className="rp-field">{t("Order discount (RM)")}<input name="discount" type="number" min="0" step="0.01" defaultValue={quote?.discount ?? 0} required /></label>
      </div>
      <div className="rp-actions"><button className="rp-btn rp-outline" type="button" onClick={close}>{t("Cancel")}</button><button className="rp-btn rp-primary" type="submit">{t("Save quote")}</button></div>
    </form>
  </Modal>;
}

type MessageModal = { kind: "rfq" | "negotiate"; comparison?: Comparison };

function RequestDraft({ modal, product, quantity, previousQuote, close }: { modal: MessageModal; product: Product; quantity: number; previousQuote?: Quote; close: () => void }) {
  const { money, units, orderDate } = useSampleFormat();
  const { t } = useLanguage();
  const messageId = useId();
  const title = modal.kind === "rfq" ? "Request for quotation" : "Negotiation draft";
  const supplier = modal.comparison?.supplier.name;
  const intro = supplier ? `Hi ${supplier} team,` : "Hello,";
  const waiveDelivery = Boolean(modal.comparison?.deliveryFee);
  const earlierPrice = previousQuote && modal.comparison && previousQuote.unitCost < modal.comparison.quote.unitCost ? previousQuote.unitCost : undefined;
  const priceRequest = earlierPrice === undefined ? "Could you offer a volume discount for this quantity?" : `Our prior quote was ${money(earlierPrice)} per ${product.unit}. Could you match that rate for this quantity?`;
  const deliveryRequest = waiveDelivery ? " Could you also waive the delivery fee?" : "";
  const detail = modal.kind === "rfq"
    ? `We would like a quote for ${units(quantity)} ${product.unit} of ${product.name} (${product.sku}). Please include your unit price, pack size, minimum order quantity, delivery fee, available discounts and earliest delivery date.`
    : `We are considering an order for ${units(quantity)} ${product.unit} of ${product.name}. ${priceRequest}${deliveryRequest} Please confirm the revised total and earliest delivery date.`;
  const [message, setMessage] = useState(`${intro}\n\n${detail}\n\nThank you.`);
  const [copyStatus, setCopyStatus] = useState("");

  async function copy() {
    try {
      await navigator.clipboard.writeText(message);
      setCopyStatus("Draft copied.");
    } catch {
      setCopyStatus("Clipboard unavailable. Select the text to copy it manually.");
    }
  }

  return <Modal title={title} description={t("Draft prepared from demo data. Review and approve the wording before sharing it with a supplier.")} onClose={close}>
    <div className="rp-stack">
      <div><Tag tone="violet">{t("Sample draft ? unsent")}</Tag></div>
      {modal.kind === "negotiate" && modal.comparison && <div className="rp-stack">
        <p className="rp-muted">{t("Current quote") + " "}{money(modal.comparison.total)} {" " + t("including delivery. Any savings require a supplier’s revised quote.")}</p>
        {previousQuote && <p className="rp-muted">{t("Previous recorded quote on") + " "}{orderDate(previousQuote.updatedOn)} {" " + t("was") + " "}{money(previousQuote.unitCost)} {" " + t("per") + " "}{product.unit}.</p>}
      </div>}
      <div className="rp-field">
        <label htmlFor={messageId}>{t("Message")}</label>
        <textarea id={messageId} name="supplierMessage" autoComplete="off" rows={7} value={message} onChange={(event) => { setMessage(event.target.value); setCopyStatus(""); }} />
      </div>
      <div className="rp-actions"><button type="button" className="rp-btn rp-outline" onClick={close}>{t("Close")}</button><button type="button" disabled={!message.trim()} className="rp-btn rp-primary" onClick={() => void copy()}><Glyph name="copy" /> {" " + t("Copy reviewed draft")}</button></div>
      <p aria-live="polite" className="rp-muted">{t(copyStatus)}</p>
    </div>
  </Modal>;
}

type PurchasingModal = MessageModal | { kind: "quote"; quote?: Quote } | { kind: "order"; comparison: Comparison };

export function Purchasing(props: ScreenProps) {
  const { t } = useLanguage();
  if (props.role !== "owner") return <Empty title={t("Owner access required")} description={t("Supplier quotes and purchasing decisions are available in the owner workspace.")} />;
  return <PurchasingWorkspace key={props.tab ?? ""} state={props.state} commit={props.commit} tab={props.tab} go={props.go} />;
}

function PurchasingWorkspace({ state, commit, tab, go }: Pick<ScreenProps, "state" | "commit" | "tab" | "go">) {
  const { money, units, orderDate } = useSampleFormat();
  const { t } = useLanguage();
  const suggestions = useMemo(() => replenishment(state, t), [state, t]);
  const { stage, record } = purchasingLocation(tab);
  const [selection, setSelection] = useState(stage === "compare" || stage === "planning" ? record ?? "" : "");
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [modal, setModal] = useState<PurchasingModal | null>(null);
  const [includeDismissed, setIncludeDismissed] = useState(false);
  const comparisonFocus = useRef<HTMLDivElement>(null);
  const products = state.products.filter((item) => item.active);
  const active = products.find((item) => item.id === selection) ?? suggestions[0]?.product ?? products[0];
  const suggestion = suggestions.find((item) => item.product.id === active?.id);
  const quantity = active ? quantities[active.id] ?? suggestion?.quantity ?? 100 : 0;
  const validQuantity = Number.isFinite(quantity) && quantity > 0;
  const stageOrders = state.orders.filter((order) => (!record || order.id === record) &&
    (stage === "approval" ? ["Draft", "Pending Confirmation"].includes(order.status) : !["Draft", "Pending Confirmation"].includes(order.status)));
  const queue = record ? suggestions.filter(({ product }) => product.id === record) : suggestions;
  const comparisons = active && validQuantity ? compareQuotes(state, active.id, quantity) : [];
  const preferred = comparisons.find((item) => item.best);
  const alternative = preferred && comparisons.find((item) => item !== preferred && item.onTime && item.quantity === preferred.quantity && item.total > preferred.total);
  const dismissed = state.products.filter((item) => item.active && state.dismissedSuggestions.includes(item.id));
  const draftProducts = new Map(state.orders.filter((order) => order.status === "Draft" || order.status === "Pending Confirmation")
    .flatMap((order) => order.lines.map((line) => [line.productId, order.id] as const)));
  const close = () => setModal(null);

  function saveDraft(comparison: Comparison, product: Product) {
    const note = `Reviewed quote for ${product.name} from ${comparison.supplier.name}.`;
    let orderId: string | undefined;
    const saved = commit((current) => {
      if (current.orders.some((order) => (order.status === "Draft" || order.status === "Pending Confirmation") && order.lines.some((line) => line.productId === product.id))) {
        throw new Error("A draft already contains this SKU. Review the existing purchase order first.");
      }
      const draft = createOrder(current, {
        supplierId: comparison.supplier.id,
        lines: [{ productId: product.id, quantity: comparison.quantity, unitCost: comparison.quote.unitCost }],
        expectedOn: comparison.arrivesOn,
        deliveryFee: comparison.deliveryFee,
        discount: comparison.discount,
        note,
      });
      orderId = draft.orders[0]?.id;
      return recordRecommendation(draft, product.id, "Draft created", note);
    }, "Purchase order draft created. Open Purchase orders to review and confirm it.");
    if (saved) { close(); go(purchasingHref("approval", orderId)); }
  }

  function changeRecommendation(product: Product, action: "Dismissed" | "Reopened") {
    commit((current) => recordRecommendation(current, product.id, action), action === "Dismissed" ? "Recommendation dismissed." : "Recommendation restored.");
  }

  return <>
    <PageHead title={t("Purchasing")} description={t("Review what to replenish, compare supplier terms and draft orders for owner approval.")}
      action={<><a className="rp-btn rp-outline rp-desktop-only" href="#orders">{t("Purchase orders") + " "}<Glyph name="arrow" /></a>{stage === "planning" && <a className="rp-btn rp-outline" href={purchasingHref("compare", active?.id)}>{t("Compare quotes")}</a>}</>} />
    <PurchaseOrdersEntry orders={state.orders} />
    {stage === "approval" && (!record || record.startsWith("sample-recommendation:")) &&
      <PreparedPurchase state={state} commit={commit} go={go} focusId={record?.slice("sample-recommendation:".length)} />}
    <ProcurementStages stage={stage} product={active?.id} />
    <InsightLinks items={[{ href: "#insights/forecast", label: "Demand forecast" }, { href: "#insights/risk", label: "Stock risks", icon: "alert" }]} />
    {(stage === "approval" || stage === "execution") && <Panel title={t(stage === "approval" ? "Orders awaiting approval" : "Order execution")} description={t("Sample order records")}>
      {stageOrders.length ? stageOrders.map((order) => <div className="rp-item" key={order.id}><div><strong>{order.id}</strong> · {state.suppliers.find((supplier) => supplier.id === order.supplierId)?.name}<p>{orderDate(order.expectedOn)} · <Tag>{order.status}</Tag> · {money(orderTotals(order).total)}</p></div><a className="rp-btn rp-outline" href={hashRecord("orders", order.id)}>{t("View order")}</a></div>) : <Empty title={t(stage === "approval" ? "No orders awaiting approval" : "No orders to track")} />}
      <a className="rp-inline-link" href="#orders">{t("All orders")}</a>
    </Panel>}
    {stage === "compare" && <section className="rp-purchase-brief" aria-labelledby="purchase-focus">
      <div><Tag>{t("Sample plan")}</Tag><h2 id="purchase-focus">{t("Procurement review")}</h2>
      <p>{suggestions.length ? t("{0} SKUs in the replenishment queue", [suggestions.length]) : t("No items require replenishment.")}</p></div>
      {active && <ProductName product={active} />}
      {preferred && <div><strong>{money(preferred.total)}</strong><p>{units(preferred.quantity)} {active?.unit} · {preferred.supplier.name} · {orderDate(preferred.arrivesOn)}</p></div>}
      {preferred && !preferred.onTime && <Tag tone="amber">{t("May arrive after stockout")}</Tag>}
      {preferred && (active && draftProducts.has(active.id) ? <a className="rp-btn rp-primary" href={hashRecord("orders", draftProducts.get(active.id))}>{t("Review existing order")}</a>
        : <button className="rp-btn rp-primary" type="button" onClick={() => setModal({ kind: "order", comparison: preferred })}>{t("Review draft")}</button>)}
    </section>}
    <div className="rp-stack">
      {stage === "planning" && <Panel title={t("Replenishment queue")} description={t("Forecast demand and safety stock minus available and incoming stock. Supplier packaging is applied when comparing quotes.")}
        action={<Tag tone="violet">{t("Sample analytics")}</Tag>}>
        {dismissed.length > 0 && <label className={styles.checkOption}><input type="checkbox" name="showDismissed" checked={includeDismissed} onChange={(event) => setIncludeDismissed(event.target.checked)} /> {" " + t("Show dismissed suggestions")}</label>}
        {queue.length ? <Table label="Recommended quantities to replenish" columns={["Product", "Available", "Incoming", "Demand / safety stock", "Suggested", "Priority", "Action"]}>
          {queue.map((item) => <tr key={item.product.id}>
            <td><ProductName product={item.product} detail={item.product.sku} /><small className="rp-muted">{item.reason}</small></td>
            <td>{units(item.stock)}{!!item.expiryExcluded && <small>{t("Excluded before use: {0}", [units(item.expiryExcluded)])}</small>}</td><td>{units(item.incoming)}</td><td>{units(item.forecast)} / {units(item.safetyStock)}</td><td><strong>{units(item.quantity)} {item.product.unit}</strong></td>
            <td><Tag tone={item.urgency === "Urgent" ? "red" : item.urgency === "Soon" ? "amber" : "blue"}>{item.urgency}</Tag></td>
            <td><div className={styles.rowActions}>
              {draftProducts.has(item.product.id) ? <a className="rp-btn rp-outline" href={hashRecord("orders", draftProducts.get(item.product.id))}>{t("Review existing order")}</a> : <a className="rp-btn rp-outline" href={purchasingHref("compare", item.product.id)}>{t("Review quotes")}</a>}
              <button type="button" className={styles.textAction} onClick={() => changeRecommendation(item.product, "Dismissed")}>{t("Dismiss")}</button>
            </div></td>
          </tr>)}
        </Table> : <Empty title={t("No replenishment suggestions")} description={t("Compare supplier quotes for any active product in Compare & review.")} />}
        {includeDismissed && dismissed.map((product) => <div className="rp-item" key={product.id}><strong>{product.name}</strong><button type="button" className="rp-btn rp-outline" onClick={() => changeRecommendation(product, "Reopened")}>{t("Restore suggestion")}</button></div>)}
      </Panel>}
      {stage === "compare" && <div tabIndex={-1} ref={comparisonFocus} className={styles.focusArea}><Panel title={t("Supplier comparison")} description={t("Compare landed cost, order quantities and delivery timing for one SKU.")} action={active && <button type="button" className="rp-btn rp-outline" onClick={() => setModal({ kind: "quote" })}><Glyph name="plus" /> {" " + t("Add quote")}</button>}>
        {active ? <>
          <div className="rp-comparison-product"><ProductName product={active} detail={active.sku} /></div>
          <div className="rp-toolbar">
            <label className="rp-field">{t("Product")}<select aria-label={t("Product")} name="comparisonProduct" value={active.id} onChange={(event) => setSelection(event.target.value)}>{products.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select></label>
            <label className="rp-field">{t("Requested quantity ({0})", [active.unit])}<input name="requestedQty" type="number" min="0.001" step="0.001" value={Number.isNaN(quantity) ? "" : quantity} onChange={(event) => {
              const next = event.target.valueAsNumber;
              setQuantities((current) => ({ ...current, [active.id]: next }));
            }} /></label>
            <button type="button" className="rp-btn rp-outline" disabled={!validQuantity} onClick={() => setModal({ kind: "rfq" })}>{t("Draft RFQ")}</button>
          </div>
          {!validQuantity ? <Empty title={t("Enter a valid quantity")} description={t("Use a quantity greater than zero to compare supplier quotes.")} /> : !comparisons.length ? <Empty title={t("No quotes for this product")} description={t("Record a supplier quote or prepare a request for quotation.")} /> : <>
            {preferred && <aside className={styles.recommendation}>
              <div className={styles.recommendationIcon}><Glyph name="sparkle" size={19} /></div>
              <div><Tag tone={preferred.onTime ? "green" : "amber"}>{preferred.onTime ? t("Recommended quote") : t("Review delivery risk")}</Tag><h3>{preferred.supplier.name} · {money(preferred.total)}</h3>
                <p>{preferred.onTime ? t("Lowest landed total among offers meeting the stockout timing check.") : t("Available quotes arrive after estimated stockout. Review timing before committing.")} {" " + t("Total includes delivery and recorded discounts.")}</p>
                {alternative && <p>{t("Estimated saving of") + " "}<strong>{money(alternative.total - preferred.total)}</strong> {" " + t("versus") + " "}{alternative.supplier.name} {" " + t("for the same quantity with on-time delivery.")}</p>}
              </div>
              <div className={styles.recommendationActions}>
                <button type="button" className="rp-btn rp-primary" onClick={() => setModal({ kind: "order", comparison: preferred })}>{t("Review purchase draft")}</button>
                {preferred.supplier.isContract === false && <button type="button" className={styles.textAction} onClick={() => setModal({ kind: "negotiate", comparison: preferred })}>{t("Draft negotiation")}</button>}
              </div>
            </aside>}
            <Table label="Supplier quote comparison" columns={["Supplier", "Unit cost", "Order quantity", "Delivery fee", "Discount", "Landed total", "Arrival", "Action"]}>
              {comparisons.map((item) => <tr key={item.quote.id} className={item.best ? styles.preferredRow : undefined}>
                <td><strong>{item.supplier.name}</strong></td><td>{money(item.quote.unitCost)}</td>
                <td>{units(item.quantity)} {active.unit}<br /><small className="rp-muted">{t("Min") + " "}{units(item.quote.minimum)} {" " + t("· Pack of") + " "}{units(item.quote.packSize)}</small></td>
                <td>{money(item.deliveryFee)}</td><td>{money(item.discount)}</td><td><strong>{money(item.total)}</strong></td>
                <td>{orderDate(item.arrivesOn)}<br />{item.onTime ? <small className="rp-muted">{item.quote.leadTime} {" " + t("day lead time")}</small> : <Tag tone="amber">{t("After stockout")}</Tag>}</td>
                <td><details className={styles.quoteMenu}><summary>{t("Actions")}</summary><div className={styles.quoteActions}><button type="button" className={styles.textAction} onClick={() => setModal({ kind: "quote", quote: item.quote })}>{t("Revise quote")}</button>
                  {item.supplier.isContract === false ? <button type="button" className={styles.textAction} onClick={() => setModal({ kind: "negotiate", comparison: item })}>{t("Negotiate")}</button>
                    : <small>{t(item.supplier.isContract ? "Contract supplier · Fixed terms" : "Negotiation eligibility not reported")}</small>}
                  <button type="button" className={styles.textAction} onClick={() => setModal({ kind: "order", comparison: item })}>{t("Review draft")}</button></div></details></td>
              </tr>)}
            </Table>
          </>}
        </> : <Empty title={t("No active products")} description={t("Add an active product before comparing supplier quotes.")} />}
      </Panel></div>}
    </div>
    {active && (modal?.kind === "rfq" || (modal?.kind === "negotiate" && modal.comparison?.supplier.isContract === false)) && <RequestDraft modal={modal} product={active} quantity={modal.comparison?.quantity ?? quantity} previousQuote={state.quoteHistory.find((quote) => quote.id === modal.comparison?.quote.id)} close={close} />}
    {active && modal?.kind === "quote" && <QuoteForm quote={modal.quote} suppliers={state.suppliers} product={active} commit={commit} close={close} />}
    {active && modal?.kind === "order" && <Modal title={t("Review purchase draft")} description={t("This creates a local draft for the owner to review and confirm in Purchase orders.")} onClose={close}>
      <div className="rp-stack">
        <p><strong>{modal.comparison.supplier.name}</strong> · {units(modal.comparison.quantity)} {active.unit} {" " + t("of") + " "}{active.name}</p>
        <dl className={styles.costBreakdown}><div><dt>{t("Goods subtotal")}</dt><dd>{money(modal.comparison.subtotal)}</dd></div><div><dt>{t("Delivery charge")}</dt><dd>{money(modal.comparison.deliveryFee)}</dd></div><div><dt>{t("Discount")}</dt><dd>{money(modal.comparison.discount)}</dd></div><div><dt>{t("Landed total")}</dt><dd><strong>{money(modal.comparison.total)}</strong></dd></div><div><dt>{t("Estimated arrival")}</dt><dd>{orderDate(modal.comparison.arrivesOn)}</dd></div></dl>
        <div className="rp-actions"><button type="button" className="rp-btn rp-outline" onClick={close}>{t("Back to comparison")}</button><button type="button" className="rp-btn rp-primary" onClick={() => saveDraft(modal.comparison, active)}>{t("Save purchase draft")}</button></div>
      </div>
    </Modal>}
  </>;
}
