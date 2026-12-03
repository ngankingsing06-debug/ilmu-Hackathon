"use client";

import { useLanguage } from "./i18n";
import { useEffect, useState } from "react";
import type { ReadResult } from "../../retail/contracts";
import { matchesLanguage } from "../../retail/languages";
import { useRead, useRetail } from "../../retail/live-state";
import { DataTable, FormModal, LabelStatus, RemoteState, ResourceTable, useAllowed, useDisplay } from "./live-controls";
import { ProductIdentity } from "./product-identity";
import { Empty, Glyph, Panel, Tag } from "./view";

type Plan = ReadResult<"purchasePlans">["items"][number];
type Order = ReadResult<"order">;

const stages = [
  { id: "planning", icon: "layers", label: "Plan replenishment", description: "Stock, demand and inbound quantities" },
  { id: "compare", icon: "truck", label: "Compare & review", description: "Recorded quotes, landed cost and lead time" },
  { id: "approval", icon: "clipboard", label: "Owner approval", description: "Review a versioned plan or order draft" },
  { id: "execution", icon: "receipt", label: "Track execution", description: "Supplier, payment and delivery records" },
] as const;
type Stage = (typeof stages)[number]["id"];

export function purchasingLocation(tab?: string): { stage: Stage; record?: string } {
  if (!tab) return { stage: "approval" };
  const match = /^stage:(planning|compare|approval|execution)(?::(.+))?$/.exec(tab);
  return match ? { stage: match[1] as Stage, record: match[2] } : { stage: "compare", record: tab };
}

export function purchasingHref(stage: Stage, record?: string) {
  return `#purchasing/${encodeURIComponent(`stage:${stage}${record ? `:${record}` : ""}`)}`;
}

export function ProcurementStages({ stage, product }: { stage: Stage; product?: string }) {
  const { t } = useLanguage();
  return <details className="rp-panel rp-progressive rp-procurement-tools" open={stage !== "approval"}><summary>{t("Procurement tools and history")}</summary><nav aria-label={t("Procurement workflow")}><ul className="rp-procurement-stages">
    {stages.map(({ id, icon, label, description }) => <li key={id}><a aria-current={id === stage ? "page" : undefined}
      href={purchasingHref(id, id === "planning" || id === "compare" ? product : undefined)}>
      <Glyph name={icon} /><div><strong>{t(label)}</strong><small>{t(description)}</small></div><span className="rp-mobile-only"><Glyph name="chevron" size={15} /></span>
    </a></li>)}
  </ul></nav></details>;
}

export function PurchasePlansLive({ id }: { id?: string }) {
  const { t } = useLanguage();
  const { session } = useRetail();
  const { money, date } = useDisplay();
  const [selected, setSelected] = useState<Plan>();
  const [closed, setClosed] = useState(false);
  const canView = session.actions.includes("viewPurchasePlans");
  const linked = useRead("purchasePlans", { id }, !!id && canView);
  const linkedPlan = linked.result.status === "ready" ? linked.result.data.items.find((item) => item.id === id) : undefined;
  const plan = selected ?? (!closed ? linkedPlan : undefined);
  return <>
    {canView && id ? <Panel title={t("Recommended purchase plans")}>{linkedPlan ?
      <button className="rp-btn rp-outline" type="button" onClick={() => setSelected(linkedPlan)}>{t("Review plan")}</button> :
      linked.result.status === "ready" ? <Empty title={t("Purchase-plan feed unavailable")} /> :
        <RemoteState loading={linked.result.status === "loading"} error={linked.result.status === "error" ? linked.result.error : undefined} retry={linked.retry} />}</Panel>
      : canView ? <ResourceTable resource="purchasePlans" className="rp-prepared-plan rp-purchase-plan-list" title={t("Recommended purchase plans")} description={t("Review vendor terms, quantities and evidence before approval.")} rowKey={(row) => row.id} searchable={false} columns={[
      { label: "Plan", render: (row) => <strong>{row.id}</strong> }, { label: "Products", render: (row) => row.lines.map((line) => line.productName).join(", ") },
      { label: "Expected", render: (row) => date(row.expectedOn ?? null) }, { label: "Landed total", render: (row) => money(row.total) },
      { label: "Status", render: (row) => <LabelStatus value={row.status === "review" ? "Ready for review" : row.status} /> },
      { label: "Review", render: (row) => <button type="button" className="rp-btn rp-primary" onClick={() => setSelected(row)}>{t("Review plan")}</button> },
    ]} /> : <Panel title={t("Purchase-plan feed unavailable")}><a href={purchasingHref("compare")}>{t("Compare quotes")}</a></Panel>}
    {plan && <PurchaseReview key={JSON.stringify([plan.id, plan.version])} plan={plan} close={() => { setSelected(undefined); setClosed(true); }} />}
  </>;
}

function PurchaseReview({ plan, close }: { plan: Plan; close: () => void }) {
  const { t } = useLanguage();
  const { session, submit, go } = useRetail();
  const { money, quantity, date } = useDisplay();
  const canApprove = useAllowed("approvePurchasePlan");
  const canReprice = session.actions.includes("repricePurchasePlan");
  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const originalLines = new Map(plan.lines.map((line) => [line.id, line]));
  const changes = Object.entries(amounts).filter(([id, value]) => Number(value) !== originalLines.get(id)?.quantity);
  const payload = changes.length ? JSON.stringify(changes.map(([id, value]) => [id, Number(value)])) : "";
  const valid = encodeURIComponent(payload).length <= 2400 && changes.length <= 30 && changes.every(([, value]) => Number(value) > 0 && Number(value) <= 1_000_000 && Math.abs(Number(value) * 1000 - Math.round(Number(value) * 1000)) < 1e-6);
  const encoded = valid ? payload : "";
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(encoded), 300);
    return () => window.clearTimeout(timer);
  }, [encoded]);
  const preview = useRead("purchasePlanPreview", { id: plan.id, version: plan.version, amounts: debounced }, canReprice && !!debounced);
  const latest = encoded && debounced === encoded && preview.result.status === "ready" && preview.result.data.id === plan.id && preview.result.data.version !== plan.version ? preview.result.data : undefined;
  const selected = latest ?? plan;
  const waiting = changes.length > 0 && !latest;
  const editable = canReprice && plan.status === "review";
  const reviewable = (!changes.length || !!latest) && selected.status === "review" && selected.total !== undefined && selected.lines.length > 0
    && selected.lines.every((line) => !!line.quoteId && !!line.quoteVersion && line.quoteState === "confirmed"
      && (!line.quoteExpiresOn || line.quoteExpiresOn >= session.workspace.businessDate) && line.total !== undefined && line.quantity > 0);
  return <FormModal title={t("Purchase plan {0}", [selected.id])} description={selected.guidance} submitLabel={canApprove && reviewable ? t("Record owner approval") : t("Done")} close={close} ready={!changes.length || !!latest}
      save={async () => {
        if (!canApprove || !reviewable) return true;
        const result = await submit("approvePurchasePlan", { id: selected.id, version: selected.version }, "Approval recorded.");
        if (result?.id && session.sections.includes("orders")) go(`orders/${encodeURIComponent(result.id)}`);
        return !!result;
      }}>
      <div className="rp-stack">
        <dl className="rp-mobile-only rp-live-plan-facts" aria-live="polite">
          <div><dt>{t("Landed total")}</dt><dd>{money(waiting ? undefined : selected.total)}</dd></div>
          <div><dt>{t("Expected arrival")}</dt><dd>{date(waiting ? null : selected.expectedOn ?? null)}</dd></div>
        </dl>
        {editable && <details className="rp-progressive rp-desktop-only"><summary>{t("Adjust quantities")}</summary>
          <div className="rp-fields">{plan.lines.map((line) => <label className="rp-field" key={line.id}>{line.productName} · {line.sku}<input type="number" min=".001" max="1000000" step=".001" value={amounts[line.id] ?? String(line.quantity)} onChange={(event) => setAmounts((current) => ({ ...current, [line.id]: event.target.value }))}/></label>)}</div>
        </details>}
        {changes.length > 0 && !latest && <p role="status">{t(!valid ? "Enter valid quantities" : preview.result.status !== "loading" && debounced === encoded ? "Updated terms unavailable" : "Checking updated terms…")}</p>}
        {changes.length > 0 && debounced === encoded && preview.result.status === "error" && <RemoteState error={preview.result.error} retry={preview.retry} />}
        <div className={waiting ? "rp-mobile-only" : undefined}>
        <DataTable label={t("Plan lines")} className="rp-plan-lines rp-plan-lines-live" items={selected.lines} rowKey={(line) => line.id} columns={[
          { label: "SKU", render: (line) => <ProductIdentity name={line.productName} src={line.imageUrl} detail={[line.brand, line.packaging, line.sku].filter(Boolean).join(" · ")} /> },
          { label: "Quantity", render: (line) => {
            const original = originalLines.get(line.id);
            return editable && original ? <>
              <span className="rp-desktop-only">{quantity(line.quantity)} {line.unit}</span>
              <label className="rp-field rp-mobile-quantity"><span className="rp-sr-only">{t("Requested quantity")} · {line.productName} · {line.sku}</span>
                <input type="number" inputMode="decimal" name={`quantity-${line.id}`} min=".001" max="1000000" step=".001" value={amounts[line.id] ?? String(original.quantity)} onChange={(event) => setAmounts((current) => ({ ...current, [line.id]: event.target.value }))} />
                <small>{!waiting && quantity(line.quantity) !== quantity(Number(amounts[line.id] ?? original.quantity)) ? `${quantity(line.quantity)} ${line.unit}` : line.unit}</small></label>
            </> : `${quantity(line.quantity)} ${line.unit}`;
          } }, { label: "Supplier", render: (line) => line.supplier ?? t("Awaiting quote") },
          { label: "Quote", render: (line) => line.quoteState ? <Tag tone={line.quoteState === "confirmed" ? "green" : "amber"}>{line.quoteState}</Tag> : t("Status unavailable") },
          { label: "Landed total", render: (line) => money(waiting ? undefined : line.total) },
        ]} />
        </div>
        {!waiting && <>
        <dl className="rp-definition">
          <div><dt>{t("Product subtotal")}</dt><dd>{money(selected.subtotal)}</dd></div><div><dt>{t("Shipping")}</dt><dd>{money(selected.delivery)}</dd></div>
          <div><dt>{t("Discount")}</dt><dd>{money(selected.discount)}</dd></div><div className="rp-desktop-only"><dt>{t("Landed total")}</dt><dd>{money(selected.total)}</dd></div>
          <div><dt>{t("Estimated savings")}</dt><dd>{money(selected.estimatedSavings)}</dd></div><div className="rp-desktop-only"><dt>{t("Expected arrival")}</dt><dd>{date(selected.expectedOn ?? null)}</dd></div>
          <div><dt>{t("Transport")}</dt><dd>{selected.transport ?? t("Awaiting arrangement")}</dd></div><div><dt>{t("Payment arrangement")}</dt><dd>{selected.paymentArrangement ?? t("Awaiting details")}</dd></div>
        </dl>
        {selected.risks.length > 0 && <div><strong>{t("Purchase risks")}</strong><ul>{selected.risks.map((risk, index) => <li key={index}>{risk}</li>)}</ul></div>}
        {canApprove && reviewable && <p className="rp-muted">{t("This records approval of the quoted plan version. Your integration must separately authorize and execute supplier communications, payment and transport.")}</p>}
        {selected.status === "review" && !reviewable && <p className="rp-muted">{t("Approval requires complete quantities, landed costs and current confirmed supplier quotes.")}</p>}
        <details className="rp-progressive"><summary>{t("Recommendation details")}</summary><ul>{selected.lines.map((line) => <li key={line.id}><strong>{line.productName}</strong> {line.reason} · {t("Stock / inbound")} {quantity(line.available)} / {quantity(line.incoming)} · {t("Demand / safety stock")} {quantity(line.demand)} / {quantity(line.safetyStock)} · {t("Stockout")} {date(line.stockoutOn ?? null)}</li>)}</ul></details>
        </>}
      </div>
    </FormModal>;
}

export function ConversationHistory({ id, kind, productId, batchId }: { id: string; kind: "supplier" | "order"; productId?: string; batchId?: string }) {
  const { t, locale } = useLanguage();
  const { session } = useRetail();
  const stamp = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: session.workspace.timeZone });
  if (!session.actions.includes("viewSupplierConversations")) return <Panel title={t("Supplier conversation")}><Empty title={t("Conversation feed unavailable")} description={t("Prepared messages remain drafts until someone sends them through an authorized channel.")} /></Panel>;
  return <ResourceTable key={JSON.stringify([id, productId, batchId])} resource="supplierConversations" title={t("Supplier conversation")} description={t("Entries reflect delivery and reply records from the connected provider.")} searchable={false} query={{ id, kind, productId, batchId }} pollMs={30_000} rowKey={(row) => row.id} columns={[
    { label: "Time", render: (row) => stamp.format(new Date(row.at)) },
    { label: "Participant", render: (row) => row.participant },
    { label: "State", render: (row) => <Tag tone={row.state === "failed" ? "red" : row.state === "sent" || row.state === "received" ? "green" : "neutral"}>{row.state}</Tag> },
    { label: "Message", render: (row) => {
      const alternate = row.translation && matchesLanguage(row.translation.languageTag, locale) ? row.translation : undefined;
      const original = <span className="rp-message-text" translate="no" lang={row.languageTag}>{row.text}</span>;
      return alternate ? <div className="rp-stack">
        <div><small>{t("Translated message")}</small><span className="rp-message-text" lang={alternate.languageTag} translate="no">{alternate.text}</span></div>
        <details><summary>{t("Original message")}</summary>{original}</details>
      </div> : original;
    } },
    { label: "Quote", render: (row) => row.quoteId ?? "—" },
  ]} />;
}

export function ExecutionTimeline({ order }: { order: Order }) {
  const { t, locale } = useLanguage();
  const { session } = useRetail();
  const stamp = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: session.workspace.timeZone });
  const paymentLabels: Record<string, string> = { paid: "Paid", unpaid: "Unpaid", monthly_terms: "Monthly terms", "monthly-terms": "Monthly terms" };
  const payment = order.paymentStatus ? paymentLabels[order.paymentStatus.toLowerCase()] ?? order.paymentStatus : "Not reported";
  return <Panel title={t("Order progress")} description={t("Track approval, supplier confirmation, shipping and inventory synchronization as records arrive.")} action={<LabelStatus value={order.status} />}>
    {order.attention && <p className="rp-source-banner">{order.attention}</p>}
    <dl className="rp-definition">
      <div><dt>{t("Supplier confirmation")}</dt><dd>{order.supplierConfirmation ?? t("Not reported")}</dd></div>
      <div><dt>{t("Status source")}</dt><dd>{order.statusSource ?? t("Not reported")}</dd></div>
      <div><dt>{t("Last updated")}</dt><dd>{order.updatedAt ? stamp.format(new Date(order.updatedAt)) : t("Not reported")}</dd></div>
      <div><dt>{t("Expected arrival")}</dt><dd>{new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(order.expectedOn))}</dd></div>
    </dl>
    {!!order.execution?.length ? <ol className="rp-timeline">{[...order.execution].sort((left, right) => Date.parse(left.at) - Date.parse(right.at)).map((event) =>
      <li key={event.id}><span className="rp-tile"><Glyph name={event.state === "completed" ? "check" : event.state === "failed" ? "alert" : "clock"} size={16} /></span>
        <div><strong>{event.label}</strong><p>{event.description ?? event.reference}</p><small>{stamp.format(new Date(event.at))}</small></div>
        <Tag tone={event.state === "completed" ? "green" : event.state === "failed" ? "red" : "neutral"}>{event.state}</Tag>
      </li>)}</ol> : <Empty title={t("No execution events reported")} description={t("The order’s current status is shown above. Carrier, payment and synchronization events require their own records.")} />}
    <dl className="rp-definition">
      <div><dt>{t("Supplier payment")}</dt><dd>{t(payment)}{order.paymentReference && ` · ${order.paymentReference}`}</dd></div>
      {order.paymentDueOn && <div><dt>{t("Payment due date")}</dt><dd>{new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(order.paymentDueOn))}</dd></div>}
      <div><dt>{t("Shipment")}</dt><dd>{[order.shipmentStatus, order.logisticsProvider, order.shipmentReference].filter(Boolean).join(" · ") || t("Not reported")}</dd></div>
      <div><dt>{t("Inventory synchronization")}</dt><dd>{order.inventorySync ?? t("Not reported")}</dd></div>
    </dl>
  </Panel>;
}
