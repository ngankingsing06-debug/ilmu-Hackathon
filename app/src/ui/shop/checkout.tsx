"use client";

import Link from "next/link";
import { useActionState, useEffect, useRef, useState } from "react";
import type { CartView, DoorOptions, ShopInfo } from "../../packages/customer-shop/index";
import { explainShop, translate, type Locale } from "../locale";
import { CarrierChoice, type ChosenDelivery } from "./delivery-options";
import { clockOf, dayOf, rm, timeOf } from "./format";
import { forgetMe, phoneStorage, rememberMe, rememberedMe } from "./remember";

type PlaceAnswer = { ok: true; token: string; orderNumber: string; payUrl?: string } | { ok: false; error: string } | null;

/** Where My order finds the order again on this phone (the token never goes into an address the server sees). */
export const ORDER_KEY = "stockvia-my-order";

/**
 * Check out (pic/v3-customer/03, screen 8; first pic/stockvia-shop-3-real-week.png, 9): Pick up | Deliver; pickup is
 * held at the shop and paid at the counter (ADR-0011); delivery is the shop's own (paid at the door, postcodes in
 * its area) or, with online payment on, a carrier paid on HitPay's page. Name and phone (kept on this phone only when
 * the customer asks), the privacy notice before any data is given, how it is paid, and one button. Prices shown here
 * are the server's; the order is priced again when it is placed.
 */
export function Checkout({ locale, cart, info, shop, pickupHold, now, place, doorOptions, sandbox = false }: {
  locale: Locale; cart: CartView; info: ShopInfo; pickupHold: string | null; now: string;
  /** The shop's name, for where to pick up. */
  shop: string;
  /** HitPay's sandbox: the payment step says it is a demo with a test card (spec). */
  sandbox?: boolean;
  place: (before: PlaceAnswer, form: FormData) => Promise<PlaceAnswer>;
  doorOptions: (postcode: string) => Promise<DoorOptions | null>;
}) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const [mode, setMode] = useState<"pickup" | "deliver">("pickup");
  const [kind, setKind] = useState<"pickup" | "door" | "delivery">("pickup");
  // Q57: once the shop's HitPay is live, a pickup may be paid online now, as the customer chooses (counter by default).
  const [payPickup, setPayPickup] = useState<"counter" | "online">("counter");
  // With online payment on (ticket 12): the carrier option chosen from the server's quotes (its key only).
  const [carrier, setCarrier] = useState<ChosenDelivery | null>(null);
  const live = info.onlinePaymentLive;
  const [postcode, setPostcode] = useState("");
  const [door, setDoor] = useState<DoorOptions | null | "outside" | "checking">(null);
  const [slot, setSlot] = useState("");
  const [answer, submit, busy] = useActionState(place, null);
  // A refusal belongs to the way it was sent: switching pickup ↔ delivery clears it from view (review 2026-12-07 r2).
  const [sentAs, setSentAs] = useState<"pickup" | "deliver" | null>(null);
  // Kept in state: React clears a form after its action, and a refused order must not lose what the customer typed.
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  // "Remember on this phone": only this browser's storage (pic/v3-customer/03, screen 8).
  const [remember, setRemember] = useState(false);
  const [known, setKnown] = useState(false);
  const rememberBox = useRef<HTMLInputElement>(null);
  const at = new Date(now);
  const hasArea = info.zones.length > 0 && info.slots.length > 0;

  useEffect(() => {
    const me = rememberedMe(phoneStorage());
    if (!me) return;
    setName(me.name);
    setPhone(me.phone);
    setRemember(true);
    setKnown(true);
  }, []);

  useEffect(() => {
    // React resets the form after a refused order; put the tick back the way the customer left it.
    if (rememberBox.current) rememberBox.current.checked = remember;
  }, [answer, remember]);

  useEffect(() => {
    if (!answer?.ok) return;
    try {
      phoneStorage()?.setItem(ORDER_KEY, answer.token);
    } catch {
      // Private mode: the link itself still carries the token.
    }
    // Paid online: on to HitPay's page; it sends the customer back to My order ("Checking payment…").
    window.location.assign(answer.payUrl ?? `/shop/order#${answer.token}`);
  }, [answer]);

  /** "Remember on this phone" as the order is sent: the name and phone it is placed with. */
  const keepOrForget = () => {
    setSentAs(mode);
    const store = phoneStorage();
    if (remember) rememberMe(store, { name, phone });
    else forgetMe(store);
  };

  useEffect(() => {
    if (kind !== "door" || mode !== "deliver" || !/^[0-9]{5}$/.test(postcode)) {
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
  }, [kind, mode, postcode, doorOptions]);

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

  // What is being ordered: nothing yet when Deliver is open but no way of delivering is chosen.
  const how = mode === "pickup" ? "pickup" : kind === "pickup" ? null : kind;
  const options = door && typeof door === "object" ? door : null;
  const fee = how === "door" && options ? options.fee : how === "delivery" && carrier ? carrier.price : 0;
  const total = cart.itemsTotal + fee;
  const blocked = cart.lines.some((l) => !l.orderable);
  const ready = !blocked && how !== null && (how === "pickup" ? pickupHold !== null : how === "delivery" ? carrier !== null && carrier.address.trim().length >= 5 : options !== null && slot !== "");
  const [slotDate, slotStarts] = slot.split(" ");
  const areas = [...new Set(info.zones.map((z) => `${z.name} ${z.from}–${z.to}`))].join(", ");
  const choose = (next: "pickup" | "deliver") => {
    setMode(next);
    setCarrier(null);
    setKind(next === "pickup" ? "pickup" : hasArea ? "door" : "pickup");
  };
  const pickupOnline = how === "pickup" && live && payPickup === "online";
  const pay = how === "pickup" ? { title: "At the counter", note: "Cash, card or DuitNow when you pick up" }
    : how === "door" ? { title: "At the door", note: "Cash or DuitNow to the shop's own QR when it arrives" }
    : how === "delivery" ? { title: "Online now", note: "On HitPay's page, before the shop packs it" }
    : null;

  return (
    <form action={submit} onSubmit={keepOrForget} className="shop-checkout" style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <input type="hidden" name="kind" value={how ?? ""} />
      <input type="hidden" name="payOnline" value={pickupOnline ? "1" : ""} />
      <div className="shop-seg" role="group" aria-label={t("How you get it")}>
        <button type="button" aria-pressed={mode === "pickup"} onClick={() => choose("pickup")}>{t("Pick up")}</button>
        <button type="button" aria-pressed={mode === "deliver"} onClick={() => choose("deliver")}>{t("Deliver")}</button>
      </div>

      {mode === "pickup" && (
        <div className="shop-card">
          <p className="strong">{shop}{info.address ? `, ${info.address}` : ""}</p>
          {pickupHold
            ? <p className="shop-note">{t("Held in our count until {time} {day} (closing). If it sells out at the counter first, we'll tell you on your order page. If you can't come, it is released automatically; nothing to pay.", { time: timeOf(pickupHold, locale), day: dayOf(pickupHold, at, locale) })}</p>
            : <p className="shop-error" role="alert">{t("The shop is not taking pickup orders right now. Call the shop.")}</p>}
        </div>
      )}

      {mode === "deliver" && (
        <>
          {hasArea && (
            <label className={`shop-card white shop-choice${how === "door" ? " selected" : ""}`}>
              <input type="radio" name="how" checked={how === "door"} onChange={() => { setKind("door"); setCarrier(null); }} />
              <span>
                <span className="shop-row"><span className="strong">{t("Shop delivery · pay at the door")}</span><span className="strong">{options ? rm(options.fee) : t("from {amount}", { amount: rm(Math.min(...info.zones.map((z) => z.fee))) })}</span></span>
                <span className="shop-note">{t("Only to {areas}. Cash or DuitNow to the shop's own QR when it arrives.", { areas })}</span>
              </span>
            </label>
          )}
          {!live && <p className="shop-note">{t("Courier delivery and online payment: coming soon.")}</p>}
          {!live && !hasArea && <p className="shop-card dashed">{t("The shop does not deliver yet. You can pick up instead.")}</p>}
          {live && (
            <>
              <CarrierChoice locale={locale} chosen={how === "delivery" ? carrier?.key ?? null : null} onChoose={(c) => { setCarrier(c); if (c) setKind("delivery"); else if (kind === "delivery") setKind(hasArea ? "door" : "pickup"); }} />
              {how === "delivery" && carrier && (
                <>
                  <input type="hidden" name="quoteId" value={carrier.key} />
                  <input type="hidden" name="postcode" value={carrier.postcode} />
                  <input type="hidden" name="address" value={carrier.address} />
                  {carrier.address.trim().length < 5 && <p className="shop-error" role="alert">{t("Enter the delivery address")}</p>}
                </>
              )}
            </>
          )}

          {how === "door" && (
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
          {how === "door" && <p className="shop-note">{t("We may call you once to confirm a first delivery. The driver asks for your pickup code and takes cash or DuitNow at the door.")}</p>}
        </>
      )}

      <div className="shop-card white">
        <label className="shop-field">{t("Name")}<input name="name" autoComplete="name" maxLength={80} required value={name} onChange={(e) => setName(e.target.value)} /></label>
        <label className="shop-field">{t("Phone, so the shop can reach you")}<input name="phone" type="tel" inputMode="tel" autoComplete="tel" maxLength={30} placeholder="012-345 6789" required value={phone} onChange={(e) => setPhone(e.target.value)} /></label>
        <label className="shop-remember">
          <input ref={rememberBox} type="checkbox" checked={remember} onChange={(e) => setRemember(e.target.checked)} />
          <span>{t("Remember on this phone")} <span className="shop-note">{t("(kept only in this phone's browser)")}</span></span>
        </label>
        {known && (
          <button type="button" className="shop-plain" style={{ alignSelf: "flex-start" }}
            onClick={() => { forgetMe(phoneStorage()); setKnown(false); setRemember(false); setName(""); setPhone(""); }}>
            {t("Forget my name and phone on this phone")}
          </button>
        )}
      </div>

      <div className="shop-card">
        {cart.lines.map((l) => (
          <div key={`${l.kind}-${l.id}`} className="shop-row">
            {/* A kit's line is "<title> (<items kept>)": the title in the reader's language, as in the cart (review 2026-12-07 r2). */}
            <span>{l.kind === "kit" ? l.name.replace(/^(.*?)( \(\d+\))?$/, (_, title: string, kept = "") => `${t(title)}${kept}`) : l.name} × {l.quantity}</span>
            <span className="shop-price">{rm(l.total)}</span>
          </div>
        ))}
        {fee > 0 && <div className="shop-row"><span>{t(how === "delivery" ? "Delivery" : "Shop delivery")}</span><span className="shop-price">{rm(fee)}</span></div>}
        <div className="shop-row" style={{ borderTop: "1px solid var(--cust-line)", paddingTop: 8 }}>
          <span className="strong">{t("Total")}</span>
          <span className="shop-price">{rm(total)}</span>
        </div>
        {cart.saving > 0 && <p className="shop-note">{t("You save {amount} with the set.", { amount: rm(cart.saving) })}</p>}
      </div>

      {how === "pickup" && live && (
        <>
          <h2>{t("Pay")}</h2>
          <div role="radiogroup" aria-label={t("Pay")} style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            <label className={`shop-card white shop-choice${payPickup === "online" ? " selected" : ""}`}>
              <input type="radio" name="pickupPay" checked={payPickup === "online"} onChange={() => setPayPickup("online")} />
              <span>
                <span className="strong" style={{ display: "block" }}>{t("Pay online now")}</span>
                <span className="shop-note">{t("On HitPay's page. Nothing to pay at the counter; if it is not collected by closing, the shop refunds you.")}</span>
              </span>
            </label>
            <label className={`shop-card white shop-choice${payPickup === "counter" ? " selected" : ""}`}>
              <input type="radio" name="pickupPay" checked={payPickup === "counter"} onChange={() => setPayPickup("counter")} />
              <span>
                <span className="strong" style={{ display: "block" }}>{t("Pay at the counter")}</span>
                <span className="shop-note">{t("Cash, card or DuitNow when you pick up")}</span>
              </span>
            </label>
          </div>
        </>
      )}
      {pay && !(how === "pickup" && live) && (
        <>
          <h2>{t("Pay")}</h2>
          <div className="shop-card white shop-pay">
            <span className="dot" aria-hidden="true" />
            <span>
              <span className="strong" style={{ display: "block" }}>{t(pay.title)}</span>
              <span className="shop-note">{t(pay.note)}</span>
            </span>
          </div>
        </>
      )}

      {blocked && <p className="shop-error" role="alert">{t("Something in your cart cannot be ordered right now. Remove it to go on.")}</p>}
      <p className="shop-note">
        {t("Your name, phone and address are used only for this order and deleted 30 days after it is done.")}{" "}
        <Link className="shop-link shop-tap" href="/shop/privacy" target="_blank">{t("Notis privasi · Privacy notice")}</Link>
      </p>
      {answer && !answer.ok && sentAs === mode && <p className="shop-error" role="alert">{explainShop(locale, answer.error)}</p>}
      <button type="submit" className="shop-btn" disabled={busy || !ready}>
        {busy ? t("Placing your order…") : how === "delivery" || pickupOnline ? t("Pay {amount} securely ›", { amount: rm(total) }) : how === null ? t("Choose how it is delivered") : t("Place order · {amount}", { amount: rm(total) })}
      </button>
      {(how === "delivery" || pickupOnline) && (
        <p className="shop-note" style={{ textAlign: "center" }}>
          {sandbox
            ? t("Demo payment (test card). The real shop uses DuitNow QR and FPX.")
            : t("You pay on HitPay's page: DuitNow QR · e-wallet (FPX from {amount})", { amount: rm(info.fpxFrom) })}
        </p>
      )}
    </form>
  );
}
