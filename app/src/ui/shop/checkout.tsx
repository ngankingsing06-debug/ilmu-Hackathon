"use client";

import Link from "next/link";
import { useActionState, useEffect, useState } from "react";
import type { CartView, DoorOptions, ShopInfo } from "../../packages/customer-shop/index";
import { explainShop, translate, type Locale } from "../locale";
import { CarrierChoice, type ChosenDelivery } from "./delivery-options";
import { clockOf, dayOf, rm, timeOf } from "./format";

type PlaceAnswer = { ok: true; token: string; orderNumber: string; payUrl?: string } | { ok: false; error: string } | null;

/** Where My order finds the order again on this phone (the token never goes into an address the server sees). */
export const ORDER_KEY = "stockvia-my-order";

/**
 * Checkout with online payment off (pic/stockvia-shop-3-real-week.png, 9): pick up and pay at the shop, or
 * the shop's own delivery paid at the door for postcodes in its area. Name and phone, the privacy notice
 * before any data is given, and one button. Prices shown here are the server's; the order is priced again
 * when it is placed.
 */
export function Checkout({ locale, cart, info, pickupHold, now, place, doorOptions, sandbox = false }: {
  locale: Locale; cart: CartView; info: ShopInfo; pickupHold: string | null; now: string;
  /** HitPay's sandbox: the payment step says it is a demo with a test card (spec). */
  sandbox?: boolean;
  place: (before: PlaceAnswer, form: FormData) => Promise<PlaceAnswer>;
  doorOptions: (postcode: string) => Promise<DoorOptions | null>;
}) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const [kind, setKind] = useState<"pickup" | "door" | "delivery">("pickup");
  // With online payment on (ticket 12): the carrier option chosen from the server's quotes (its key only).
  const [carrier, setCarrier] = useState<ChosenDelivery | null>(null);
  const live = info.onlinePaymentLive;
  const [postcode, setPostcode] = useState("");
  const [door, setDoor] = useState<DoorOptions | null | "outside" | "checking">(null);
  const [slot, setSlot] = useState("");
  const [answer, submit, busy] = useActionState(place, null);
  // Kept in state: React clears a form after its action, and a refused order must not lose what the customer typed.
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const at = new Date(now);
  const hasArea = info.zones.length > 0 && info.slots.length > 0;

  useEffect(() => {
    if (answer?.ok) {
      try {
        localStorage.setItem(ORDER_KEY, answer.token);
      } catch {
        // Private mode: the link itself still carries the token.
      }
      // Paid online: on to HitPay's page; it sends the customer back to My order ("Checking payment…").
      window.location.assign(answer.payUrl ?? `/shop/order#${answer.token}`);
    }
  }, [answer]);

  useEffect(() => {
    if (kind !== "door" || !/^[0-9]{5}$/.test(postcode)) {
      setDoor(null);
      return;
    }
    let current = true;
    setDoor("checking");
    doorOptions(postcode).then(
      (options) => {
        if (!current) return;
        setDoor(options ?? "outside");
        setSlot(options?.slots[0] ? `${options.slots[0].date} ${options.slots[0].starts}` : "");
      },
      () => current && setDoor(null),
    );
    return () => {
      current = false;
    };
  }, [kind, postcode, doorOptions]);

  // The order is placed and the cart is empty again: this component stays to open My order with the token.
  if (answer?.ok) return <p className="shop-card" role="status">{t(answer.payUrl ? "Order {order} placed. Opening HitPay's payment page…" : "Order {order} placed. Opening your order page…", { order: answer.orderNumber })}</p>;
  if (cart.lines.length === 0) {
    return (
      <div className="shop-card">
        <p className="strong">{t("Your cart is empty")}</p>
        <Link href="/shop" className="shop-btn line">{t("Go to the shop")}</Link>
      </div>
    );
  }

  const options = door && typeof door === "object" ? door : null;
  const fee = kind === "door" && options ? options.fee : kind === "delivery" && carrier ? carrier.price : 0;
  const total = cart.itemsTotal + fee;
  const blocked = cart.lines.some((l) => !l.orderable);
  const ready = !blocked && (kind === "pickup" ? pickupHold !== null : kind === "delivery" ? carrier !== null && carrier.address.trim().length >= 5 : options !== null && slot !== "");
  const [slotDate, slotStarts] = slot.split(" ");
  const areas = [...new Set(info.zones.map((z) => `${z.name} ${z.from}–${z.to}`))].join(", ");

  return (
    <form action={submit} className="shop-checkout" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <input type="hidden" name="kind" value={kind} />
      <label className={`shop-card shop-choice${kind === "pickup" ? " selected" : ""}`}>
        <input type="radio" name="how" checked={kind === "pickup"} onChange={() => { setKind("pickup"); setCarrier(null); }} />
        <span>
          <span className="shop-row"><span className="strong">{t("Pick up and pay at the shop")}</span><span className="strong">{t("Free")}</span></span>
          <span className="shop-note">{info.address}</span>
        </span>
      </label>
      {hasArea && (
        <label className={`shop-card shop-choice${kind === "door" ? " selected" : ""}`}>
          <input type="radio" name="how" checked={kind === "door"} onChange={() => { setKind("door"); setCarrier(null); }} />
          <span>
            <span className="shop-row"><span className="strong">{t("Shop delivery · pay at the door")}</span><span className="strong">{options ? rm(options.fee) : t("from {amount}", { amount: rm(Math.min(...info.zones.map((z) => z.fee))) })}</span></span>
            <span className="shop-note">{t("Only to {areas}. Cash or DuitNow to the shop's own QR when it arrives.", { areas })}</span>
          </span>
        </label>
      )}
      {!live && <p className="shop-note">{t("Courier delivery and online payment: coming soon.")}</p>}
      {live && (
        <>
          <CarrierChoice locale={locale} chosen={kind === "delivery" ? carrier?.key ?? null : null} onChoose={(c) => { setCarrier(c); if (c) setKind("delivery"); else if (kind === "delivery") setKind("pickup"); }} />
          {kind === "delivery" && carrier && (
            <>
              <input type="hidden" name="quoteId" value={carrier.key} />
              <input type="hidden" name="postcode" value={carrier.postcode} />
              <input type="hidden" name="address" value={carrier.address} />
              {carrier.address.trim().length < 5 && <p className="shop-error" role="alert">{t("Enter the delivery address")}</p>}
            </>
          )}
        </>
      )}

      {kind === "door" && (
        <div className="shop-card">
          <label className="shop-field">
            {t("Postcode")}
            <input name="postcode" inputMode="numeric" autoComplete="postal-code" maxLength={5} value={postcode} onChange={(e) => setPostcode(e.target.value.replace(/[^0-9]/g, ""))} required />
          </label>
          {door === "outside" && <p className="shop-error" role="alert">{t("We do not deliver to that postcode. You can reserve for pickup instead.")}</p>}
          {options && (
            <>
              <p className="shop-note">{t("{zone}: delivery {amount}", { zone: options.zone, amount: rm(options.fee) })}</p>
              {options.slots.length === 0 && <p className="shop-error" role="alert">{t("No delivery time is open right now. You can reserve for pickup instead.")}</p>}
              {options.slots.map((s) => {
                const value = `${s.date} ${s.starts}`;
                return (
                  <label key={value} className="shop-choice">
                    <input type="radio" name="slot" checked={slot === value} onChange={() => setSlot(value)} />
                    <span>{dayOf(s.date, at, locale)} · {clockOf(s.starts, locale)}–{clockOf(s.ends, locale)}</span>
                  </label>
                );
              })}
              <input type="hidden" name="slotDate" value={slotDate ?? ""} />
              <input type="hidden" name="slotStarts" value={slotStarts ?? ""} />
              <label className="shop-field">
                {t("Delivery address")}
                <textarea name="address" rows={2} autoComplete="street-address" maxLength={300} required value={address} onChange={(e) => setAddress(e.target.value)} />
              </label>
            </>
          )}
        </div>
      )}

      <div className="shop-card">
        {cart.lines.map((l) => (
          <div key={`${l.kind}-${l.id}`} className="shop-row">
            <span>{l.name} × {l.quantity}</span>
            <span className="shop-price">{rm(l.total)}</span>
          </div>
        ))}
        {fee > 0 && <div className="shop-row"><span>{t(kind === "delivery" ? "Delivery" : "Shop delivery")}</span><span className="shop-price">{rm(fee)}</span></div>}
        <div className="shop-row" style={{ borderTop: "1px solid var(--gray-100)", paddingTop: 8 }}>
          <span className="strong">{t(kind === "pickup" ? "Pay at the counter" : kind === "delivery" ? "Pay online" : "Pay at the door")}</span>
          <span className="shop-price">{rm(total)}</span>
        </div>
        {cart.saving > 0 && <p className="shop-note">{t("You save {amount} with the set.", { amount: rm(cart.saving) })}</p>}
      </div>

      <div className="shop-card">
        <label className="shop-field">{t("Name")}<input name="name" autoComplete="name" maxLength={80} required value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="shop-field">{t("Phone")}<input name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={20} placeholder="012-345 6789" required value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
      </div>

      {kind === "pickup" && pickupHold && (
        <p className="shop-note">
          {t("Held in our count until {time} {day} (closing). If it sells out at the counter first, we'll tell you on your order page. If you can't come, it is released automatically; nothing to pay.", { time: timeOf(pickupHold, locale), day: dayOf(pickupHold, at, locale) })}
        </p>
      )}
      {kind === "pickup" && !pickupHold && <p className="shop-error" role="alert">{t("The shop is not taking pickup orders right now. Call the shop.")}</p>}
      {kind === "door" && <p className="shop-note">{t("We may call you once to confirm a first delivery. The driver asks for your pickup code and takes cash or DuitNow at the door.")}</p>}
      {blocked && <p className="shop-error" role="alert">{t("Something in your cart cannot be ordered right now. Remove it to go on.")}</p>}

      <p className="shop-note">
        {t("Your name, phone and address are used only for this order and deleted 30 days after it is done.")}{" "}
        <Link className="shop-link" href="/shop/privacy" target="_blank">{t("Notis privasi · Privacy notice")}</Link>
      </p>
      {answer && !answer.ok && <p className="shop-error" role="alert">{explainShop(locale, answer.error)}</p>}
      <button type="submit" className="shop-btn" disabled={busy || !ready}>
        {busy ? t("Placing your order…") : kind === "pickup" ? t("Reserve for pickup") : kind === "delivery" ? t("Pay {amount} securely ›", { amount: rm(total) }) : t("Order for delivery · pay at the door")}
      </button>
      {kind === "delivery" && (
        <p className="shop-note" style={{ textAlign: "center" }}>
          {sandbox
            ? t("Demo payment (test card). The real shop uses DuitNow QR and FPX.")
            : t("You pay on HitPay's page: DuitNow QR · e-wallet (FPX from {amount})", { amount: rm(info.fpxFrom) })}
        </p>
      )}
    </form>
  );
}
