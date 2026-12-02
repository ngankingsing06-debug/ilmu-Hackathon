"use client";

import { useState, type ReactNode } from "react";
import { recoveryLabels, recoveryScenario, strategyOptions, supplierRecoveryKinds, supplierWindowClosed, type RecoveryAssumptions, type RecoveryCase, type RecoveryStrategy, type SupplierRecoveryKind } from "../../retail/stock-optimization";
import { useRead, useRetail } from "../../retail/live-state";
import { WhatsAppDraftLink } from "./whatsapp-draft";
import { AmountField, RecordPicker } from "./live-controls";
import { useLanguage } from "./i18n";
import { hashRecord, optimizationHref } from "./navigation";
import { ConversationHistory, purchasingHref } from "./procurement";
import { RecoveryMetrics } from "./stock-actions";
import { Table } from "./operations-shared";
import { Empty, Modal, Panel, Tabs, Tag } from "./view";

export type RecoveryProduct = { id: string; name: string; sku: string; price?: number; cost?: number };
export function RecoveryApproval({ recommendation }: { recommendation: NonNullable<RecoveryCase["recommendation"]> }) {
  const { t } = useLanguage();
  const { session, submit, saving } = useRetail();
  if (!session.actions.includes("approveRecoveryPlan") || recommendation.status !== "review") return null;
  return <button type="button" className="rp-btn rp-primary" disabled={saving} onClick={() => {
    void submit("approveRecoveryPlan", { id: recommendation.id, version: recommendation.version }, "Approval recorded.");
  }}>{t("Record owner approval")}</button>;
}
type DraftInput = { kind: SupplierRecoveryKind; productId: string; quantity: number; supplierId: string; batchId?: string };
const status = {
  verified: "Verified conditions", "owner-review": "Owner review required", "awaiting-supplier": "Awaiting supplier",
  "external-condition": "External condition required", unavailable: "Unavailable",
};
const supplierLabels = {
  return: "Draft return inquiry", exchange: "Draft exchange inquiry", refund: "Draft refund inquiry", credit: "Draft credit inquiry",
};

export function OptimizationCase({ record, product, currency, controls, marketing, supplierRecovery, approval, sample = false, showInventory = true, showPurchasing = true, waiting = false, blocked = false, startMarketing = false }: {
  record?: RecoveryCase; product?: RecoveryProduct; currency: string; marketing: ReactNode; supplierRecovery?: ReactNode;
  approval?: ReactNode; controls?: ReactNode; sample?: boolean;
  showInventory?: boolean; showPurchasing?: boolean; waiting?: boolean; blocked?: boolean; startMarketing?: boolean;
}) {
  const { t, locale } = useLanguage();
  const [mode, setMode] = useState<"marketing" | "recovery">(startMarketing ? "marketing" : "recovery");
  const [strategy, setStrategy] = useState<RecoveryStrategy>("regular");
  const [advanced, setAdvanced] = useState(startMarketing);
  const restricted = record?.condition === "expired" || record?.condition === "unsafe";
  const availableMode = restricted || waiting ? "recovery" : mode;
  const options = strategyOptions(record);
  const selectedStrategy = restricted ? "write-off" : options.some((option) => option.strategy === strategy && option.status !== "unavailable") ? strategy : "regular";
  const fmt = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });
  const recommendation = record?.recommendation;
  const closedRecommendation = recommendation?.nextAction?.kind === "supplier-inquiry" && supplierWindowClosed(record?.returnRequestBy);
  const expiry = record?.expiresOn && new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "UTC" }).format(new Date(record.expiresOn));
  if (blocked) return <><Panel title={t("Stock under review")}><Empty title={t("Batch condition unavailable")}
    description={t("Open the inventory batch to verify quantity and condition before comparing options.")} />
    {showInventory && <a className="rp-inline-link" href="#inventory/batches">{t("Check batch dates")}</a>}</Panel>{controls}</>;
  return <>
    {!waiting && (!startMarketing || record) && <Panel title={t("Recommended stock action")} action={<Tag tone="blue">{t(sample ? "Sample analytics" : recommendation?.source === "ai" ? "AI recommendation" : recommendation ? "Calculated recommendation" : "Status unavailable")}</Tag>}>
      {closedRecommendation && !restricted ? <Empty title={t("Supplier recovery")} description={t("The recorded supplier return window has closed.")} />
        : recommendation ? <div className="rp-stack">
        <div><Tag>{t(recommendation.status === "review" ? "Ready for review" : recommendation.status)}</Tag>
          <h3>{t(restricted ? "Stock write-off" : recommendation.title)}</h3>
          <p>{t(restricted ? "Use the inventory record to confirm disposal for this batch." : recommendation.reason)}</p></div>
        {product && <strong translate="no">{[product.name, product.sku, record?.batchCode].filter(Boolean).join(" · ")}</strong>}
        <RecoveryMetrics recommendation={restricted ? { ...recommendation, estimated: undefined } : recommendation} currency={currency} />
        {recommendation.risks?.map((risk, index) => <p key={index}>{t(risk)}</p>)}
        {approval}
        {sample && !restricted && recommendation.title === "Prioritize earliest expiry (FEFO)" && record?.batchId &&
          <div><a className="rp-btn rp-primary" href={hashRecord("inventory", `batch:${record.batchId}`)}>{t("Review batch for priority sale")}</a>
            <p className="rp-muted">{t("Use this batch first at its current price. Sample sales already allocate stock by earliest expiry.")}</p></div>}
        {restricted && record?.batchId && showInventory && <a className="rp-btn rp-primary" href={hashRecord("inventory", `batch:${record.batchId}`)}>{t("Review write-off batches")}</a>}
        {!restricted && (recommendation.evidence?.length || recommendation.alternatives?.length) ? <details><summary>{t("Recommendation details")}</summary>
          {recommendation.evidence?.map((item, index) => <p key={index}>{t(item)}</p>)}
          {recommendation.alternatives?.map((item, index) => <p key={index}><strong>{t(item.label)} · {money.format(item.contribution)}</strong> {t(item.reason)}</p>)}
        </details> : null}
      </div> : restricted ? <div className="rp-stack"><h3>{t("Stock write-off")}</h3>
        <p>{t("Use the inventory record to confirm disposal for this batch.")}</p>
        {product?.cost !== undefined && record && <p>{t("Potential write-off")} · {money.format(product.cost * record.available)}</p>}
        {record?.batchId && showInventory && <a className="rp-btn rp-primary" href={hashRecord("inventory", `batch:${record.batchId}`)}>{t("Review write-off batches")}</a>}
      </div> : <Empty title={t("No recommendation ready")} description={t("A recommendation requires reliable stock, forecast or supplier evidence.")} />}
    </Panel>}
    {record && <section className="rp-recovery-case" aria-label={t("Stock under review")}>
      <div><Tag tone={restricted ? "red" : "blue"}>{t({ sellable: "Sellable", expired: "Expired", unsafe: "Unsafe", unknown: "Condition unverified" }[record.condition])}</Tag><h2>{product?.name ?? t("Stock under review")}</h2><p translate="no">{[product?.sku, record.batchCode].filter(Boolean).join(" · ")}</p></div>
      <dl><div><dt>{t("Evaluated quantity")}</dt><dd>{fmt.format(record.available)}</dd></div><div><dt>{t("Expiry date")}</dt><dd>{expiry ?? "—"}</dd></div>
        <div><dt>{t("Estimated sales before expiry")}</dt><dd>{record.forecastSellThrough === undefined ? "—" : fmt.format(record.forecastSellThrough)}</dd></div>
        <div><dt>{t("Incoming")}</dt><dd>{record.incoming === undefined ? "—" : fmt.format(record.incoming)}</dd></div></dl>
    </section>}
    {!restricted && !waiting && record?.recommendation?.nextAction?.kind === "supplier-inquiry" && supplierRecovery}
    <details className="rp-panel rp-progressive" open={advanced} onToggle={(event) => setAdvanced(event.currentTarget.open)}>
    <summary>{t("Advanced analysis and simulator")}</summary>
    {controls}
    <Panel title={t("Compare stock recovery options")} description={t("Review the conditions and risks for each option before taking action.")}>
      {waiting ? <p role="status">{t("Loading stock condition…")}</p> : <Table label="Stock recovery options" columns={["Strategy", "Feasibility", "Evidence and conditions", "Action"]}>
        {options.map((item) => <tr key={item.strategy}>
          <th scope="row">{t(recoveryLabels[item.strategy])}</th>
          <td><Tag tone={item.status === "verified" ? "green" : item.status === "unavailable" ? "neutral" : "amber"}>{t(status[item.status])}</Tag></td>
          <td>{t(item.evidence)}{("risk" in item && item.risk) ? <p className="rp-muted">{t(item.risk)}</p> : null}</td>
          <td className="rp-recovery-actions">
            {item.status !== "unavailable" && <button type="button" className="rp-btn rp-outline" onClick={() => {
              setStrategy(item.strategy); setMode("recovery"); window.requestAnimationFrame(() => document.getElementById("financial-impact")?.focus());
            }}>{t("Model impact")}</button>}
            {item.strategy === "write-off" && record?.batchId && showInventory && <a className="rp-inline-link" href={hashRecord("inventory", `batch:${record.batchId}`)}>{t("Review write-off batches")}</a>}
            {item.strategy === "replenishment" && record && showPurchasing && <a className="rp-inline-link" href={purchasingHref("planning", record.productId)}>{t("Plan replenishment")}</a>}
          </td>
        </tr>)}
      </Table>}
    </Panel>
    <div id="financial-impact" tabIndex={-1} className="rp-stack">
      {!restricted && !waiting && <Tabs items={[{ id: "marketing", label: "Marketing strategies" }, { id: "recovery", label: "Stock recovery" }]}
        value={availableMode} onChange={(id) => setMode(id === "recovery" ? "recovery" : "marketing")} />}
      {availableMode === "marketing" ? marketing : waiting ? <Empty title={t("Loading stock condition…")} /> :
        <RecoverySimulator key={JSON.stringify([selectedStrategy, product?.id, record?.batchId])} strategy={selectedStrategy} options={options.filter(({ status }) => status !== "unavailable").map(({ strategy }) => strategy)}
          change={setStrategy} record={record} product={product} currency={currency} />}
    </div>
    {!restricted && !waiting && record?.recommendation?.nextAction?.kind !== "supplier-inquiry" && supplierRecovery}
    </details>
  </>;
}

function RecoverySimulator({ strategy, options, change, record, product, currency }: {
  strategy: RecoveryStrategy; options: RecoveryStrategy[]; change: (value: RecoveryStrategy) => void;
  record?: RecoveryCase; product?: RecoveryProduct; currency: string;
}) {
  const { t, locale } = useLanguage();
  const format = new Intl.NumberFormat(locale, { style: "currency", currency });
  const minorUnits = format.resolvedOptions().maximumFractionDigits ?? 2;
  const step = String(10 ** -minorUnits);
  const number = new Intl.NumberFormat(locale, { maximumFractionDigits: 3 });
  const percent = new Intl.NumberFormat(locale, { style: "percent", maximumFractionDigits: 1 });
  const restricted = record?.condition === "expired" || record?.condition === "unsafe";
  const [inputs, setInputs] = useState<Record<string, string>>(() => ({
    stock: String(record?.available ?? ""), exposed: String(record?.exposed ?? 0), cost: String(product?.cost ?? ""),
    baseSold: String(restricted ? 0 : record?.forecastSellThrough ?? ""), basePrice: String(product?.price ?? ""),
    quantity: strategy === "replenishment" ? "0" : strategy === "write-off" ? String(record?.available ?? "") : "",
    price: String(product?.price ?? ""), cash: "0", credit: "0", retainedValue: "0", transport: "0", expense: "0",
  }));
  const val = (name: string) => inputs[name]?.trim() ? Number(inputs[name]) : NaN;
  const sales = ["regular", "fefo", "bulk"].includes(strategy);
  const cash = strategy === "return" || strategy === "refund";
  const credit = strategy === "return" || strategy === "credit";
  const retention = strategy === "transfer" || strategy === "exchange";
  const values: RecoveryAssumptions = {
    strategy, stock: val("stock"), exposed: val("exposed"), cost: val("cost"), quantity: val("quantity"), price: sales ? val("price") : 0,
    cash: cash ? val("cash") : 0, credit: credit ? val("credit") : 0, retainedValue: retention ? val("retainedValue") : 0,
    transport: val("transport"), expense: val("expense"), minorUnits,
  };
  const baseline = recoveryScenario({ ...values, strategy: "regular", price: restricted ? 0 : val("basePrice"), quantity: restricted ? 0 : val("baseSold"), cash: 0, credit: 0, retainedValue: 0, transport: 0, expense: 0 });
  const proposal = recoveryScenario(values);
  const field = (name: keyof typeof inputs, label: string, inputStep = step, max?: number, readOnly = false) =>
    <label className="rp-field" key={name}>{t(label)}<input type="number" name={name} min={0} step={inputStep} max={max ?? 1e6}
      value={inputs[name] ?? ""} readOnly={readOnly} inputMode="decimal" onChange={(event) => setInputs({ ...inputs, [name]: event.target.value })} /></label>;
  const rows = [
    ["Estimated sales quantity", Number.isFinite(val("baseSold")) ? number.format(val("baseSold")) : "—", sales ? number.format(values.quantity) : "—"],
    ["Estimated revenue", format.format(baseline?.revenue ?? 0), sales ? format.format(proposal?.revenue ?? 0) : "—"],
    ["Cost of goods sold", format.format(baseline?.costOfGoods ?? 0), sales ? format.format(proposal?.costOfGoods ?? 0) : "—"],
    ["Gross profit", format.format(baseline?.profit ?? 0), proposal?.profit === undefined ? "—" : format.format(proposal.profit)],
    ["Gross margin", baseline?.margin === undefined ? "—" : percent.format(baseline.margin), proposal?.margin === undefined ? "—" : percent.format(proposal.margin)],
    ["Assumed cash refund", "—", cash ? format.format(proposal?.cash ?? 0) : "—"],
    ["Assumed supplier credit", "—", credit ? format.format(proposal?.credit ?? 0) : "—"],
    ["Assumed retained value", "—", retention ? format.format(proposal?.retained ?? 0) : "—"],
    ["Execution cost", format.format(0), format.format(proposal?.expenses ?? 0)],
    ["Potential write-off", format.format(baseline?.residualLoss ?? 0), format.format((proposal?.writeOff ?? 0) + (proposal?.residualLoss ?? 0))],
    ["Inventory cost recovery", format.format(baseline?.recovered ?? 0), format.format(proposal?.recovered ?? 0)],
    ["Inventory recovery rate", baseline?.recoveryRate === undefined ? "—" : percent.format(baseline.recoveryRate), proposal?.recoveryRate === undefined ? "—" : percent.format(proposal.recoveryRate)],
    ["Break-even quantity", baseline?.breakEven === undefined ? "—" : number.format(baseline.breakEven), proposal?.breakEven === undefined ? "—" : number.format(proposal.breakEven)],
    ["Remaining inventory", number.format(baseline?.remaining ?? 0), number.format(proposal?.remaining ?? 0)],
    ["Units potentially saved from disposal", number.format(baseline?.wasteAvoided ?? 0), number.format(proposal?.wasteAvoided ?? 0)],
    ["Estimated net contribution", format.format(baseline?.contribution ?? 0), format.format(proposal?.contribution ?? 0)],
  ] as const;

  return <Panel title={t("Financial impact simulator")} description={t("Compare a stock decision against leaving the current plan in place.")} action={<Tag tone="blue">{t("What-if only")}</Tag>}>
    <div className="rp-stack">
      <label className="rp-field">{t("Strategy")}<select value={strategy} onChange={(event) => change(event.target.value as RecoveryStrategy)}>
        {options.map((item) => <option key={item} value={item}>{t(recoveryLabels[item])}</option>)}</select></label>
      <div className="rp-sim-fields">
        <fieldset className="rp-item"><legend>{t("Current stock and baseline")}</legend><div className="rp-fields">
          {field("stock", "Evaluated quantity", ".001", record?.available, !!record)}{field("cost", "Unit cost")}
          {field("exposed", "Units at risk of expiry", ".001", val("stock") || undefined, restricted)}
          {!restricted && <>{field("basePrice", "Regular unit price")}{field("baseSold", "Expected sales at regular price", ".001")}</>}
        </div></fieldset>
        <fieldset className="rp-item"><legend>{t("Proposed stock decision")}</legend><div className="rp-fields">
          {field("quantity", "Units to handle", ".001", val("stock") || undefined, strategy === "replenishment")}
          {sales && field("price", "Proposed unit price")}
          {cash && field("cash", "Assumed cash refund")}
          {credit && field("credit", "Assumed supplier credit")}
          {retention && field("retainedValue", "Assumed retained value")}
          {field("transport", "Transportation cost")}{field("expense", "Additional execution cost")}
        </div></fieldset>
      </div>
      <p className="rp-muted">{t("Values are assumptions. Supplier credit and retained stock value are tracked separately from cash.")}</p>
      {!baseline || !proposal ? <p role="status" className="rp-muted">{t("Enter valid quantities and costs. Sales, exposure and handled units must fit the evaluated stock.")}</p> :
        <div className="rp-scenario-results">
          <div className="rp-source-banner" role="status"><strong>{format.format(proposal.contribution - baseline.contribution)} {t("change in estimated contribution")}</strong></div>
          <div className="rp-table-wrap"><table aria-label={t("Scenario comparison")}><thead><tr><th scope="col">{t("Measure")}</th><th scope="col">{t("No intervention")}</th><th scope="col">{t(recoveryLabels[strategy])}</th></tr></thead>
            <tbody>{rows.map(([label, base, proposed]) => <tr key={label}><th scope="row">{t(label)}</th><td>{base}</td><td>{proposed}</td></tr>)}</tbody></table></div>
        </div>}
    </div>
  </Panel>;
}

export function LiveSupplierRecovery({ product, record }: { product: RecoveryProduct; record?: RecoveryCase }) {
  const { session, submit } = useRetail();
  const { t, locale } = useLanguage();
  const [supplier, setSupplier] = useState(record?.supplierId ?? "");
  const permitted = session.sections.includes("suppliers");
  const profile = useRead("supplier", { id: supplier }, permitted && !!supplier);
  const contact = profile.result.status === "ready" && profile.result.data.id === supplier && profile.result.data.active ? profile.result.data : undefined;
  const deadline = record?.supplierId && record.supplierId === supplier ? record.returnRequestBy : undefined;
  if (!permitted) return null;
  return <>{deadline && <p className="rp-muted">{t("Claim deadline")} · {new Intl.DateTimeFormat(locale, {
    dateStyle: "medium", timeStyle: "short", timeZone: session.workspace.timeZone,
  }).format(new Date(deadline))}</p>}
    <SupplierRecovery product={product} record={record} supplier={supplier} deadline={deadline} phone={contact?.whatsapp ?? contact?.phone}
    supplierPicker={<RecordPicker resource="supplierOptions" name="recovery-supplier" label="Supplier" existing={record?.supplierId ? { id: record.supplierId, label: record.supplierId } : undefined} onPick={setSupplier} />}
    generate={session.actions.includes("draftRecoveryMessage") && session.actions.includes("draftMessage") ? async (data) => (await submit("draftMessage", data))?.text : undefined} />
    {supplier && <ConversationHistory id={supplier} kind="supplier" productId={product.id} batchId={record?.batchId} />}</>;
}

export function SupplierRecovery({ product, record, supplier, supplierPicker, generate, deadline, phone }: {
  product: RecoveryProduct; record?: RecoveryCase; supplier: string; supplierPicker: ReactNode;
  generate?: (data: DraftInput) => Promise<string | undefined>;
  deadline?: string; phone?: string;
}) {
  const { t } = useLanguage();
  const suggested = record?.recommendation?.nextAction;
  const [kind, setKind] = useState<SupplierRecoveryKind>(suggested?.kind === "supplier-inquiry" ? suggested.inquiry ?? "return" : "return");
  const [quantity, setQuantity] = useState(suggested?.kind === "supplier-inquiry" && suggested.quantity !== undefined && suggested.quantity <= (record?.available ?? 0)
    ? suggested.quantity : record?.exposed || (record?.batchId ? record.available : 0));
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [working, setWorking] = useState(false);
  const [feedback, setFeedback] = useState("");
  const windowClosed = () => supplierWindowClosed(deadline);
  const valid = !windowClosed() && !!supplier && quantity >= .001 && quantity <= (record?.available ?? 1e6) &&
    Math.abs(quantity * 1000 - Math.round(quantity * 1000)) < 1e-6;
  function manual() {
    if (windowClosed()) return;
    setFeedback("");
    setDraft(t("Can you confirm whether you would accept a {0} for {1} units of {2} ({3})? Please confirm eligible quantities, charges and handling instructions.", [
      t(recoveryLabels[kind]), quantity, product.name, product.sku,
    ]) + (record?.batchCode ? `\n${t("Batch {0}", [record.batchCode])}` : ""));
    setOpen(true);
  }
  return <Panel title={t("Supplier recovery")} description={t("Prepare an inquiry and review recorded supplier messages before committing to a recovery plan.")}>
    {windowClosed() && <p role="status">{t("The recorded supplier return window has closed.")}</p>}
    <div className="rp-toolbar">
      {supplierPicker}
      <label className="rp-field">{t("Inquiry type")}<select value={kind} onChange={(event) => setKind(event.target.value as SupplierRecoveryKind)}>
        {supplierRecoveryKinds.map((item) => <option key={item} value={item}>{t(recoveryLabels[item])}</option>)}</select></label>
      <label className="rp-field">{t("Quantity")}<input type="number" name="recovery-quantity" min=".001" step=".001" max={record?.available ?? 1e6} value={Number.isFinite(quantity) && quantity > 0 ? quantity : ""} onChange={(event) => setQuantity(event.target.valueAsNumber)} /></label>
      <button type="button" className="rp-btn rp-primary" onClick={manual} disabled={!valid}>{t(supplierLabels[kind])}</button>
      {supplier && <a className="rp-inline-link" href={hashRecord("suppliers", supplier)}>{t("View supplier")}</a>}
      {record?.batchId && <a className="rp-inline-link" href={optimizationHref(product.id, record.batchId)}>{t("Stock under review")}</a>}
    </div>
    {open && <Modal title={t(supplierLabels[kind])} description={t("Editable draft. Review it before using an authorized supplier channel.")} onClose={() => setOpen(false)}>
      <div className="rp-stack">
        <label className="rp-field">{t("Message draft")}<textarea rows={7} value={draft} onChange={(event) => setDraft(event.target.value)} /></label>
        <div className="rp-actions">
          {generate && <button type="button" className="rp-btn rp-outline" disabled={working} onClick={async () => {
            if (windowClosed()) { setFeedback("The recorded supplier return window has closed."); return; }
            setWorking(true);
            try {
              const text = await generate({ kind, quantity, productId: product.id, supplierId: supplier, batchId: record?.batchId });
              if (text) setDraft(text);
              setFeedback(text ? "Draft updated." : "Could not generate a supplier draft.");
            } finally { setWorking(false); }
          }}>{t(working ? "Preparing draft…" : "Prepare assisted draft")}</button>}
          <button type="button" className="rp-btn rp-primary" disabled={!draft.trim()} onClick={async () => {
            try { await navigator.clipboard.writeText(draft); setFeedback("Draft copied."); }
            catch { setFeedback("Copy the message directly from the text field."); }
          }}>{t("Copy draft")}</button>
        </div>
        {!windowClosed() && <WhatsAppDraftLink phone={phone} message={draft} />}
        <p role="status">{t(feedback)}</p>
      </div>
    </Modal>}
  </Panel>;
}
