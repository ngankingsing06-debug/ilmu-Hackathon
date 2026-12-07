"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { MyOrder } from "../../packages/customer-shop/index";
import { explainShop, translate, type Locale } from "../locale";
import { arrivesWords, serviceName } from "./delivery-options";
import { rm, timeOf } from "./format";
import { orderSteps } from "./order-steps";

type T = (text: string, values?: Record<string, string | number>) => string;

/**
 * "Checking payment…" (pic/stockvia-shop-3-real-week.png, 11): back from HitPay's page. Nothing here reads the
 * status HitPay put in the address: the page asks the shop's server, which asks HitPay's API and marks the order
 * paid only through its checks. It asks again every 10 seconds for 3 minutes, then offers a button.
 */
export function CheckingPayment({ locale, token, nonce, sandbox, onPaid }: { locale: Locale; token: string | null; nonce: string; sandbox: boolean; onPaid: () => void }) {
  const t: T = (text, values) => translate(locale, text, values);
  const [state, setState] = useState<"checking" | "paid" | "slow">("checking");
  const [round, setRound] = useState(0);
  const paidRef = useRef(onPaid);
  paidRef.current = onPaid;

  useEffect(() => {
    let stop = false;
    let tries = 0;
    async function ask() {
      if (stop) return;
      tries += 1;
      try {
        const response = await fetch("/api/shop/pay", {
          method: "POST",
          headers: { "content-type": "application/json", ...(token ? { "x-order-token": token } : { "x-return-nonce": nonce }) },
          body: JSON.stringify({ action: "check" }),
        });
        const body = (await response.json().catch(() => ({}))) as { state?: string };
        if (body.state === "paid") {
          setState("paid");
          paidRef.current();
          return;
        }
      } catch {
        // Offline for a moment: the next round asks again.
      }
      if (tries >= 18) return setState("slow");
      setTimeout(() => void ask(), 10_000);
    }
    void ask();
    return () => {
      stop = true;
    };
  }, [token, nonce, round]);

  if (state === "paid" && !token) {
    return (
      <section className="shop-card gold" role="status">
        <p className="shop-price big">{t("Paid ✓")}</p>
        <p className="shop-note">{t("Your order number is in HitPay's receipt email. Open the shop on the phone you ordered with to follow it.")}</p>
      </section>
    );
  }
  if (state === "paid") return null;
  return (
    <section className="shop-card" role="status" aria-live="polite">
      {state === "checking" && <div className="shop-spin" aria-hidden="true" />}
      <p className="shop-price big">{t(state === "checking" ? "Checking payment…" : "Still checking payment")}</p>
      <p className="shop-note">{t("We're asking HitPay directly. This page updates by itself; you don't need to send a screenshot.")}</p>
      {state === "slow" && <button type="button" className="shop-btn line" onClick={() => { setState("checking"); setRound((n) => n + 1); }}>{t("Check again")}</button>}
      {sandbox && <p className="shop-note">{t("Demo: payment uses HitPay's test card. The real shop uses DuitNow QR and FPX.")}</p>}
    </section>
  );
}

/** My order for an order paid online (pic/stockvia-shop-1-customer.png, 4): paid, packing, on its way, delivered. */
export function OnlineOrderView({ locale, order: o, token, checking }: { locale: Locale; order: MyOrder; token: string; checking: boolean }) {
  const t: T = (text, values) => translate(locale, text, values);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const now = new Date();
  const d = o.delivery;
  const waiting = o.status === "awaiting_payment";
  const paid = o.paidAt !== null && o.status !== "cancelled";
  const sent = o.status === "handed_over";
  const byRider = d?.kind === "lalamove";

  async function payNow() {
    setBusy(true);
    setProblem(null);
    try {
      const response = await fetch("/api/shop/pay", { method: "POST", headers: { "content-type": "application/json", "x-order-token": token }, body: JSON.stringify({ action: "pay" }) });
      const body = (await response.json()) as { url?: string; reason?: string };
      if (body.url) return window.location.assign(body.url);
      setProblem(body.reason ?? "This order is not waiting for payment.");
    } catch {
      setProblem("Could not reach the shop's server. Try again.");
    }
    setBusy(false);
  }

  async function cancel() {
    if (busy || !window.confirm(t("Cancel this order? The items go back on the shelf."))) return;
    setBusy(true);
    try {
      await fetch("/api/shop/order", { method: "POST", headers: { "x-order-token": token, "content-type": "application/json" }, body: JSON.stringify({ action: "cancel" }) });
      window.location.reload();
    } catch {
      setProblem("Could not reach the shop's server. Try again.");
      setBusy(false);
    }
  }

  const headline = o.status === "refunded" ? "Refunded"
    : o.status === "cancelled" ? (o.reason === "unpaid" ? "Not paid in time: released" : "Cancelled")
    : waiting ? "Waiting for payment"
    : sent ? (byRider ? "Rider on the way" : "With the courier")
    : "Paid ✓";

  // The ticked steps come from the order's real status (ui/shop/order-steps.ts); here only their details.
  const detail = (key: string): string =>
    key === "placed" ? timeOf(o.placedAt, locale)
    : key === "paid" ? (o.paidAt ? timeOf(o.paidAt, locale) : "")
    : key === "packing" ? (o.packedAt ? timeOf(o.packedAt, locale) : t(o.lines.length === 1 ? "Staff are packing {count} item" : "Staff are packing {count} items", { count: o.lines.reduce((n, l) => n + l.quantity, 0) }))
    : key === "sent" ? (o.tracking ? t("Tracking number {number}", { number: o.tracking }) : o.riderLink ? "" : t(byRider ? "The tracking link appears here" : "The tracking number appears here"))
    : key === "delivered" ? (d ? arrivesWords(d.arrives, locale, now) : "")
    : "";
  const steps = orderSteps(o);

  return (
    <>
      {!checking && (
        <section className={`shop-card ${o.status === "cancelled" ? "notice" : "gold"}`} aria-live="polite">
          <p className="shop-note">{t("Order number")}</p>
          <p className="shop-number">{o.orderNumber}</p>
          <p className="shop-price big">{t(headline)}</p>
          {paid && o.paidAt && <p className="strong">{t("{amount} confirmed by HitPay, {time}", { amount: rm(o.total), time: timeOf(o.paidAt, locale) })}</p>}
          {waiting && <p className="strong">{t("Your items stay held until {time}, then go back on the shelf.", { time: timeOf(o.holdUntil, locale) })}</p>}
          {/* Paid after the order was closed (review r2 R2-5): the money comes back, said plainly. */}
          {o.status === "cancelled" && o.refundDue !== null && <p className="shop-note">{t("Your payment of {amount} came in after this order was closed. The shop will refund it the way you paid, and it shows here once done.", { amount: rm(o.refundDue) })}</p>}
          {o.status === "cancelled" && o.reason === "unpaid" && o.refundDue === null && <p className="shop-note">{t("HitPay did not confirm a payment in 30 minutes, so the items went back on the shelf. Nothing was charged. You can order again.")}</p>}
          <p className="shop-note">{t("Order number {order}: keep it. You don't need to send a screenshot.", { order: o.orderNumber })}</p>
        </section>
      )}

      {o.refund && (
        <section className="shop-card notice" role="status">
          <p className="strong">{t("Refunded {amount}", { amount: rm(o.refund.amount) })}</p>
          <p className="shop-note">{t(o.refund.way === "bank_transfer" ? "Sent by bank transfer to the DuitNow number of this order." : "Refunded through HitPay to how you paid. It can take a few working days to show.")}</p>
          {o.shortNote && <p className="shop-note">{t("{item} is short", { item: o.shortNote })}</p>}
        </section>
      )}

      {paid && (
        <section className="shop-card">
          <ol className="shop-timeline">
            {steps.map((s) => (
              <li key={s.key} className={s.done ? "done" : undefined}>
                <span className="step">{t(s.label)}</span>
                {detail(s.key) && <span className="shop-note" style={{ display: "block" }}>{detail(s.key)}</span>}
                {s.key === "sent" && byRider && o.riderLink && <a className="shop-link" style={{ display: "block" }} href={o.riderLink} target="_blank" rel="noreferrer">{t("Follow the rider")}</a>}
              </li>
            ))}
          </ol>
        </section>
      )}

      <section className="shop-card">
        {o.lines.map((l, i) => (
          <div key={i} className="shop-row"><span>{l.name} × {l.quantity}</span><span className="shop-price">{rm(l.lineTotal)}</span></div>
        ))}
        {o.saving > 0 && <div className="shop-row"><span>{t("Set saving")}</span><span className="shop-price">−{rm(o.saving)}</span></div>}
        {d && <div className="shop-row"><span>{serviceName(d, t)}{d.chilled ? ` · ${t("insulated bag")}` : ""}</span><span className="shop-price">{rm(o.deliveryFee)}</span></div>}
        <div className="shop-row" style={{ borderTop: "1px solid var(--cust-line)", paddingTop: 8 }}>
          <span className="strong">{t("Total")}</span>
          <span className="shop-price">{rm(o.total)}</span>
        </div>
      </section>

      {waiting && (
        <p className="shop-card dashed">
          {t("Closed the payment page without paying? Your items stay held until {time}, then go back on the shelf.", { time: timeOf(o.holdUntil, locale) })}
        </p>
      )}
      <p className="shop-card dashed">{t("Keep this link to check your order. It shows no address or phone number. If an item turns out short, the shop refunds you and tells you here.")}</p>
      {problem && <p className="shop-error" role="alert">{explainShop(locale, problem)}</p>}
      {waiting && <button type="button" className="shop-btn" onClick={payNow} disabled={busy}>{t("Pay now")}</button>}
      {waiting && <button type="button" className="shop-btn line" onClick={cancel} disabled={busy}>{t("Cancel this order")}</button>}
      {!waiting && <Link href="/shop" className="shop-btn line">{t("Go to the shop")}</Link>}
    </>
  );
}
