"use client";

import { useEffect, useRef, useState } from "react";
import type { DeliveryOption, QuoteAnswer } from "../../packages/customer-shop/index";
import { translate, type Locale } from "../locale";
import { dayOf, rm, timeOf } from "./format";

export interface ChosenDelivery {
  key: string;
  price: number;
  postcode: string;
  address: string;
}

type Option = DeliveryOption & { key: string };

const LABEL_WORDS = { fastest: "Fastest", cheapest: "Cheapest", another: "Another carrier" } as const;
const LABEL_CLASS = { fastest: "navy", cheapest: "gold", another: "line" } as const;
const NOTE_WORDS = {
  chilled_no_courier: "Chilled items (butter, cream) go only by pickup, or same day when the trip is 60 min or less, in an insulated bag.",
  chilled_too_far: "This address is too far for chilled items today: pickup only.",
  prices_unavailable: "Delivery prices unavailable, try again in a few minutes.",
} as const;
const LALAMOVE_WORDS = {
  needs_address: "Enter the street address to see same-day Lalamove prices.",
  address_not_found: "We could not find that address for Lalamove. Check it, or choose a courier.",
} as const;
const REFUSED_WORDS = {
  postcode: "Enter a Malaysian postcode (5 digits).",
  too_many: "Too many price checks from this phone. Try again in a few minutes.",
  no_cart: "Your cart is empty",
  closed: "Online payment is not open yet. Reserve for pickup, or choose the shop's own delivery.",
} as const;

/** "Lalamove motorcycle", "J&T Express": the service as the customer reads it. */
export function serviceName(o: { kind: string; carrier?: string; service: string }, t: (text: string) => string): string {
  if (o.kind !== "lalamove") {
    // The carrier's name, unless the service already says it (build review round 1).
    const carrier = o.carrier?.trim() ?? "";
    return carrier && !o.service.toLowerCase().includes(carrier.toLowerCase()) ? `${carrier} · ${o.service}` : o.service;
  }
  return t(o.service === "CAR" ? "Lalamove car" : o.service === "MOTORCYCLE" ? "Lalamove motorcycle" : "Lalamove");
}

/** "Arrives today, about 3:00 pm" / "Usually 2–3 working days": a template from the facts, never a model's words. */
export function arrivesWords(arrives: DeliveryOption["arrives"], locale: Locale, now: Date): string {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  if (arrives.kind === "days") return t("Usually {min}–{max} working days", { min: arrives.min, max: arrives.max });
  if (arrives.kind === "today") return t("Arrives today, about {time}", { time: timeOf(arrives.at, locale) });
  return t("Arrives {day}, about {time}", { day: dayOf(arrives.at, now, locale), time: timeOf(arrives.at, locale) });
}

/**
 * Delivery with online payment on (pic/stockvia-shop-1-customer.png, 3): postcode, then courier prices at once;
 * Lalamove's after the street address is in. Up to 3 options, each with the labels that are true for this cart.
 * The page sends back only the chosen option's key; the server prices the order from its own quote.
 */
export function CarrierChoice({ locale, chosen, onChoose }: { locale: Locale; chosen: string | null; onChoose: (c: ChosenDelivery | null) => void }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const [postcode, setPostcode] = useState("");
  const [address, setAddress] = useState("");
  const [asked, setAsked] = useState("");
  const [answer, setAnswer] = useState<QuoteAnswer | "checking" | "failed" | null>(null);
  const latest = useRef(0);

  async function ask(code: string, street: string) {
    const signature = `${code}|${street.trim()}`;
    if (!/^[0-9]{5}$/.test(code) || signature === asked) return;
    setAsked(signature);
    const n = ++latest.current;
    setAnswer("checking");
    onChoose(null);
    try {
      const response = await fetch("/api/shop/quotes", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ postcode: code, address: street.trim() || null }) });
      if (n !== latest.current) return;
      if (response.status === 404) return setAnswer({ kind: "refused", reason: "closed" });
      setAnswer((await response.json()) as QuoteAnswer);
    } catch {
      if (n === latest.current) setAnswer("failed");
    }
  }

  useEffect(() => {
    if (/^[0-9]{5}$/.test(postcode)) void ask(postcode, address);
    // Only a new postcode asks at once; the address asks when the customer leaves the field.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [postcode]);

  // The street address asks again once typing pauses (a phone keyboard often never leaves the field).
  useEffect(() => {
    if (!/^[0-9]{5}$/.test(postcode) || address.trim().length < 8) return;
    const timer = setTimeout(() => void ask(postcode, address), 1200);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [address]);

  const options: Option[] = answer && typeof answer === "object" && answer.kind === "options" ? answer.options : [];
  const now = new Date();
  return (
    <div className="shop-card shop-carriers">
      <div className="shop-grid2">
        <label className="shop-field">
          {t("Postcode")}
          <input inputMode="numeric" autoComplete="postal-code" maxLength={5} value={postcode} onChange={(e) => setPostcode(e.target.value.replace(/[^0-9]/g, ""))} />
        </label>
        <label className="shop-field">
          {t("Address")}
          <input autoComplete="street-address" maxLength={300} value={address} onChange={(e) => setAddress(e.target.value)} onBlur={() => void ask(postcode, address)} />
        </label>
      </div>
      {answer === "checking" && <p className="shop-note" role="status">{t("Getting delivery prices…")}</p>}
      {answer === "failed" && <p className="shop-error" role="alert">{t("Delivery prices unavailable, try again in a few minutes.")}</p>}
      {answer && typeof answer === "object" && answer.kind === "refused" && <p className="shop-error" role="alert">{t(REFUSED_WORDS[answer.reason])}</p>}
      {answer && typeof answer === "object" && answer.kind === "options" && (
        <>
          {options.length > 0 && <p className="shop-note">{t("Delivery · live quotes {time}", { time: timeOf(answer.quotedAt, locale) })}</p>}
          {options.map((o) => (
            <label key={o.key} className={`shop-choice shop-option${chosen === o.key ? " selected" : ""}`}>
              <input type="radio" name="carrier" checked={chosen === o.key} onChange={() => onChoose({ key: o.key, price: o.price, postcode, address })} />
              <span>
                <span className="shop-row"><span className="strong">{serviceName(o, t)}</span><span className="shop-price">{rm(o.price)}</span></span>
                <span className="shop-note">
                  {arrivesWords(o.arrives, locale, now)}
                  {o.labels.map((l) => <span key={l}> · <span className={`shop-chip ${LABEL_CLASS[l]}`}>{t(LABEL_WORDS[l])}</span></span>)}
                </span>
                {o.chilled && <span className="shop-note" style={{ display: "block" }}>{t("Chilled: insulated bag and ice pack, {amount}", { amount: rm(o.chilledFee) })}</span>}
              </span>
            </label>
          ))}
          {answer.notes.map((n) => <p key={n} className="shop-note">{t(NOTE_WORDS[n])}</p>)}
          {(answer.lalamove === "needs_address" || answer.lalamove === "address_not_found") && <p className="shop-note">{t(LALAMOVE_WORDS[answer.lalamove])}</p>}
        </>
      )}
    </div>
  );
}
