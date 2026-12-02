"use client";

import { useLanguage, useSampleFormat } from "./i18n";
import { orderStatusFrom } from "./order-entry";
import { Table } from "./operations-shared";
import { useRef, useState, type FormEvent } from "react";
import { orderTotals } from "../../retail/development/analytics";
import { createOrder, DEMO_TODAY, incomingStatuses, receiveOrder, setOrderStatus, shiftDate, type DemoState, type PurchaseOrder } from "../../retail/development/model";
import { Empty, Glyph, Modal, PageHead, Panel, Tag, type ScreenProps } from "./view";
import styles from "./decisions.module.css";

const orderStatuses = ["Draft", "Pending Confirmation", "Confirmed", "Ordered", "In Transit", "Partially Received", "Received", "Cancelled"] as const;
const nextStatus: Partial<Record<PurchaseOrder["status"], PurchaseOrder["status"]>> = {
  Draft: "Pending Confirmation", "Pending Confirmation": "Confirmed", Confirmed: "Ordered", Ordered: "In Transit",
};
const nextAction: Partial<Record<PurchaseOrder["status"], string>> = {
  Draft: "Submit for confirmation", "Pending Confirmation": "Confirm purchase order", Confirmed: "Mark as ordered", Ordered: "Mark in transit",
};

function orderTone(status: PurchaseOrder["status"]) {
  if (status === "Received") return "green";
  if (status === "Cancelled") return "red";
  if (status === "Partially Received" || status === "Pending Confirmation") return "amber";
  return status === "Draft" ? "neutral" : "blue";
}

function defaultQuote(state: DemoState, supplierId: string, productId: string) {
  return state.quotes.find((quote) => quote.supplierId === supplierId && quote.productId === productId);
}

type FormLine = { key: number; productId: string; quantity: number; unitCost: number };

function OrderForm({ state, order, commit, close }: Pick<ScreenProps, "state" | "commit"> & { order?: PurchaseOrder; close: () => void }) {
  const { money } = useSampleFormat();
  const { t } = useLanguage();
  const [supplierId, setSupplierId] = useState(order?.supplierId ?? state.suppliers.find((supplier) => supplier.active)?.id ?? "");
  const [deliveryFee, setDeliveryFee] = useState(order?.deliveryFee ?? 0);
  const [discount, setDiscount] = useState(order?.discount ?? 0);
  const nextLineKey = useRef(order?.lines.length ?? 1);
  const [lines, setLines] = useState<FormLine[]>(() => order?.lines.map((line, key) => ({ ...line, key })) ?? [{ key: 0, productId: "", quantity: 1, unitCost: 0 }]);
  const products = state.products.filter((product) => product.active || order?.lines.some((line) => line.productId === product.id));
  const suppliers = state.suppliers.filter((supplier) => supplier.active || supplier.id === order?.supplierId);
  const estimated = orderTotals({ lines: lines.map((line) => ({ quantity: line.quantity || 0, unitCost: line.unitCost || 0 })), deliveryFee: deliveryFee || 0, discount: discount || 0 });

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    if (commit((current) => createOrder(current, {
      id: order?.id,
      supplierId,
      lines: lines.map(({ productId, quantity, unitCost }) => ({ productId, quantity, unitCost })),
      deliveryFee,
      discount,
      expectedOn: String(values.get("expectedOn")),
      note: String(values.get("note") ?? ""),
    }), order ? "Purchase order updated." : "Purchase order draft created.")) close();
  }

  return <Modal title={order ? t("Edit {0}", [order.id]) : t("Create purchase order")} description={t("Review quantities and costs before sending this order for owner confirmation.")} onClose={close}>
    <form className="rp-stack" onSubmit={save} autoComplete="off">
      <div className="rp-fields">
        <label className="rp-field">{t("Supplier")}<select name="supplierId" required value={supplierId} onChange={(event) => {
          const id = event.target.value;
          setSupplierId(id);
          setLines((current) => current.map((line) => ({ ...line, unitCost: defaultQuote(state, id, line.productId)?.unitCost ?? line.unitCost })));
        }}><option value="">{t("Select a supplier")}</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
        <label className="rp-field">{t("Expected delivery")}<input type="date" name="expectedOn" required min={DEMO_TODAY} defaultValue={order?.expectedOn ?? shiftDate(DEMO_TODAY, 1)} /></label>
      </div>
      {lines.map((line, index) => <fieldset key={line.key} className={`rp-stack ${styles.orderLine}`}>
        <legend>{t("Order line") + " "}{index + 1}</legend>
        <div className="rp-fields">
          <label className="rp-field">{t("Product")}<select name={`product-${line.key}`} required value={line.productId} onChange={(event) => {
            const productId = event.target.value;
            const quote = defaultQuote(state, supplierId, productId);
            setLines((current) => current.map((row) => row.key === line.key ? { ...row, productId, unitCost: quote?.unitCost ?? state.products.find((product) => product.id === productId)?.cost ?? 0 } : row));
          }}><option value="">{t("Select a product")}</option>{products.filter((product) => !lines.some((other) => other.key !== line.key && other.productId === product.id)).map((product) => <option key={product.id} value={product.id}>{product.name} ({product.unit})</option>)}</select></label>
          <label className="rp-field">{t("Quantity")}<input name={`quantity-${line.key}`} type="number" min="0.001" step="0.001" required value={Number.isNaN(line.quantity) ? "" : line.quantity} onChange={(event) => {
            const quantity = event.target.valueAsNumber;
            setLines((current) => current.map((row) => row.key === line.key ? { ...row, quantity } : row));
          }} /></label>
          <label className="rp-field">{t("Unit cost (RM)")}<input name={`unitCost-${line.key}`} type="number" min="0" step="0.01" required value={Number.isNaN(line.unitCost) ? "" : line.unitCost} onChange={(event) => {
            const unitCost = event.target.valueAsNumber;
            setLines((current) => current.map((row) => row.key === line.key ? { ...row, unitCost } : row));
          }} /></label>
        </div>
        {lines.length > 1 && <div className="rp-actions"><button type="button" className="rp-btn rp-outline" onClick={() => setLines((current) => current.filter((row) => row.key !== line.key))}>{t("Remove line") + " "}{index + 1}</button></div>}
      </fieldset>)}
      <div><button type="button" className="rp-btn rp-outline" disabled={lines.length >= products.length} onClick={() => {
        const key = nextLineKey.current++;
        setLines((current) => [...current, { key, productId: "", quantity: 1, unitCost: 0 }]);
      }}>{t("Add product line")}</button></div>
      <div className="rp-fields">
        <label className="rp-field">{t("Delivery charge (RM)")}<input name="deliveryFee" type="number" min="0" step="0.01" required value={Number.isNaN(deliveryFee) ? "" : deliveryFee} onChange={(event) => setDeliveryFee(event.target.valueAsNumber)} /></label>
        <label className="rp-field">{t("Discount (RM)")}<input name="discount" type="number" min="0" step="0.01" required value={Number.isNaN(discount) ? "" : discount} onChange={(event) => setDiscount(event.target.valueAsNumber)} /></label>
      </div>
      <label className="rp-field">{t("Order note")}<textarea name="note" rows={2} maxLength={500} defaultValue={order?.note ?? ""} /></label>
      <div className="rp-actions"><p>{t("Estimated total") + " "}<strong>{money(estimated.total)}</strong></p><button type="submit" className="rp-btn rp-primary">{t("Save draft")}</button></div>
    </form>
  </Modal>;
}

function ReceivingForm({ state, order, commit, close }: Pick<ScreenProps, "state" | "commit"> & { order: PurchaseOrder; close: () => void }) {
  const { units } = useSampleFormat();
  const { t } = useLanguage();
  const lines = order.lines.filter((line) => line.quantity > line.received);

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const receipt = lines.map(({ productId }) => ({
      productId,
      quantity: Number(values.get(`quantity-${productId}`)),
      expiry: String(values.get(`expiry-${productId}`) ?? "") || undefined,
      code: String(values.get(`batch-${productId}`) ?? "").trim() || undefined,
    })).filter((line) => line.quantity > 0);
    if (commit((current) => receiveOrder(current, order.id, receipt), "Delivery recorded. Inventory was updated with the quantities received.")) close();
  }

  return <Modal title={t("Receive {0}", [order.id])} description={t("Enter the quantities that actually arrived. Leave a line blank if none of that product arrived.")} onClose={close}>
    <form className="rp-stack" onSubmit={save} autoComplete="off">
      {lines.map((line) => {
        const product = state.products.find((item) => item.id === line.productId);
        const remaining = Number((line.quantity - line.received).toFixed(3));
        return <fieldset key={line.productId} className={styles.orderLine}>
          <legend>{product?.name ?? line.productId} · {units(remaining)} {product?.unit ?? t("units")} {" " + t("due")}</legend>
          <div className="rp-fields">
            <label className="rp-field">{t("Received now")}<input name={`quantity-${line.productId}`} type="number" inputMode="decimal" min="0" max={remaining} step="0.001" placeholder="0" /></label>
            <label className="rp-field">{t("Batch code")}<input name={`batch-${line.productId}`} type="text" maxLength={64} placeholder={t("Optional…")} /></label>
            <label className="rp-field">{t("Expiry date")}<input name={`expiry-${line.productId}`} type="date" min={DEMO_TODAY} /></label>
          </div>
        </fieldset>;
      })}
      <div className="rp-actions"><button type="button" className="rp-btn rp-outline" onClick={close}>{t("Back to order")}</button><button type="submit" className="rp-btn rp-primary">{t("Confirm received quantities")}</button></div>
    </form>
  </Modal>;
}

export function Orders(props: ScreenProps) {
  return <OrderRegister key={props.tab ?? ""} {...props} />;
}

function OrderRegister({ state, role, commit, tab, go }: ScreenProps) {
  const { money, units, orderDate } = useSampleFormat();
  const { t } = useLanguage();
  const initialStatus = orderStatusFrom(tab);
  const [filter, setFilter] = useState<"all" | PurchaseOrder["status"]>(initialStatus ?? "all");
  const [search, setSearch] = useState("");
  const [modal, setModal] = useState<{ mode: "details" | "receiving" | "edit" | "cancel"; id: string } | { mode: "create" } | null>(tab && !initialStatus ? { mode: "details", id: tab } : null);
  const owner = role === "owner";
  const effectiveFilter = !owner && filter !== "all" && filter !== "Received" && !incomingStatuses.has(filter) ? "all" : filter;
  const available = state.orders.filter((order) => owner || (incomingStatuses.has(order.status) || order.status === "Received"));
  const query = search.trim().toLowerCase();
  const visible = available.filter((order) => (effectiveFilter === "all" || order.status === effectiveFilter) && `${order.id} ${state.suppliers.find((supplier) => supplier.id === order.supplierId)?.name ?? ""}`.toLowerCase().includes(query))
    .sort((a, b) => b.createdOn.localeCompare(a.createdOn));
  const order = modal && "id" in modal ? available.find((item) => item.id === modal.id) : undefined;
  const close = () => { setModal(null); if (tab && !initialStatus) go("orders"); };
  const setStatus = (id: string, status: PurchaseOrder["status"]) => commit((current) => setOrderStatus(current, id, status), `Order ${id} is ${status.toLowerCase()}.`);

  return <>
    <PageHead title={owner ? t("Purchase orders") : t("Receive deliveries")} description={owner ? t("Prepare, approve and track supplier orders through to delivery.") : t("Match deliveries to orders and record the quantities that arrived.")} action={owner && <button type="button" className="rp-btn rp-primary" onClick={() => setModal({ mode: "create" })}>{t("Create purchase order")}</button>} />
    <Panel title={owner ? t("Order register") : t("Open and received deliveries")} description={t("Inventory updates when a receipt is confirmed.")}>
      <div className="rp-toolbar">
        <label className="rp-field">{t("Search orders")}<input type="search" name="orderSearch" autoComplete="off" placeholder={t("Order ID or supplier…")} value={search} onChange={(event) => setSearch(event.target.value)} /></label>
        <label className="rp-field">{t("Status")}<select aria-label={t("Status")} name="orderStatus" value={effectiveFilter} onChange={(event) => setFilter(event.target.value as typeof filter)}><option value="all">{t("All statuses")}</option>{orderStatuses.filter((status) => owner || incomingStatuses.has(status) || status === "Received").map((status) => <option key={status} value={status}>{t(status)}</option>)}</select></label>
      </div>
      {visible.length ? <Table label={owner ? "Purchase order register" : "Supplier deliveries"} columns={["Order", "Supplier", "Expected", "Status", ...(owner ? ["Total"] : []), "Action"]}>
        {visible.map((item) => <tr key={item.id}>
          <td><strong>{item.id}</strong><br /><small className="rp-muted">{item.lines.length} {item.lines.length === 1 ? t("line") : t("lines")}</small></td>
          <td>{state.suppliers.find((supplier) => supplier.id === item.supplierId)?.name ?? t("Unknown supplier")}</td>
          <td>{orderDate(item.expectedOn)}</td><td><Tag tone={orderTone(item.status)}>{item.status}</Tag></td>{owner && <td>{money(orderTotals(item).total)}</td>}
          <td><button type="button" className="rp-btn rp-outline" aria-label={t("View order {0}", [item.id])} onClick={() => setModal({ mode: "details", id: item.id })}>{t("View order")}</button></td>
        </tr>)}
      </Table> : <Empty title={t("No matching orders")} description={t("Try a different supplier, order ID or status.")} />}
    </Panel>
    {owner && modal?.mode === "create" && <OrderForm state={state} commit={commit} close={close} />}
    {owner && modal?.mode === "edit" && order?.status === "Draft" && <OrderForm key={order.id} state={state} order={order} commit={commit} close={close} />}
    {modal?.mode === "receiving" && order && incomingStatuses.has(order.status) && <ReceivingForm key={order.id} state={state} order={order} commit={commit} close={() => setModal({ mode: "details", id: order.id })} />}
    {owner && modal?.mode === "cancel" && order && <Modal title={t("Cancel {0}?", [order.id])} description={t("The cancelled order will no longer count as incoming stock.")} onClose={() => setModal({ mode: "details", id: order.id })}>
      <div className="rp-actions"><button type="button" className="rp-btn rp-outline" onClick={() => setModal({ mode: "details", id: order.id })}>{t("Keep order")}</button><button type="button" className="rp-btn rp-danger" onClick={() => { if (setStatus(order.id, "Cancelled")) close(); }}>{t("Cancel order")}</button></div>
    </Modal>}
    {modal?.mode === "details" && order && <Modal title={order.id} description={t("{0} · Expected {1}", [state.suppliers.find((supplier) => supplier.id === order.supplierId)?.name ?? "Supplier", orderDate(order.expectedOn)])} onClose={close}>
      <div className="rp-stack">
        <div className="rp-source-banner"><Glyph name="clipboard" /><div><strong>{t(order.status)}</strong><p>{t("Supplier messages, payment and delivery tracking are unavailable in the sample.")}</p></div></div>
        {incomingStatuses.has(order.status) && <div><button type="button" className="rp-btn rp-primary" onClick={() => setModal({ mode: "receiving", id: order.id })}>{t("Receive goods")}</button></div>}
        <Table label="Purchase order line items" columns={["Product", "Ordered", "Received", ...(owner ? ["Unit cost"] : [])]}>
          {order.lines.map((line) => <tr key={line.productId}><td>{state.products.find((item) => item.id === line.productId)?.name ?? line.productId}</td><td>{units(line.quantity)}</td><td>{units(line.received)}</td>{owner && <td>{money(line.unitCost)}</td>}</tr>)}
        </Table>
        {owner && <div><p className="rp-muted">{t("Delivery") + " "}{money(order.deliveryFee)} {" " + t("· Discount") + " "}{money(order.discount)}</p><p>{t("Order total") + " "}<strong>{money(orderTotals(order).total)}</strong></p></div>}
        {owner && order.note && <p className="rp-muted">{order.note}</p>}
        {order.status === "Pending Confirmation" && <p className="rp-muted">{t("Confirming approves this local purchase order. Supplier communication takes place separately.")}</p>}
        <div className="rp-actions">
          {owner && order.status === "Draft" && <button type="button" className="rp-btn rp-outline" onClick={() => setModal({ mode: "edit", id: order.id })}>{t("Edit draft")}</button>}
          {owner && order.status === "Pending Confirmation" && <button type="button" className="rp-btn rp-outline" onClick={() => { if (setStatus(order.id, "Draft")) setModal({ mode: "edit", id: order.id }); }}>{t("Return to draft")}</button>}
          {owner && nextAction[order.status] && <button type="button" className={`rp-btn ${incomingStatuses.has(order.status) ? "rp-outline" : "rp-primary"}`} onClick={() => { const status = nextStatus[order.status]; if (status) setStatus(order.id, status); }}>{t(nextAction[order.status] ?? "")}</button>}
          {owner && order.status !== "Received" && order.status !== "Cancelled" && order.lines.every((line) => line.received === 0) && <button type="button" className="rp-btn rp-outline" onClick={() => setModal({ mode: "cancel", id: order.id })}>{t("Cancel order")}</button>}
        </div>
      </div>
    </Modal>}
  </>;
}
