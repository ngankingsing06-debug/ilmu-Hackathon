"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { MyOrder } from "../../packages/customer-shop/index";
import { explainShop, translate, type Locale } from "../locale";
import { ORDER_KEY } from "./checkout";
import { clockOf, dayOf, rm, timeOf } from "./format";
import { CheckingPayment, OnlineOrderView } from "./my-order-online";
import { OrderAlerts } from "./order-alerts";
import { orderSteps, type Step } from "./order-steps";

const HEADLINE_WORDS = {
  reserved: "Reserved ✓", onTheWay: "On the way", collected: "Collected ✓", delivered: "Delivered ✓", notHome: "Nobody was home",
  noShow: "Not collected: released", byShop: "Cancelled by the shop", cancelled: "Cancelled",
  paidOnline: "Paid online ✓", unpaid: "Not paid in time: released", refunded: "Refunded",
} as const;

type State = { kind: "loading" } | { kind: "none" } | { kind: "unknown" } | { kind: "order"; order: MyOrder };

/**
 * My order (pic/stockvia-shop-3-real-week.png, 10). The order's private token sits after `#` in the link, so
 * the browser never sends it in an address; this script sends it in a header. The page shows the order
 * number in large type, the pickup code, the status as a read-only timeline and the items: never the
 * address or the phone.
 */
export function MyOrderView({ locale, address, sandbox = false, alertsKey = null }: { locale: Locale; address: string; sandbox?: boolean; alertsKey?: string | null }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const [state, setState] = useState<State>({ kind: "loading" });
  const [token, setToken] = useState("");
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Back from HitPay's page (ticket 12): `?paid=<nonce>` (never the order's token, never trusted as a status).
  const [returning, setReturning] = useState<string | null>(null);

  const load = useCallback(async (value: string) => {
    try {
      const response = await fetch("/api/shop/order", { headers: { "x-order-token": value }, cache: "no-store" });
      if (response.status === 404) {
        // Not an order: forget it on this phone, or every visit would open the same dead end (review r2 R2-2).
        try {
          if (localStorage.getItem(ORDER_KEY) === value) localStorage.removeItem(ORDER_KEY);
        } catch {
          // No storage: nothing kept.
        }
        return setState({ kind: "unknown" });
      }
      if (response.ok) setState({ kind: "order", order: (await response.json()) as MyOrder });
    } catch {
      // Offline for a moment: keep what is shown; the next round tries again.
    }
  }, []);

  useEffect(() => {
    const nonce = new URLSearchParams(window.location.search).get("paid");
    if (nonce && /^[A-Za-z0-9_-]{20,64}$/.test(nonce)) setReturning(nonce);
    let value = window.location.hash.slice(1);
    try {
      if (value) localStorage.setItem(ORDER_KEY, value);
      else value = localStorage.getItem(ORDER_KEY) ?? "";
    } catch {
      // No storage: only the link's own token.
    }
    if (!value) return setState({ kind: "none" });
    setToken(value);
    void load(value);
    const timer = setInterval(() => void load(value), 30_000);
    return () => clearInterval(timer);
  }, [load]);

  async function cancel() {
    if (busy || !window.confirm(t("Cancel this order? The items go back on the shelf."))) return;
    setBusy(true);
    setProblem(null);
    try {
      const response = await fetch("/api/shop/order", { method: "POST", headers: { "x-order-token": token, "content-type": "application/json" }, body: JSON.stringify({ action: "cancel" }) });
      const body = (await response.json()) as MyOrder | { reason: string };
      if (response.ok) setState({ kind: "order", order: body as MyOrder });
      else setProblem((body as { reason: string }).reason);
    } catch {
      setProblem("Could not reach the shop's server. Try again.");
    }
    setBusy(false);
  }

  /** A pasted order link (or the token alone): kept on this phone only once the shop knows the order (review r2 R2-2). */
  const openPasted = async (value: FormDataEntryValue | null) => {
    const text = String(value ?? "").trim();
    const pasted = text.includes("#") ? text.slice(text.lastIndexOf("#") + 1) : text;
    if (!/^[A-Za-z0-9_-]{43}$/.test(pasted)) return setProblem("This link does not open an order");
    setProblem(null);
    try {
      const response = await fetch("/api/shop/order", { headers: { "x-order-token": pasted }, cache: "no-store" });
      if (!response.ok) return setProblem(response.status === 404 ? "This link does not open an order" : "Could not reach the shop's server. Try again.");
      const order = (await response.json()) as MyOrder;
      try {
        localStorage.setItem(ORDER_KEY, pasted);
      } catch {
        // No storage: shown for now only.
      }
      setToken(pasted);
      setState({ kind: "order", order });
    } catch {
      setProblem("Could not reach the shop's server. Try again.");
    }
  };
  const pasteForm = (
    <>
      {/* The shop added to an iPhone's home screen starts with empty storage: the order link can be pasted here (review r1 I-7). */}
      <form className="shop-paste" style={{ display: "flex", flexDirection: "column", gap: 8, margin: "8px 0" }} onSubmit={(e) => { e.preventDefault(); void openPasted(new FormData(e.currentTarget).get("link")); }}>
        <label className="shop-field">{t("Have your order link? Paste it here")}<input name="link" inputMode="url" autoComplete="off" /></label>
        <button type="submit" className="shop-btn line sm">{t("Open my order")}</button>
      </form>
      {problem && <p className="shop-error" role="alert">{explainShop(locale, problem)}</p>}
      <Link href="/shop" className="shop-btn line">{t("Go to the shop")}</Link>
    </>
  );

  const paidNow = () => {
    setReturning(null);
    try {
      window.history.replaceState(null, "", `/shop/order${window.location.hash}`);
    } catch {
      // Only the address bar: the order is shown either way.
    }
    if (token) void load(token);
  };
  if (state.kind === "loading") return <p className="shop-note" role="status">{t("Looking up your order…")}</p>;
  if (state.kind === "none" && returning) return <CheckingPayment locale={locale} token={null} nonce={returning} sandbox={sandbox} onPaid={() => undefined} />;
  // Delivery, and a pickup still waiting for its online payment (Q57): the online-payment view, with Pay now.
  if (state.kind === "order" && (state.order.kind === "delivery" || (state.order.kind === "pickup" && state.order.status === "awaiting_payment"))) {
    const paying = returning !== null && state.order.status === "awaiting_payment";
    return (
      <>
        {paying && <CheckingPayment locale={locale} token={token} nonce={returning!} sandbox={sandbox} onPaid={paidNow} />}
        <OnlineOrderView locale={locale} order={state.order} token={token} checking={paying} />
        {(state.order.status === "paid" || (state.order.status === "packed" && !state.order.tracking && !state.order.riderLink)) && <OrderAlerts locale={locale} token={token} publicKey={alertsKey} when="on_the_way" />}
      </>
    );
  }
  if (state.kind === "none") {
    return (
      <div className="shop-card">
        <p className="strong">{t("No order on this phone yet")}</p>
        <p className="shop-note">{t("After you reserve, your order page opens here. If you lost the link, give your order number at the counter.")}</p>
        {pasteForm}
      </div>
    );
  }
  if (state.kind === "unknown") {
    return (
      <div className="shop-card notice">
        <p className="strong" role="alert">{t("This link does not open an order")}</p>
        <p className="shop-note">{t("Check that the whole link was copied. If you lost it, give your order number at the counter.")}</p>
        {pasteForm}
      </div>
    );
  }

  const o = state.order;
  const now = new Date();
  const pickup = o.kind === "pickup";
  const waiting = o.status === "awaiting_payment_at_pickup" || o.status === "awaiting_payment_at_door";
  // A pickup paid online before pickup (Q57): held for the customer, nothing to pay at the counter.
  const prepaid = pickup && o.paidOnline && o.status === "paid";
  const done = o.status === "picked_up" || o.status === "handed_over";
  const slot = o.slot ? `${dayOf(o.slot.date, now, locale)} · ${clockOf(o.slot.starts, locale)}–${clockOf(o.slot.ends, locale)}` : "";
  const by = `${timeOf(o.holdUntil, locale)} ${dayOf(o.holdUntil, now, locale)}`;
  const headline =
    o.status === "cancelled" ? (o.reason === "no_show" ? HEADLINE_WORDS.noShow : o.reason === "shop" ? HEADLINE_WORDS.byShop : o.reason === "unpaid" ? HEADLINE_WORDS.unpaid : HEADLINE_WORDS.cancelled)
    : o.status === "refunded" ? HEADLINE_WORDS.refunded
    : prepaid ? HEADLINE_WORDS.paidOnline
    : o.status === "not_home" ? HEADLINE_WORDS.notHome
    : done ? (pickup ? HEADLINE_WORDS.collected : HEADLINE_WORDS.delivered)
    : o.status === "on_run" ? HEADLINE_WORDS.onTheWay
    : HEADLINE_WORDS.reserved;

  // The ticked steps come from the order's real status (ui/shop/order-steps.ts); here only their times and details.
  const detail = (s: Step): string => {
    if (s.key === "placed") return `${dayOf(o.placedAt, now, locale)} ${timeOf(o.placedAt, locale)} · ${t("held in our count")}`;
    if (s.key === "ready") return o.setAsideAt ? `${timeOf(o.setAsideAt, locale)}${o.setAsideBy ? ` · ${t("by {name}", { name: o.setAsideBy })}` : ""}` : t("Staff put your items aside when they see the order");
    if (s.key === "pickedUp") return s.at ? timeOf(s.at, locale) : o.paidOnline ? t("By {time}", { time: by }) : t("By {time} · pay {amount} at the counter", { time: by, amount: rm(o.total) });
    if (s.key === "paid") return o.paidAt ? timeOf(o.paidAt, locale) : "";
    if (s.key === "call") return o.calledAt ? timeOf(o.calledAt, locale) : t("One short call before the first delivery");
    if (s.key === "onTheWay") return o.outAt ? timeOf(o.outAt, locale) : slot;
    return s.at ? timeOf(s.at, locale) : "";
  };
  const steps = orderSteps(o);

  return (
    <>
      <section aria-live="polite">
        <p className="shop-price big">{t("Order {order}", { order: o.orderNumber })}</p>
        <p className="shop-note">
          {t(pickup ? "Pickup" : "Shop delivery")} · {t(headline)}
          {waiting && <> · {t(pickup ? "pay {amount} at the counter" : "pay {amount} at the door", { amount: rm(o.total) })}</>}
          {done && <> · {t("paid {amount}", { amount: rm(o.total) })}</>}
        </p>
      </section>
      {(waiting || prepaid || o.status === "on_run") && (
        <section className="shop-code-card" aria-label={t(pickup ? "Pickup code" : "Code to tell the driver")}>
          <p className="shop-note">{t(pickup ? "Pickup code" : "Code to tell the driver")}</p>
          <p className="shop-code">{o.pickupCode}</p>
          <p className="shop-note">
            {pickup
              ? t(o.setAsideAt ? "Set aside for you ✓ · show it at the counter · held until {time}" : "Show it at the counter · held until {time}", { time: by })
              : t("Delivery {slot} · pay {amount} at the door", { slot, amount: rm(o.total) })}
          </p>
          {pickup && address && <p className="shop-note">{address}</p>}
        </section>
      )}
      {/* A prepaid pickup refunded in whole or in part (review r1 I-4): how much, and how it comes back. */}
      {o.refund && pickup && !(o.status === "cancelled" && o.reason === "no_show") && (
        <section className="shop-card notice" role="status">
          <p className="strong">{t("Refunded {amount}", { amount: rm(o.refund.amount) })}</p>
          <p className="shop-note">{t(o.refund.way === "bank_transfer" ? "Sent by bank transfer to the DuitNow number of this order." : "Refunded through HitPay to how you paid. It can take a few working days to show.")}</p>
        </section>
      )}
      {(o.status === "cancelled" || o.status === "not_home") && (
        <section className="shop-card notice" role="status">
          <p className="strong">{t(headline)}</p>
          {/* Prepaid and not collected: what was refunded and what is still to come (review r2 R2-3). */}
          {o.status === "cancelled" && o.reason === "no_show" && o.paidOnline && <p className="shop-note">{o.refund && o.refundDue
            ? t("The hold ended at {time}, so the items went back on the shelf. The shop refunded {amount} already and will refund the other {due} the way you paid; it shows here once done.", { time: by, amount: rm(o.refund.amount), due: rm(o.refundDue) })
            : o.refund
            ? t("The hold ended at {time}, so the items went back on the shelf. The shop refunded {amount}.", { time: by, amount: rm(o.refund.amount) })
            : t("The hold ended at {time}, so the items went back on the shelf. The shop will refund {amount} the way you paid, and it shows here once done.", { time: by, amount: rm(o.refundDue ?? o.total) })}</p>}
          {/* Paid after the order was closed (review r2 R2-5): the money comes back, said plainly. */}
          {o.status === "cancelled" && !o.paidOnline && o.refundDue !== null && <p className="shop-note">{t("Your payment of {amount} came in after this order was closed. The shop will refund it the way you paid, and it shows here once done.", { amount: rm(o.refundDue) })}</p>}
          {o.status === "cancelled" && o.reason === "unpaid" && o.refundDue === null && <p className="shop-note">{t("It was not paid within 30 minutes, so the items went back on the shelf. Nothing was charged. You can reserve again.")}</p>}
          {o.status === "cancelled" && o.reason === "no_show" && !o.paidOnline && <p className="shop-note">{t("The hold ended at {time}, so the items went back on the shelf. Nothing to pay. You can reserve again.", { time: by })}</p>}
          {o.status === "cancelled" && o.reason === "shop" && <p className="shop-note">{t("The shop could not fill this order. Nothing to pay. Call the shop if you have a question.")}</p>}
          {o.status === "not_home" && <p className="shop-note">{t("The driver came but nobody was home, so the items went back to the shop. Nothing to pay. Order again or call the shop.")}</p>}
        </section>
      )}
      {prepaid && <p className="shop-note">{t("Can't come? If it is not collected by {time}, the items go back on the shelf and the shop refunds {amount}.", { time: by, amount: rm(o.total) })}</p>}
      {/* Q56: a message when there is news, only if the customer asks for it. */}
      {(waiting || prepaid) && (pickup ? !o.setAsideAt : true) && <OrderAlerts locale={locale} token={token} publicKey={alertsKey} when={pickup ? "ready" : "on_the_way"} />}
      {waiting && pickup && !o.setAsideAt && <p className="shop-note">{t("Held in our count; if it sells out at the counter we'll tell you here.")}</p>}

      {o.shortNote && waiting && (
        <section className="shop-card notice" role="alert">
          <p className="strong">{t("{item} is short", { item: o.shortNote })}</p>
          <p className="shop-note">{t("The shop found less of it than expected. You can still come for the rest, or cancel below. Call the shop if you want to swap it.")}</p>
        </section>
      )}
      {o.shortNote && prepaid && (
        <section className="shop-card notice" role="alert">
          <p className="strong">{t("{item} is short", { item: o.shortNote })}</p>
          <p className="shop-note">{t("The shop found less of it than expected. Come for the rest; the shop refunds that item and tells you here.")}</p>
        </section>
      )}

      {o.status !== "cancelled" && o.status !== "not_home" && (
        <section className="shop-card" aria-label={t("Progress")}>
          <ol className="shop-timeline">
            {steps.map((s) => (
              <li key={s.key} className={s.done ? "done" : undefined}>
                <span className="step">{t(s.label)}</span>
                {detail(s) && <span className="shop-note" style={{ display: "block" }}>{detail(s)}</span>}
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
        {o.deliveryFee > 0 && <div className="shop-row"><span>{t("Shop delivery")}</span><span className="shop-price">{rm(o.deliveryFee)}</span></div>}
        <div className="shop-row" style={{ borderTop: "1px solid var(--cust-line)", paddingTop: 8 }}>
          <span className="strong">{t(o.paidOnline ? "Paid online" : done ? "Paid in person" : pickup ? "Pay at the counter" : "Pay at the door")}</span>
          <span className="shop-price">{rm(o.total)}</span>
        </div>
      </section>

      {waiting && pickup && <p className="shop-card dashed">{t("Not here by {time}? The items go back on the shelf automatically. You can reserve again.", { time: by })}</p>}
      <p className="shop-card dashed">{t("Keep this link to check your order. It shows no address or phone number. This page is your order acknowledgement.")}</p>
      {problem && <p className="shop-error" role="alert">{explainShop(locale, problem)}</p>}
      {waiting && <button type="button" className="shop-btn line" onClick={cancel} disabled={busy}>{t(pickup ? "I can't come · cancel order" : "Cancel this order")}</button>}
      {!waiting && o.status !== "on_run" && <Link href="/shop" className="shop-btn line">{t("Go to the shop")}</Link>}
    </>
  );
}
