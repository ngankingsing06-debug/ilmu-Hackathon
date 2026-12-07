"use client";

import { useActionState, useState } from "react";
import { useLanguage } from "../language";
import { translate } from "../locale";
import { rm } from "./format";
import "./trust.css";

/** A message made ready for one Supplier, or the error. */
export type MessageResult = { error: string } | { done: string; values?: Record<string, string | number>; supplierId: number; text: string } | null;
/** What the Owner's Send did: sent, prepared for WhatsApp (`link`), paused, or failed. */
export type SentResult = { status: "sent" | "prepared" | "failed" | "paused"; link: string | null; failure: string | null } | { error: string } | null;
type MessageAction = (previous: MessageResult, form: FormData) => Promise<MessageResult>;
type SendAction = (previous: SentResult, form: FormData) => Promise<SentResult>;

/** The message, then the Owner's Send (screens 46 and 53): nothing goes to the Supplier before that tap. */
export function ReadyMessage({ supplierId, text, send }: { supplierId: number; text: string; send: SendAction }) {
  const [sent, submit, pending] = useActionState(send, null);
  const locale = useLanguage();
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const [words, setWords] = useState(text);
  if (sent && "status" in sent && sent.status !== "failed") {
    return (
      <div className="act-done" role="status">
        <p className="caption">{t(sent.status === "sent" ? "Sent." : sent.status === "paused" ? "Waiting: automatic sending is off." : "Prepared: send it from WhatsApp.")}</p>
        {sent.link && <a className="btn sm" href={sent.link} target="_blank" rel="noreferrer">{t("Send it from WhatsApp ›")}</a>}
      </div>
    );
  }
  return (
    <form action={submit} className="act-form trust-message-form">
      <input type="hidden" name="supplier" value={supplierId} />
      <label className="caption" htmlFor={`message-${supplierId}`}>{t("The message to them")}</label>
      <textarea id={`message-${supplierId}`} name="text" className="field" rows={5} value={words} onChange={(e) => setWords(e.target.value)} />
      <button type="submit" className="btn primary sm" disabled={pending} aria-busy={pending}>{t(pending ? "Sending…" : "Send")}</button>
      {sent && "error" in sent && <p className="merchant-form-error" role="alert">{t(sent.error)}</p>}
      {sent && "status" in sent && sent.status === "failed" && <p className="merchant-form-error" role="alert">{sent.failure ?? t("Not sent")}</p>}
    </form>
  );
}

/** "Read wrong" or "Cancel order" on an order Stockvia placed (screen 46): the tap, then the message to Send. */
export function MessageAct({ action, label, busy, hidden, send, className = "btn sm" }: {
  action: MessageAction; label: string; busy: string; hidden: Record<string, string | number>; send: SendAction; className?: string;
}) {
  const [result, submit, pending] = useActionState(action, null);
  const locale = useLanguage();
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  if (result && "text" in result) {
    return (
      <div className="trust-ready-message">
        <p className="caption" role="status">{t(result.done, result.values)}</p>
        <ReadyMessage supplierId={result.supplierId} text={result.text} send={send} />
      </div>
    );
  }
  return (
    <form action={submit} className="act-form">
      {Object.entries(hidden).map(([name, value]) => <input key={name} type="hidden" name={name} value={value} />)}
      <button type="submit" className={className} disabled={pending} aria-busy={pending}>{t(pending ? busy : label)}</button>
      {result && "error" in result && <p className="merchant-form-error" role="alert">{t(result.error)}</p>}
    </form>
  );
}

export interface DeliveryLineView {
  ingredientId: number;
  item: string;
  unit: string;
  orderedQuantity: number;
  arrivedQuantity: number;
  ordered: number;
  written: number | null;
  delivered: number | null;
  verdict: "matched" | "read_wrong" | "changed" | null;
}
export type CheckResult = { error: string } | { done: string; values?: Record<string, string | number>; message: { supplierId: number; text: string } | null } | null;
type CheckAction = (previous: CheckResult, form: FormData) => Promise<CheckResult>;

const same = (a: number | null, b: number | null) => a !== null && b !== null && Math.abs(a - b) < 0.005;
/** The same pre-selection as the backend's rule (trust-ladder deliveryVerdict): shown as the Owner types; the backend decides. */
function preselect(written: number | null, ordered: number, delivered: number | null, orderedQuantity: number, arrived: number): "matched" | "read_wrong" | "changed" | null {
  if (delivered === null) return null;
  const short = arrived < orderedQuantity - 1e-9;
  if (same(delivered, ordered)) return short ? "changed" : "matched";
  if (same(delivered, written) && !same(written, ordered)) return "read_wrong";
  if (same(ordered, written) && !same(written, delivered)) return "changed";
  return null;
}
const numberOf = (raw: string) => (raw.trim() === "" ? null : Number(raw.replace(",", ".").replace(/^RM\s*/i, "")));

/**
 * Screen 53: per line the order, their words (W) and the delivery note (D) side by side; the outcome pre-selected,
 * the Owner confirms. W starts as what Stockvia read from their words (or the reading the order was placed on) and
 * the Owner may correct it (review r2, 4). `counts`: an order Stockvia placed by itself, where a match is one more
 * reading right; an order the Owner said Yes to adds nothing (review r2, 11).
 */
export function DeliveryCheckForm({ orderId, supplier, lines, counts, action, send }: { orderId: number; supplier: string; lines: DeliveryLineView[]; counts: boolean; action: CheckAction; send: SendAction }) {
  const [result, submit, pending] = useActionState(action, null);
  const locale = useLanguage();
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  // D starts as the delivery note's price read at booking-in; without one it is empty for the Owner to type, never R.
  const [delivered, setDelivered] = useState<Record<number, string>>(() => Object.fromEntries(lines.map((l) => [l.ingredientId, l.delivered === null ? "" : l.delivered.toFixed(2)])));
  const [written, setWritten] = useState<Record<number, string>>(() => Object.fromEntries(lines.map((l) => [l.ingredientId, l.written === null ? "" : l.written.toFixed(2)])));
  const [arrived, setArrived] = useState<Record<number, string>>(() => Object.fromEntries(lines.map((l) => [l.ingredientId, String(l.arrivedQuantity)])));
  const [chosen, setChosen] = useState<Record<number, string>>({});
  if (result && "message" in result) {
    return (
      <div className="trust-ready-message">
        <p className="caption" role="status">{t(result.done, result.values)}</p>
        {result.message && <ReadyMessage supplierId={result.message.supplierId} text={result.message.text} send={send} />}
      </div>
    );
  }
  return (
    <form action={submit} className="trust-check">
      <input type="hidden" name="order" value={orderId} />
      {lines.map((l) => {
        const d = numberOf(delivered[l.ingredientId] ?? "");
        const w = numberOf(written[l.ingredientId] ?? "");
        const a = Number(arrived[l.ingredientId] ?? l.arrivedQuantity);
        const wNow = w !== null && Number.isFinite(w) ? w : null;
        const suggested = preselect(wNow, l.ordered, d !== null && Number.isFinite(d) ? d : null, l.orderedQuantity, Number.isFinite(a) ? a : l.orderedQuantity);
        const pick = chosen[l.ingredientId] ?? (suggested === "matched" ? "matched" : suggested ?? "");
        const differs = suggested !== "matched";
        const typedYet = d !== null && Number.isFinite(d);
        return (
          <fieldset key={l.ingredientId} className={`card ${typedYet && differs ? "amber" : "white"} trust-check-line`}>
            <legend className="trust-line-head"><b>{l.item}</b><span className="caption num">{t("{count} ordered", { count: l.orderedQuantity })}</span></legend>
            <input type="hidden" name="line" value={l.ingredientId} />
            <div className="trust-compare">
              <label>
                <span className="trust-compare-head">{t("{supplier} wrote (RM)", { supplier })}</span>
                <input className="field num" name={`written-${l.ingredientId}`} inputMode="decimal" placeholder={t("no price found")} value={written[l.ingredientId] ?? ""} onChange={(e) => setWritten((x) => ({ ...x, [l.ingredientId]: e.target.value }))} />
              </label>
              <label>
                <span className="trust-compare-head">{t("Delivery note price (RM)")}</span>
                <input className="field num" name={`delivered-${l.ingredientId}`} inputMode="decimal" value={delivered[l.ingredientId] ?? ""} onChange={(e) => setDelivered((x) => ({ ...x, [l.ingredientId]: e.target.value }))} />
              </label>
            </div>
            <div className="trust-ordered">
              <p className="caption">{t("Ordered at {price} (Stockvia's reading).", { price: rm(l.ordered) })}</p>
              <label className="trust-came">
                <span className="caption">{t("How many came")}</span>
                <input className="field num" name={`arrived-${l.ingredientId}`} inputMode="decimal" value={arrived[l.ingredientId] ?? ""} onChange={(e) => setArrived((x) => ({ ...x, [l.ingredientId]: e.target.value }))} />
              </label>
            </div>
            {!typedYet ? (
              <p className="caption">{t("Type the price on the delivery note.")}</p>
            ) : differs ? (
              <div className="trust-verdicts">
                <p className="trust-verdict-why">{suggested === "read_wrong" ? t("The note matches what {supplier} wrote, so Stockvia read it wrong:", { supplier })
                  : suggested === "changed" ? t("The order matches what {supplier} wrote, so {supplier} changed it or sent less:", { supplier })
                  : t("The note differs from the order: choose what happened.")}</p>
                <label className={`trust-verdict${pick === "read_wrong" ? " on" : ""}`}><input type="radio" name={`verdict-${l.ingredientId}`} value="read_wrong" checked={pick === "read_wrong"} onChange={() => setChosen((x) => ({ ...x, [l.ingredientId]: "read_wrong" }))} /> {t("Stockvia read it wrong · {supplier} back to 0", { supplier })}</label>
                <label className={`trust-verdict${pick === "changed" ? " on" : ""}`}><input type="radio" name={`verdict-${l.ingredientId}`} value="changed" checked={pick === "changed"} onChange={() => setChosen((x) => ({ ...x, [l.ingredientId]: "changed" }))} /> {t("{supplier} changed it or sent less · keeps count", { supplier })}</label>
              </div>
            ) : (
              <p className="caption trust-matched">{t(wNow === null ? "Matches the order. Stockvia found no price for it in their words."
                : counts ? "Matches the order and what they wrote: one more reading right." : "Matches the order and what they wrote.")} <input type="hidden" name={`verdict-${l.ingredientId}`} value="matched" /></p>
            )}
          </fieldset>
        );
      })}
      <p className="caption">{t("Owner only: Staff count what came on Receive and never see prices. The price comes from the delivery note.")}</p>
      <button type="submit" className="btn primary" disabled={pending} aria-busy={pending}>{t(pending ? "Saving…" : "Confirm the check")}</button>
      {result && "error" in result && <p className="merchant-form-error" role="alert">{t(result.error)}</p>}
    </form>
  );
}
