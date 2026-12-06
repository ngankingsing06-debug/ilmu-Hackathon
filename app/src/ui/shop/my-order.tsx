"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import type { MyOrder } from "../../packages/customer-shop/index";
import { explainShop, translate, type Locale } from "../locale";
import { ORDER_KEY } from "./checkout";
import { clockOf, dayOf, rm, timeOf } from "./format";
import { CheckingPayment, OnlineOrderView } from "./my-order-online";

const HEADLINE_WORDS = {
  reserved: "Reserved ✓", onTheWay: "On the way", collected: "Collected ✓", delivered: "Delivered ✓", notHome: "Nobody was home",
  noShow: "Not collected: released", byShop: "Cancelled by the shop", cancelled: "Cancelled",
} as const;
const STEP_WORDS = {
  reserved: "Reserved", setAside: "Set aside behind the counter", collect: "Collect and pay", done: "Done",
  ordered: "Order placed", call: "The shop calls you to confirm", packed: "Packed", onTheWay: "On the way", delivered: "Delivered and paid at the door",
} as const;

type State = { kind: "loading" } | { kind: "none" } | { kind: "unknown" } | { kind: "order"; order: MyOrder };

/**
 * My order (pic/stockvia-shop-3-real-week.png, 10). The order's private token sits after `#` in the link, so
 * the browser never sends it in an address; this script sends it in a header. The page shows the order
 * number in large type, the pickup code, the status as a read-only timeline and the items: never the
 * address or the phone.
 */
export function MyOrderView({ locale, address, sandbox = false }: { locale: Locale; address: string; sandbox?: boolean }) {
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
      if (response.status === 404) return setState({ kind: "unknown" });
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
  if (state.kind === "order" && state.order.kind === "delivery") {
    const paying = returning !== null && state.order.status === "awaiting_payment";
    return (
      <>
        {paying && <CheckingPayment locale={locale} token={token} nonce={returning!} sandbox={sandbox} onPaid={paidNow} />}
        <OnlineOrderView locale={locale} order={state.order} token={token} checking={paying} />
      </>
    );
  }
  if (state.kind === "none") {
    return (
      <div className="shop-card">
        <p className="strong">{t("No order on this phone yet")}</p>
        <p className="shop-note">{t("After you reserve, your order page opens here. If you lost the link, give your order number at the counter.")}</p>
        <Link href="/shop" className="shop-btn line">{t("Go to the shop")}</Link>
      </div>
    );
  }
  if (state.kind === "unknown") {
    return (
      <div className="shop-card amber" role="alert">
        <p className="strong">{t("This link does not open an order")}</p>
        <p className="shop-note">{t("Check that the whole link was copied. If you lost it, give your order number at the counter.")}</p>
      </div>
    );
  }

  const o = state.order;
  const now = new Date();
  const pickup = o.kind === "pickup";
  const waiting = o.status === "awaiting_payment_at_pickup" || o.status === "awaiting_payment_at_door";
  const done = o.status === "picked_up" || o.status === "handed_over";
  const slot = o.slot ? `${dayOf(o.slot.date, now, locale)} · ${clockOf(o.slot.starts, locale)}–${clockOf(o.slot.ends, locale)}` : "";
  const by = `${timeOf(o.holdUntil, locale)} ${dayOf(o.holdUntil, now, locale)}`;
  const headline =
    o.status === "cancelled" ? (o.reason === "no_show" ? HEADLINE_WORDS.noShow : o.reason === "shop" ? HEADLINE_WORDS.byShop : HEADLINE_WORDS.cancelled)
    : o.status === "not_home" ? HEADLINE_WORDS.notHome
    : done ? (pickup ? HEADLINE_WORDS.collected : HEADLINE_WORDS.delivered)
    : o.status === "on_run" ? HEADLINE_WORDS.onTheWay
    : HEADLINE_WORDS.reserved;

  const steps: { label: string; detail: string; done: boolean }[] = pickup
    ? [
      { label: STEP_WORDS.reserved, detail: `${timeOf(o.placedAt, locale)} · ${t("held in our count")}`, done: true },
      { label: STEP_WORDS.setAside, detail: o.setAsideAt ? `${timeOf(o.setAsideAt, locale)}${o.setAsideBy ? ` · ${t("by {name}", { name: o.setAsideBy })}` : ""}` : t("Staff put your items aside when they see the order"), done: o.setAsideAt !== null },
      { label: STEP_WORDS.collect, detail: o.paidAt ? timeOf(o.paidAt, locale) : t("By {time}", { time: by }), done: o.paidAt !== null },
      { label: STEP_WORDS.done, detail: "", done },
    ]
    : [
      { label: STEP_WORDS.ordered, detail: `${timeOf(o.placedAt, locale)} · ${t("held in our count")}`, done: true },
      ...(o.needsCall ? [{ label: STEP_WORDS.call, detail: o.calledAt ? timeOf(o.calledAt, locale) : t("One short call before the first delivery"), done: o.calledAt !== null }] : []),
      { label: STEP_WORDS.packed, detail: o.setAsideAt ? timeOf(o.setAsideAt, locale) : "", done: o.setAsideAt !== null },
      { label: STEP_WORDS.onTheWay, detail: o.outAt ? timeOf(o.outAt, locale) : slot, done: o.outAt !== null },
      { label: STEP_WORDS.delivered, detail: o.paidAt ? timeOf(o.paidAt, locale) : "", done },
    ];

  return (
    <>
      <section className={`shop-card ${o.status === "cancelled" || o.status === "not_home" ? "amber" : "gold"}`} aria-live="polite">
        <p className="shop-note">{t("Order number")}</p>
        <p className="shop-number">{o.orderNumber}</p>
        <p className="shop-price big">{t(headline)}</p>
        {waiting && pickup && (
          <p className="strong">
            {t(o.setAsideAt ? "Set aside for you ✓ · pick up by {time} · pay {amount} at the counter" : "Pick up by {time} · pay {amount} at the counter", { time: by, amount: rm(o.total) })}
          </p>
        )}
        {waiting && pickup && !o.setAsideAt && <p className="shop-note">{t("Held in our count; if it sells out at the counter we'll tell you here.")}</p>}
        {(waiting || o.status === "on_run") && !pickup && <p className="strong">{t("Delivery {slot} · pay {amount} at the door", { slot, amount: rm(o.total) })}</p>}
        {o.status === "cancelled" && o.reason === "no_show" && <p className="shop-note">{t("The hold ended at {time}, so the items went back on the shelf. Nothing to pay. You can reserve again.", { time: by })}</p>}
        {o.status === "cancelled" && o.reason === "shop" && <p className="shop-note">{t("The shop could not fill this order. Nothing to pay. Call the shop if you have a question.")}</p>}
        {o.status === "not_home" && <p className="shop-note">{t("The driver came but nobody was home, so the items went back to the shop. Nothing to pay. Order again or call the shop.")}</p>}
        {(waiting || o.status === "on_run") && (
          <>
            <p className="shop-note">{pickup && address ? `${address} · ` : ""}{t(pickup ? "Pickup code" : "Code to tell the driver")}</p>
            <p className="shop-code">{o.pickupCode}</p>
          </>
        )}
      </section>

      {o.shortNote && waiting && (
        <section className="shop-card amber" role="alert">
          <p className="strong">{t("{item} is short", { item: o.shortNote })}</p>
          <p className="shop-note">{t("The shop found less of it than expected. You can still come for the rest, or cancel below. Call the shop if you want to swap it.")}</p>
        </section>
      )}

      {o.status !== "cancelled" && o.status !== "not_home" && (
        <section className="shop-card">
          <ol className="shop-timeline">
            {steps.map((s) => (
              <li key={s.label} className={s.done ? "done" : undefined}>
                <span className="step">{t(s.label)}</span>
                {s.detail && <span className="shop-note" style={{ display: "block" }}>{s.detail}</span>}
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
        <div className="shop-row" style={{ borderTop: "1px solid var(--gray-100)", paddingTop: 8 }}>
          <span className="strong">{t(done ? "Paid in person" : pickup ? "Pay at the counter" : "Pay at the door")}</span>
          <span className="shop-price">{rm(o.total)}</span>
        </div>
      </section>

      {waiting && pickup && <p className="shop-card dashed">{t("Not here by {time}? The items go back on the shelf automatically. You can reserve again.", { time: by })}</p>}
      <p className="shop-card dashed">{t("Keep this link to check your order. It shows no address or phone number. This page is your order acknowledgement.")}</p>
      {problem && <p className="shop-error" role="alert">{explainShop(locale, problem)}</p>}
      {waiting && <button type="button" className="shop-btn line" onClick={cancel} disabled={busy}>{t(pickup ? "I can't come · cancel" : "Cancel this order")}</button>}
      {!waiting && o.status !== "on_run" && <Link href="/shop" className="shop-btn line">{t("Go to the shop")}</Link>}
    </>
  );
}
