"use client";

import { useLanguage } from "./i18n";
import { useState } from "react";
import { orderStatuses, type Commands, type ReadResult } from "../../retail/contracts";
import { useRead, useRetail } from "../../retail/live-state";
import { AmountField, DataTable, FormModal, LabelStatus, RecordPicker, RemoteState, ResourceTable, TextField, numericField, stringField, useAllowed, useDisplay } from "./live-controls";
import { ConversationHistory, ExecutionTimeline } from "./procurement";
import { orderStatusFrom } from "./order-entry";
import { Glyph, Modal, PageHead, Panel } from "./view";
import { ReceiveForm } from "./receiving";
import { SupplierClaims } from "./supplier-claims";
import { WhatsAppDraftLink } from "./whatsapp-draft";
import { prepareSupplierOrderText } from "../../retail/supplier-draft";

type Order = ReadResult<"order">;
const transitions = {
  submit: "Submit for confirmation",
  confirm: "Confirm purchase order",
  order: "Mark as ordered",
  dispatch: "Mark in transit",
  cancel: "Cancel order",
  "return-to-draft": "Return to draft",
} as const;

export function OrdersLive({ id }: { id?: string }) {
  const { t } = useLanguage();
  const [newOrder, setNewOrder] = useState(false);
  const allow = useAllowed("saveOrder");
  const status = orderStatusFrom(id);
  if (id && !status) return <OrderDetail key={id} id={id} />;
  return <>
    <PageHead title={t("Purchase orders")} description={t("Track supplier orders and reconcile actual quantities on receipt.")}
      action={allow && <button className="rp-btn rp-primary" type="button" onClick={() => setNewOrder(true)}><Glyph name="plus" /> {" " + t("Create purchase order")}</button>} />
    <p className="rp-source-banner"><Glyph name="clipboard" /> {" " + t("Approve and track supplier orders. Stock updates follow confirmed goods receipt and the workspace's synchronization policy.")}</p>
    <OrderRegister key={status ?? ""} status={status} />
    {newOrder && <OrderForm close={() => setNewOrder(false)} />}
  </>;
}

export function OrderRegister({ kind, status }: { kind?: "approval" | "execution"; status?: (typeof orderStatuses)[number] }) {
  const { t } = useLanguage();
  const allow = useAllowed("saveOrder");
  const { date, money } = useDisplay();
  return <ResourceTable resource="orders" query={{ kind, status }} title={t("Order register")} rowKey={(item) => item.id} filters={[{ name: "status", label: "Order status", options: [...orderStatuses] }]}
      columns={[
        { label: "Order", render: (item) => <a className="rp-inline-link" href={`#orders/${encodeURIComponent(item.id)}`}>{item.id}</a> },
        { label: "Supplier", render: (item) => item.supplierName }, { label: "Expected", render: (item) => date(item.expectedOn) },
        { label: "Status", render: (item) => <LabelStatus value={item.status} /> },
        ...(allow ? [{ label: "Total", render: (item: Order | ReadResult<"orders">["items"][number]) => money(item.total) }] : []),
      ]} />;
}

function OrderDetail({ id }: { id: string }) {
  const { t } = useLanguage();
  const readOrder = useRead("order", { id }, true, 30_000);
  const [mode, setMode] = useState<"edit" | "receive" | "supplier-draft" | keyof typeof transitions>();
  const { money, date, quantity } = useDisplay();
  const { submit, session } = useRetail();
  const close = () => setMode(undefined);
  if (readOrder.result.status !== "ready") return <RemoteState loading={readOrder.result.status === "loading"} error={readOrder.result.status === "error" ? readOrder.result.error : undefined} retry={readOrder.retry} />;
  const order = readOrder.result.data;
  const allowed = order.allowedActions.filter((action) => session.actions.includes(action === "edit" ? "saveOrder" : action === "receive" ? "receiveOrder" : "transitionOrder"));
  const next = (["receive", "confirm", "submit"] as const).find((action) => allowed.includes(action));
  const secondary = allowed.filter((action) => action !== next);
  const actions = (entries: typeof allowed) => entries.map((action) => <button type="button" key={action}
    className={`rp-btn ${action === "cancel" ? "rp-danger" : action === next ? "rp-primary" : "rp-outline"}`}
    onClick={() => setMode(action)}>{action === "edit" ? t("Edit draft") : action === "receive" ? t("Receive goods") : t(transitions[action])}</button>);
  return <>
    <PageHead title={order.id} description={t("{0} · Expected {1}", [order.supplierName, date(order.expectedOn)])} action={<>{next && actions([next])}<a className="rp-inline-link" href="#orders">{t("All orders")}</a></>} />
    <Panel title={t("Purchase order details")}>
      <div className="rp-stack">
        <DataTable label={t("Purchase order lines")} items={order.lines} rowKey={(line) => line.id} columns={[
          { label: "Product", render: (line) => <>{line.productName}<br /><small>{line.sku}</small></> },
          { label: "Ordered", render: (line) => `${quantity(line.ordered)} ${line.unit}` },
          { label: "Received", render: (line) => `${quantity(line.received)} ${line.unit}` },
          ...(order.lines.some((line) => line.unitCost !== undefined) ? [{ label: "Unit cost", render: (line: Order["lines"][number]) => money(line.unitCost) }] : []),
        ]} />
        {order.total !== undefined && <dl className="rp-definition"><div><dt>{t("Delivery")}</dt><dd>{money(order.deliveryFee)}</dd></div><div><dt>{t("Discount")}</dt><dd>{money(order.discount)}</dd></div><div><dt>{t("Total")}</dt><dd>{money(order.total)}</dd></div></dl>}
        {order.note && <p className="rp-muted">{order.note}</p>}
        {order.status === "Confirmed" && allowed.includes("order") && session.sections.includes("suppliers") &&
          <div><button type="button" className="rp-btn rp-outline" onClick={() => setMode("supplier-draft")}>{t("Review supplier order draft")}</button></div>}
        {secondary.length > 0 && <details className="rp-progressive"><summary>{t("Manual order actions")}</summary><div className="rp-actions">{actions(secondary)}</div></details>}
      </div>
    </Panel>
    <ExecutionTimeline order={order} />
    <SupplierClaims order={order} />
    <ConversationHistory id={order.id} kind="order" />
    {mode === "edit" && allowed.includes("edit") && <OrderForm order={order} close={close} />}
    {mode === "receive" && allowed.includes("receive") && <ReceiveForm order={order} close={close} />}
    {mode === "supplier-draft" && order.status === "Confirmed" && allowed.includes("order") && session.sections.includes("suppliers") && <SupplierOrderDraft order={order} close={close} />}
    {mode && mode !== "edit" && mode !== "receive" && mode !== "supplier-draft" && allowed.includes(mode) && <FormModal title={t(transitions[mode])} description={`${order.id} · ${order.supplierName}`} submitLabel={transitions[mode]} close={close}
      save={async (fields) => {
        const manual = mode === "dispatch" || mode === "order";
        const reason = manual ? stringField(fields, "reason") : undefined;
        if (manual && !reason) return false;
        return !!await submit("transitionOrder", { id: order.id, version: order.version, action: mode, reason }, "Purchase order updated.");
      }}>
      <p className="rp-muted">{mode === "confirm" ? t("Approval records this decision. Inventory increases after an actual delivery is received.") : mode === "cancel" ? t("Confirm that this order should be cancelled.") : t("Confirm the new status for this order.")}</p>
      {(mode === "dispatch" || mode === "order") && <TextField name="reason" label={t("Reason")} />}
    </FormModal>}
  </>;
}

function SupplierOrderDraft({ order, close }: { order: Order; close: () => void }) {
  const { language, t } = useLanguage();
  const { session } = useRetail();
  const { date, quantity } = useDisplay();
  const supplier = useRead("supplier", { id: order.supplierId });
  const contact = supplier.result.status === "ready" && supplier.result.data.id === order.supplierId && supplier.result.data.active ? supplier.result.data : undefined;
  const phone = contact?.whatsapp ?? contact?.phone;
  const [edit, setEdit] = useState<string>();
  const [feedback, setFeedback] = useState("");
  const lines = order.lines.filter((line) => line.ordered > 0).map((line) => ({ ingredient: `${line.productName} (${line.sku})`, quantity: line.ordered, unit: line.unit }));
  const original = language === "en" && phone && contact ? prepareSupplierOrderText({
    bakery: session.workspace.name, supplier: { name: contact.name, whatsapp: phone }, deliverOn: order.expectedOn, lines,
  }) : undefined;
  const message = edit ?? [
    t("Purchase order {0} · {1}", [order.id, order.supplierName]),
    original ?? [
      t("Please confirm delivery for {0} on {1}.", [session.workspace.name, date(order.expectedOn)]),
      ...lines.map((line) => `- ${line.ingredient}: ${quantity(line.quantity)} ${line.unit}`),
    ].join("\n"),
  ].join("\n\n");
  return <Modal title={t("Review supplier order draft")} description={t("This draft does not update the order status. Record sending only after you send it.")} onClose={close}>
    <div className="rp-stack">
      <label className="rp-field">{t("Message draft")}<textarea value={message} rows={8} onChange={(event) => { setEdit(event.target.value); setFeedback(""); }} /></label>
      <WhatsAppDraftLink phone={lines.length ? phone : undefined} message={message} />
      {supplier.result.status === "error" && <p className="rp-muted">{t("Supplier contact unavailable. You can still copy the draft.")}</p>}
      <div><button className="rp-btn rp-outline" type="button" disabled={!lines.length || !message.trim()} onClick={async () => {
        try { await navigator.clipboard.writeText(message); setFeedback("Draft copied."); }
        catch { setFeedback("Copy the message directly from the text field."); }
      }}>{t("Copy draft")}</button></div>
      <p role="status">{t(feedback)}</p>
    </div>
  </Modal>;
}

function OrderForm({ order, close }: { order?: Order; close: () => void }) {
  const { t } = useLanguage();
  const { submit, session, go } = useRetail();
  const [lines, setLines] = useState(() => order?.lines.map((_line, index) => index) ?? [0]);
  const [next, setNext] = useState(lines.length);
  return <FormModal title={order ? t("Edit purchase draft") : t("Create purchase draft")} submitLabel={t("Save draft")} close={close}
    save={async (fields) => {
      const input: Commands["saveOrder"] = {
        id: order?.id, version: order?.version, supplierId: stringField(fields, "supplier"),
        expectedOn: stringField(fields, "expected"), deliveryFee: numericField(fields, "delivery"),
        discount: numericField(fields, "discount"), note: stringField(fields, "note"),
        lines: lines.map((line) => ({ productId: stringField(fields, `product-${line}`), quantity: numericField(fields, `quantity-${line}`), unitCost: numericField(fields, `cost-${line}`) })),
      };
      const saved = await submit("saveOrder", input, "Purchase draft saved.");
      if (saved?.id) go(`orders/${encodeURIComponent(saved.id)}`);
      return !!saved;
    }}>
    <div className="rp-stack">
      <RecordPicker resource="supplierOptions" label={t("Supplier")} name="supplier" existing={order ? { id: order.supplierId, label: order.supplierName } : undefined} />
      <label className="rp-field">{t("Expected delivery")}<input name="expected" type="date" required min={session.workspace.businessDate} defaultValue={order?.expectedOn} /></label>
      {lines.map((line, index) => {
        const existing = order?.lines[line];
        return <fieldset className="rp-item rp-stack" key={line}><legend>{t("Order line") + " "}{index + 1}</legend>
          <RecordPicker resource="productOptions" label={t("Product")} name={`product-${line}`} existing={existing ? { id: existing.productId, label: existing.productName } : undefined} />
          <div className="rp-fields"><AmountField label={t("Quantity")} name={`quantity-${line}`} min={.001} step=".001" value={existing?.ordered} /><AmountField label={t("Unit cost")} name={`cost-${line}`} value={existing?.unitCost} /></div>
          {lines.length > 1 && <div><button type="button" className="rp-btn rp-outline" onClick={() => setLines((items) => items.filter((item) => item !== line))}>{t("Remove line") + " "}{index + 1}</button></div>}
        </fieldset>;
      })}
      <div><button type="button" className="rp-btn rp-outline" disabled={lines.length >= 50} onClick={() => { setLines((items) => [...items, next]); setNext(next + 1); }}>{t("Add order line")}</button></div>
      <div className="rp-fields"><AmountField label={t("Delivery fee")} name="delivery" value={order?.deliveryFee ?? 0} /><AmountField label={t("Discount")} name="discount" value={order?.discount ?? 0} /></div>
      <TextField label={t("Order note")} name="note" required={false} value={order?.note} />
    </div>
  </FormModal>;
}

