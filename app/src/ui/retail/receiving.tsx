"use client";

import { useState } from "react";
import type { Commands, ReadResult } from "../../retail/contracts";
import { useRead, useRetail } from "../../retail/live-state";
import { prepareSupplierReturnText } from "../../retail/supplier-draft";
import { useLanguage } from "./i18n";
import { AmountField, FormModal, TextField, numericField, stringField, useDisplay } from "./live-controls";
import { Tag } from "./view";
import { WhatsAppDraftLink } from "./whatsapp-draft";

type Order = ReadResult<"order">;
const scale = (value: number) => Math.round(value * 1000);

export function ReceiveForm({ order, close }: { order: Order; close: () => void }) {
  const { t } = useLanguage();
  const { submit, session } = useRetail();
  const { quantity } = useDisplay();
  const [lots, setLots] = useState<Record<string, number[]>>({});
  const [lotKey, setLotKey] = useState(1);
  const [feedback, setFeedback] = useState("");
  const [draft, setDraft] = useState("");
  const [claimLines, setClaimLines] = useState<{ sku: string; name: string; unit: string; quantity: number; reason: string }[]>([]);
  const [status, setStatus] = useState("");
  const outstanding = order.lines.filter((line) => scale(line.ordered) > scale(line.received));

  function inspect(fields: FormData) {
    return outstanding.flatMap((line) => (lots[line.id] ?? [0]).map((lot) => {
      const key = lot === 0 ? line.id : `${line.id}-lot-${lot}`;
      const arrived = numericField(fields, `quantity-${key}`);
      const damaged = numericField(fields, `damaged-${key}`);
      const rejected = numericField(fields, `rejected-${key}`);
      const pending = numericField(fields, `pending-${key}`);
      return {
        line, arrived, damaged, rejected, pending, accepted: (scale(arrived) - scale(damaged) - scale(rejected) - scale(pending)) / 1000,
        batchCode: stringField(fields, `batch-${key}`), expiresOn: stringField(fields, `expiry-${key}`),
        reason: stringField(fields, `reason-${key}`),
      };
    })).filter((row) => row.arrived || row.damaged || row.rejected || row.pending || row.reason);
  }

  return <FormModal title={t("Receive {0}", [order.id])} description={t("Confirm the delivery against the order. Only accepted goods qualify for sellable stock.")} submitLabel={t("Confirm received quantities")} close={close}
    save={async (fields) => {
      setDraft("");
      setClaimLines([]);
      setStatus("");
      const records = inspect(fields);
      if (!records.length || !records.some((row) => row.arrived > 0)) { setFeedback("Enter at least one received quantity greater than zero."); return false; }
      if (records.some((row) => row.accepted < 0 || row.arrived <= 0)) {
        setFeedback("Damaged, rejected and pending quantities must fit the quantity that arrived."); return false;
      }
      const accepted = new Map<string, number>();
      let requiresReview = false;
      for (const row of records) {
        const used = accepted.get(row.line.id);
        accepted.set(row.line.id, (used ?? 0) + scale(row.accepted));
        const expired = !!row.expiresOn && row.expiresOn < session.workspace.businessDate;
        const exception = row.damaged > 0 || row.rejected > 0 || row.pending > 0 || expired;
        if (expired && row.accepted > 0) { setFeedback("Assign expired goods to damaged, rejected or pending inspection before preparing the review."); return false; }
        if (exception && !row.reason) { setFeedback("Enter a reason for each receiving exception."); return false; }
        requiresReview ||= used !== undefined || exception || !!row.reason;
      }
      if (outstanding.some((line) => (accepted.get(line.id) ?? 0) > scale(line.ordered) - scale(line.received))) {
        setFeedback("Accepted quantities cannot exceed the balance due."); return false;
      }
      if (requiresReview) {
        setFeedback("");
        setDraft([
          t("Receiving review · {0} · {1}", [order.id, order.supplierName]),
          ...records.map((row) => [
            `${row.line.productName} (${row.line.sku})`,
            t("Arrived {0} · Accepted {1} · Damaged {2} · Rejected {3} · Pending {4}", [row.arrived, row.accepted, row.damaged, row.rejected, row.pending]),
            row.line.unit,
            row.batchCode && t("Batch {0}", [row.batchCode]),
            row.expiresOn && t("Expiry date") + " " + row.expiresOn,
            row.reason,
          ].filter(Boolean).join(" · ")),
          ...outstanding.map((line) => t("{0} · {1} {2} still due after acceptance", [line.sku, quantity((scale(line.ordered) - scale(line.received) - (accepted.get(line.id) ?? 0)) / 1000), line.unit])),
        ].join("\n"));
        setClaimLines(records.filter((row) => row.rejected > 0 || row.damaged > 0).map((row) => ({
          sku: row.line.sku, name: row.line.productName, unit: row.line.unit,
          quantity: (scale(row.rejected) + scale(row.damaged)) / 1000, reason: row.reason,
        })));
        return false;
      }
      setFeedback("");
      const lines: Commands["receiveOrder"]["lines"] = records.map((row) => ({
        lineId: row.line.id, quantity: row.accepted, batchCode: row.batchCode || undefined, expiresOn: row.expiresOn || undefined,
      }));
      return !!await submit("receiveOrder", { id: order.id, version: order.version, lines }, "Receipt recorded.");
    }}>
    <div className="rp-stack">
      {feedback && <p role="alert" className="rp-inline-error">{t(feedback)}</p>}
      {outstanding.map((line) => {
        const balance = (scale(line.ordered) - scale(line.received)) / 1000;
        const lineLots = lots[line.id] ?? [0];
        return <fieldset className="rp-item rp-stack" key={line.id} onChange={() => { setDraft(""); setStatus(""); setFeedback(""); }}>
          <legend>{line.productName} · {quantity(balance)} {line.unit} {" " + t("due")}</legend>
          {lineLots.map((lot, index) => {
            const field = lot === 0 ? line.id : `${line.id}-lot-${lot}`;
            return <div className="rp-stack" key={lot}>
              {index > 0 && <strong>{t("Batch {0}", [index + 1])}</strong>}
              <div className="rp-fields">
                <AmountField label="Received now" name={`quantity-${field}`} step=".001" required={false} />
                <TextField label="Batch code" name={`batch-${field}`} required={false} />
                <TextField label="Expiry date" name={`expiry-${field}`} type="date" required={false} />
              </div>
              <details className="rp-progressive"><summary>{t("Receiving exceptions")}</summary>
                <div className="rp-fields">
                  <AmountField label="Damaged quantity" name={`damaged-${field}`} step=".001" required={false} />
                  <AmountField label="Other rejected quantity" name={`rejected-${field}`} step=".001" required={false} />
                  <AmountField label="Pending inspection quantity" name={`pending-${field}`} step=".001" required={false} />
                  <TextField label="Exception reason or evidence reference" name={`reason-${field}`} required={false} />
                </div>
                <p className="rp-muted">{t("Accepted quantity is calculated after subtracting these quantities from what arrived.")}</p>
              </details>
              {index > 0 && <button type="button" className="rp-inline-link" onClick={() => {
                setLots({ ...lots, [line.id]: lineLots.filter((entry) => entry !== lot) }); setDraft(""); setStatus("");
              }}>{t("Remove batch {0}", [index + 1])}</button>}
            </div>;
          })}
          <div><button type="button" className="rp-btn rp-outline" onClick={() => {
            setLots({ ...lots, [line.id]: [...lineLots, lotKey] }); setLotKey(lotKey + 1); setDraft(""); setStatus("");
          }}>{t("Add batch")}</button></div>
        </fieldset>;
      })}
      {draft && <section className="rp-item rp-stack">
        <div><Tag tone="amber">{t("Unposted review")}</Tag><p>{t("The connected receipt command handles one accepted batch per order line. This review has not changed the order or stock.")}</p></div>
        <label className="rp-field">{t("Receiving review draft")}<textarea readOnly rows={6} value={draft} /></label>
        <div><button type="button" className="rp-btn rp-outline" onClick={async () => {
          try { await navigator.clipboard.writeText(draft); setStatus("Draft copied."); }
          catch { setStatus("Copy the message directly from the text field."); }
        }}>{t("Copy draft")}</button></div>
        <p role="status">{t(status)}</p>
      </section>}
      {draft && claimLines.length > 0 && session.sections.includes("suppliers") &&
        <ClaimDraft order={order} lines={claimLines} />}
    </div>
  </FormModal>;
}

function ClaimDraft({ order, lines }: { order: Order; lines: readonly { sku: string; name: string; unit: string; quantity: number; reason: string }[] }) {
  const { t, language } = useLanguage();
  const { session } = useRetail();
  const supplier = useRead("supplier", { id: order.supplierId });
  const [remedy, setRemedy] = useState<"replace" | "refund" | "credit">("replace");
  const [editing, setEditing] = useState<string>();
  const [feedback, setFeedback] = useState("");
  const remedyLabel = { replace: "Supplier exchange", refund: "Supplier refund", credit: "Supplier credit" } as const;
  const verified = supplier.result.status === "ready" && supplier.result.data.id === order.supplierId && supplier.result.data.active ? supplier.result.data : undefined;
  const phone = verified?.whatsapp ?? verified?.phone;
  const original = language === "en" && verified && phone && lines.length === 1 ? prepareSupplierReturnText({
    bakery: session.workspace.name, supplier: { name: verified.name, whatsapp: phone },
    ingredient: `${lines[0]!.name} (${lines[0]!.sku})`, quantity: lines[0]!.quantity, unit: lines[0]!.unit,
    reason: lines[0]!.reason, deliveredOn: session.workspace.businessDate, remedy,
  }) : undefined;
  const message = editing ?? [
    t("Purchase order {0} · {1}", [order.id, order.supplierName]), original ?? [
      ...lines.map((line) => `${line.name} (${line.sku}) · ${line.quantity} ${line.unit} · ${line.reason}`),
      t("Please confirm your terms for this request: {0}.", [t(remedyLabel[remedy])]),
    ].join("\n"),
  ].join("\n\n");
  return <details className="rp-item rp-progressive">
    <summary>{t("Prepare supplier inquiry")}</summary>
    <div className="rp-stack">
      <p>{t("Unsent draft · No supplier claim or refund has been recorded.")}</p>
      <label className="rp-field">{t("Requested remedy")}<select value={remedy} onChange={(event) => {
        setRemedy(event.target.value as typeof remedy); setEditing(undefined); setFeedback("");
      }}>{Object.entries(remedyLabel).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}</select></label>
      <label className="rp-field">{t("Message draft")}<textarea rows={7} value={message} onChange={(event) => { setEditing(event.target.value); setFeedback(""); }} /></label>
      <div><button type="button" className="rp-btn rp-outline" disabled={!message.trim()} onClick={async () => {
        try { await navigator.clipboard.writeText(message); setFeedback("Draft copied."); }
        catch { setFeedback("Copy the message directly from the text field."); }
      }}>{t("Copy draft")}</button></div>
      <WhatsAppDraftLink phone={phone} message={message} />
      <p role="status">{t(feedback)}</p>
    </div>
  </details>;
}
