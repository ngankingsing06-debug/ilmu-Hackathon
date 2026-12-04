"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Icon } from "../icons";
import { useLanguage } from "../language";
import { explain, translate } from "../locale";
import { amount, rm } from "./format";
import { choiceOrder } from "./choice-order";
import { dayShort, dayWeek, timeOf } from "./quote-format";
import type { Negotiation, Result } from "./types";

type Act = (id: number) => Promise<Result<Negotiation>>;

/**
 * One negotiation thread (pic/stockvia-quotes-3, phone in -5): the quote it started from, each move
 * decided by code with its rule, the messages in and out, and the Owner's limits beside it.
 */
export function NegotiationView({
  negotiation,
  markSent,
  accept,
  decideMyself,
  agreeAsOwner,
  close,
  setItemLimit,
  setOrderLimit,
  setMayNegotiate,
  orderAtFallback,
}: {
  negotiation: Negotiation;
  orderAtFallback: (id: number) => Promise<Result<unknown>>;
  markSent: Act;
  accept: Act;
  decideMyself: Act;
  agreeAsOwner: Act;
  close: Act;
  setItemLimit: (ingredientId: number, max: number | null) => Promise<Result<void>>;
  setOrderLimit: (max: number | null) => Promise<Result<void>>;
  setMayNegotiate: (supplierId: number, may: boolean) => Promise<Result<void>>;
}) {
  const locale = useLanguage();
  const router = useRouter();
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const [n, setN] = useState(negotiation);
  useEffect(() => setN(negotiation), [negotiation]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Errors about the limits stay next to the limits (review r1, B9).
  const [limitError, setLimitError] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [itemMax, setItemMax] = useState(String(negotiation.maxUnitPrice));
  const [orderMax, setOrderMax] = useState(negotiation.maxOrderTotal === null ? "" : String(negotiation.maxOrderTotal));

  async function run<T>(work: () => Promise<Result<T>>, then?: (value: T) => void, place: "thread" | "limits" = "thread") {
    const show = place === "limits" ? setLimitError : setError;
    setBusy(true);
    setError(null);
    const result = await work().catch(() => ({ ok: false as const, error: "Could not save. Try again." }));
    setBusy(false);
    if (!result.ok) return show(result.error);
    show(null);
    then?.(result.value);
  }
  const step = (act: Act) => run(() => act(n.id), (value) => { setN(value); router.refresh(); });

  const out = n.messages.find((m) => m.direction === "out");
  const replies = n.messages.filter((m) => m.direction === "in");
  const unit = n.unit;
  const qty = `${amount(n.quantity, unit)} ${unit}`;
  const sentAt = out?.sentAt ?? null;
  const reader = n.reader.using === "ilmu" ? "ILMU" : t("the sample reader");
  const first = n.firstQuote;

  const status = n.status === "countered"
    ? (sentAt ? t("Waiting for {supplier}'s reply", { supplier: n.supplier }) : t("Draft ready · send it from your WhatsApp"))
    : n.status === "ready" ? t("{supplier} offers {price} · waiting for your OK", { supplier: n.supplier, price: rm(n.proposedPrice!) })
    : n.status === "accepted" ? t("Agreed {price}", { price: rm(n.agreedPrice!) })
    : n.status === "owner" ? t("You decide")
    : t("Closed: no deal");

  return (
    <div className="nego-grid">
      <section className="card nego-thread" aria-label={t("Conversation")}>
        <div className="card-head">
          <h2 className="heading">{t("Conversation")}</h2>
          <span className={`tag ${n.status === "ready" || n.status === "accepted" ? "gold" : "line"}`}>{status}</span>
        </div>
        <ol className="thread">
          {first && (
            <li>
              <span className="thread-when">{dayShort(first.quotedOn, locale)}</span>
              <div className="thread-doc">
                <p className="thread-who">{n.supplier} · {t(first.source === "reply" ? "reply" : first.source === "sample" ? "SAMPLE quote" : "price list")}</p>
                <p>
                  {n.item} · {rm(first.unitPrice)} / {unit}
                  {first.deliveryFee !== null && ` · ${t("delivery {fee}", { fee: rm(first.deliveryFee) })}`}
                  {first.freeDeliveryFrom !== null && `, ${t("free on orders of {from}+", { from: rm(first.freeDeliveryFrom) })}`}
                  {` · ${t("valid to {date}", { date: dayShort(first.validUntil, locale) })}`}
                </p>
              </div>
            </li>
          )}
          <li>
            <span className="thread-when">{t("Rule")}</span>
            <div className="thread-rule">
              <p>
                {n.target
                  ? t("{offer} is within your limit ({max}) and above the best recent price for the same {quantity} ({target}, {supplier}, {date}{late}): ", {
                      offer: rm(n.firstOffer), max: rm(n.maxUnitPrice), quantity: qty, target: rm(n.target.unitPrice), supplier: n.target.supplier,
                      date: dayShort(n.target.quotedOn, locale),
                      late: n.target.arrivesOn && n.target.arrivesOn > n.deliverOn ? t("; arrives {date}", { date: dayWeek(n.target.arrivesOn, locale) }) : "",
                    })
                  : t("{offer} is within your limit ({max}): ", { offer: rm(n.firstOffer), max: rm(n.maxUnitPrice) })}
                <b>{t("counter once, halfway, in 10 sen: {price}", { price: rm(n.counterOffer) })}</b>.
              </p>
              <p className="thread-small">{t("Decided by code, not by the AI. Sample quotes and offers with a bigger minimum never count.")}</p>
            </div>
          </li>
          {out && (
            <li>
              <span className="thread-when">{sentAt ? <>{timeOf(sentAt, locale)}<br />{t("you sent")}</> : t("Draft")}</span>
              <div className="thread-msg me">
                <p className="thread-who">{sentAt ? t("You · drafted by Stockvia, sent from your WhatsApp") : t("Drafted by Stockvia · not sent yet")}</p>
                <p className="thread-text">{out.text}</p>
                {!sentAt && n.status === "countered" && (
                  <div className="quotes-btns">
                    {!n.demo && n.link && <a className="btn sm" href={n.link} target="_blank" rel="noopener noreferrer">{t("Open it in WhatsApp")}</a>}
                    <button type="button" className="btn sm primary" disabled={busy} onClick={() => step(markSent)}>
                      <Icon name="check" /> {t("Mark as sent")}
                    </button>
                    {n.demo && <span className="caption">{t("Demo store: the number is made up, so nothing opens.")}</span>}
                  </div>
                )}
              </div>
            </li>
          )}
          {replies.map((m, i) => (
            <li key={i}>
              <span className="thread-when">{timeOf(m.sentAt, locale)}</span>
              <div className="thread-msg">
                <p className="thread-who">{m.entered
                  ? t("{supplier} · values entered by you, saved {time}", { supplier: n.supplier, time: timeOf(m.sentAt, locale) })
                  : t("{supplier} · read by {reader}, saved {time}", { supplier: n.supplier, reader, time: timeOf(m.sentAt, locale) })}</p>
                <p className="thread-text">{m.text}</p>
              </div>
            </li>
          ))}
          {replies.length > 0 && <AfterReply n={n} />}
        </ol>

        {error && <p className="caption red-ink" role="alert">{explain(locale, error)}</p>}
        <div className="quotes-btns">
          {n.status === "countered" && sentAt && (
            <Link href={`/owner/quotes/${n.id}/reply`} className="btn primary">{t("Paste their reply")} <Icon name="right" /></Link>
          )}
          {n.status === "ready" && (
            <button type="button" className="btn primary" disabled={busy} onClick={() => step(accept)}>{t("Accept {price}", { price: rm(n.proposedPrice!) })}</button>
          )}
          {n.status === "owner" && (
            <ChoiceButtons n={n} canAgree={!!n.reply} busy={busy} t={t}
              agree={() => step(agreeAsOwner)} orderFallback={() => run(() => orderAtFallback(n.id), () => router.push("/owner/quotes"))} />
          )}
          {(n.status === "countered" || n.status === "ready") && (
            <button type="button" className="btn" disabled={busy} onClick={() => step(decideMyself)}>{t("Decide myself")}</button>
          )}
          {(n.status === "owner" || n.status === "closed") && (
            <Link href="/owner/quotes" className="btn">{t("Compare quotes again")}</Link>
          )}
          {n.status === "accepted" && (
            <Link href="/owner/quotes" className="btn primary">{t("Back to quotes")} <Icon name="right" /></Link>
          )}
          {n.status !== "accepted" && n.status !== "closed" && (
            <button type="button" className="btn quiet link-btn" disabled={busy} onClick={() => step(close)}>{t("Close: no deal")}</button>
          )}
        </div>
        {n.status === "owner" && n.reply && <ChoiceNote n={n} t={t} />}
        {(n.status === "ready" || n.status === "accepted") && <AgreedNote n={n} t={t} />}
      </section>

      <div className="nego-side">
        <section className="card" aria-label={t("Your limits")}>
          <div className="card-head">
            <h2 className="heading">{t("Your limits")}</h2>
            <button type="button" className="btn sm quotes-outline" onClick={() => setEditing(!editing)}>{t(editing ? "Done" : "Edit limits")}</button>
          </div>
          {editing ? (
            <form className="limit-form" onSubmit={(e) => {
              e.preventDefault();
              const item = itemMax.trim() === "" ? null : Number(itemMax);
              const order = orderMax.trim() === "" ? null : Number(orderMax);
              void run(async () => {
                const a = await setItemLimit(n.ingredientId, item);
                if (!a.ok) return a;
                return setOrderLimit(order);
              }, () => { setEditing(false); router.refresh(); }, "limits");
            }}>
              <label className="caption">{t("Most you pay each · this item (RM)")}
                <input className="field" inputMode="decimal" value={itemMax} onChange={(e) => setItemMax(e.target.value)} />
              </label>
              <label className="caption">{t("Most for any one order (RM)")}
                <input className="field" inputMode="decimal" value={orderMax} onChange={(e) => setOrderMax(e.target.value)} />
              </label>
              <p className="caption">{t("New limits apply to the next negotiation; this one keeps the limit it started with.")}</p>
              {limitError && <p className="field-error" role="alert">{explain(locale, limitError)}</p>}
              <button type="submit" className="btn sm primary" disabled={busy}>{t("Save limits")}</button>
            </form>
          ) : (
            <div className="limit-boxes">
              <div>
                <span className="caption">{t("Most you pay each · this item")}</span>
                <b className="num">{rm(n.maxUnitPrice)}</b>
                {n.sellingPrice !== null && <span className="caption">{t("you sell at {price}", { price: rm(n.sellingPrice) })}</span>}
              </div>
              <div>
                <span className="caption">{t("Most for any one order")}</span>
                <b className="num">{n.maxOrderTotal === null ? t("no limit") : rm(n.maxOrderTotal)}</b>
              </div>
            </div>
          )}
          {!editing && limitError && <p className="field-error" role="alert">{explain(locale, limitError)}</p>}
          <p className="caption limit-who">{t("Suppliers the assistant may negotiate with")}</p>
          <ul className="limit-suppliers">
            {n.suppliers.map((s) => (
              <li key={s.id}>
                <span>{s.name} {s.sample && <span className="tag sample">{t("SAMPLE")}</span>}</span>
                {s.contract ? (
                  <span className="caption">{t("contract: never negotiated")}</span>
                ) : (
                  <input type="checkbox" role="switch" className="switch" checked={s.mayNegotiate} disabled={busy} aria-label={t("Negotiate with {supplier}", { supplier: s.name })}
                    onChange={(e) => {
                      const may = e.target.checked;
                      setN((v) => ({ ...v, suppliers: v.suppliers.map((x) => (x.id === s.id ? { ...x, mayNegotiate: may } : x)) }));
                      void run(() => setMayNegotiate(s.id, may), () => router.refresh(), "limits");
                    }} />
                )}
              </li>
            ))}
          </ul>
          <p className="caption">
            {t("At most one counter-offer per quote. An item without a limit is never negotiated. Over a limit, or an order over {max}: it stops and asks you.", { max: n.maxOrderTotal === null ? t("your limit") : rm(n.maxOrderTotal) })}
          </p>
        </section>
        <section className="card send-for-me">
          <div>
            <b>{t("Send for me within my limits")}</b>
            <p className="caption">{t("Not set up: needs a WhatsApp Business number. Until then you send each message.")}</p>
          </div>
          <input type="checkbox" role="switch" className="switch" checked={false} disabled aria-label={t("Send for me within my limits")} onChange={() => {}} />
        </section>
      </div>
    </div>
  );
}

/** The rule's answer to the reply, in words. */
function AfterReply({ n }: { n: Negotiation }) {
  const locale = useLanguage();
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const price = n.proposedPrice ?? n.agreedPrice ?? n.reply?.unitPrice ?? null;
  const total = price === null ? null : Math.round(n.quantity * price * 100) / 100;
  const less = price === null ? null : Math.round((n.firstOffer - price) * n.quantity * 100) / 100;
  let body;
  if ((n.status === "ready" || (n.status === "accepted" && n.ownerReason === null)) && price !== null) {
    body = (
      <>
        <p>
          {t("{price} is within your limit and not more than their first offer ({first}): ", { price: rm(price), first: rm(n.firstOffer) })}
          <b>{t("accept")}</b>. {`${amount(n.quantity, n.unit)} × ${rm(price)} = ${rm(total!)}`}{less! > 0 ? `, ${t("{amount} less", { amount: rm(less!) })}` : ""}.
        </p>
        <p className="thread-small">{t("After one counter: at or under their first offer and your limit, accept; anything higher goes to you.")}</p>
      </>
    );
  } else if (n.status === "accepted") {
    body = <p>{t("You agreed to {price}.", { price: rm(n.agreedPrice!) })}</p>;
  } else if (n.status === "closed") {
    body = <p>{t("Closed: no deal.")}</p>;
  } else {
    body = (
      <>
        <p>{caseLine(n, t, locale)}</p>
        <p className="thread-small">{t("After one counter: at or under their first offer and your limit, accept; anything higher goes to you.")}</p>
      </>
    );
  }
  return (
    <li>
      <span className="thread-when">{t("Rule")}</span>
      <div className="thread-rule">{body}</div>
    </li>
  );
}

type T = (key: string, values?: Record<string, string | number>) => string;

/**
 * What agreeing does, as it really happens (review r6, F1): before the order went out, its message
 * confirms the price; after, a short price message asks the Supplier to invoice it at that price; a late
 * price after the on-time order went out orders nothing more.
 */
function AgreedNote({ n, t }: { n: Negotiation; t: T }) {
  const locale = useLanguage();
  const price = rm(n.proposedPrice ?? n.agreedPrice!);
  const late = n.reply !== null && n.reply.arrivesOn > n.deliverOn;
  const p = n.placed;
  if (!p) {
    return <p className="caption">{t("Accepting sends nothing by itself: {supplier}'s order message confirms “As agreed today: … {price} each”.", { supplier: n.supplier, price })}</p>;
  }
  const was = p.unitPrice === null ? t("price unknown") : rm(p.unitPrice);
  if (late || p.supplier !== n.supplier) {
    return <p className="caption">{t("Already ordered on {order} from {supplier} at {was} (arrives {date}): agreeing records {price} but orders nothing more.", { order: p.order, supplier: p.supplier, was, date: dayWeek(p.deliverOn, locale), price })}</p>;
  }
  return <p className="caption">{t("Already ordered on {order} at {was}: agreeing records {price}, and Messages gets a short note asking {supplier} to invoice it at that price.", { order: p.order, was, price, supplier: n.supplier })}</p>;
}
type ChoiceOf = { supplier: string; quantity: number; reply: Negotiation["reply"]; fallback: Negotiation["fallback"]; choice: Negotiation["choice"]; placed: Negotiation["placed"] };

/**
 * Agreeing to their reply, or ordering the fallback: the cheaper comes first (review r4, B2). The order
 * comes from the backend's `choice`, so this page and Needs you always agree.
 */
export function ChoiceButtons({ n, canAgree, busy, t, agree, orderFallback }: { n: ChoiceOf; canAgree: boolean; busy: boolean; t: T; agree: () => void; orderFallback: () => void }) {
  const f = fallbackWords(n, t, useLanguage());
  const order = choiceOrder({ choice: n.choice, hasFallback: !!f, canAgree: canAgree && !!n.reply });
  return (
    <>
      {order.map((b, i) => b === "agree"
        ? <button key={b} type="button" className={`btn${i === 0 ? " primary" : ""}`} disabled={busy} onClick={agree}>{t("Agree {price}", { price: rm(n.reply!.unitPrice) })}</button>
        : <button key={b} type="button" className={`btn${i === 0 ? " primary" : ""}`} disabled={busy} onClick={orderFallback}>{f!.order}</button>)}
    </>
  );
}

/** "Agreeing costs RM 2.40 more than their price list." or "RM 2.40 less than their price list." */
export function ChoiceNote({ n, t }: { n: ChoiceOf; t: T }) {
  const locale = useLanguage();
  const f = fallbackWords(n, t, locale);
  // Late is the first thing to know about agreeing (review r5, R5-1), with what it really costs (r6, F2).
  const late = n.choice?.late;
  if (late && n.placed) {
    return (
      <p className="caption" style={{ flexBasis: "100%" }}>
        {t("The on-time order already went out on {order}: agreeing records the price for {date} but orders nothing more.", { order: n.placed.order, date: dayWeek(late.arrivesOn, locale) })}
      </p>
    );
  }
  if (late) {
    const d = n.choice!.difference;
    return (
      <p className="caption" style={{ flexBasis: "100%" }}>
        {t("Agreeing: arrives {days} days after it is needed ({date}), on a separate order.", { days: late.days, date: dayWeek(late.arrivesOn, locale) })}
        {d !== null && d > 0
          ? ` ${t(late.fee > 0 ? "It costs {amount} more, with {fee} delivery for that order." : "It costs {amount} more.", { amount: rm(d), fee: rm(late.fee) })}`
          : d !== null && d < 0 ? ` ${t("It costs {amount} less, delivery included.", { amount: rm(-d) })}` : ""}
      </p>
    );
  }
  if (f?.extra) return <p className="caption" style={{ flexBasis: "100%" }}>{t("Agreeing costs {extra}.", { extra: f.extra })}</p>;
  if (f?.saving) return <p className="caption" style={{ flexBasis: "100%" }}>{t("Agreeing: {saving}.", { saving: f.saving })}</p>;
  return null;
}

/** "Order at their price list RM 17.60" and what agreeing would cost on top, or save (r2, N5; r4, B2). */
export function fallbackWords(
  n: { supplier: string; quantity: number; reply: Negotiation["reply"]; fallback: Negotiation["fallback"]; choice?: Negotiation["choice"] },
  t: (key: string, values?: Record<string, string | number>) => string,
  locale?: ReturnType<typeof useLanguage>,
) {
  const f = n.fallback;
  if (!f) return null;
  const base = f.supplier === n.supplier
    ? t(f.source === "price_list" ? "Order at their price list {price}" : "Order at their earlier quote {price}", { price: rm(f.unitPrice) })
    : t("Order from {supplier} at {price}", { supplier: f.supplier, price: rm(f.unitPrice) });
  // Against a late reply, when the fallback arrives is the point (review r5, R5-1).
  const order = n.choice?.late && locale ? `${base} ${t("(arrives {date})", { date: dayWeek(f.arrivesOn, locale) })}` : base;
  const more = n.reply ? Math.round((n.reply.unitPrice - f.unitPrice) * n.quantity * 100) / 100 : null;
  const list = f.supplier === n.supplier && f.source === "price_list";
  const extra = more !== null && more > 0
    ? t(list ? "{amount} more than their price list" : "{amount} more than ordering that", { amount: rm(more) })
    : null;
  const saving = more !== null && more < 0
    ? t(list ? "{amount} less than their price list" : "{amount} less than ordering that", { amount: rm(-more) })
    : null;
  return { order, extra, saving };
}

export function caseLine(
  n: { case: Negotiation["case"]; reply: Negotiation["reply"]; firstOffer: number; deliverOn: string; ownerReason?: string | null; proposedPrice: number | null; supplier: string; counterOffer: number },
  t: (key: string, values?: Record<string, string | number>) => string,
  locale: ReturnType<typeof useLanguage>,
): string {
  const price = n.reply ? rm(n.reply.unitPrice) : "";
  switch (n.case) {
    case "ready":
      return t("{supplier} offers {price}: within your limit and not more than their first offer. It waits for your OK.", { supplier: n.supplier, price: rm(n.proposedPrice!) });
    case "over_first_offer":
      return t("{price} is more than their first offer of {first}: you decide.", { price, first: rm(n.firstOffer) });
    case "over_limit":
      return t("{price} is above your limit: you decide.", { price });
    case "no_price":
      return t("The reply gives no unit price or no arrival day: read it and decide. It was not saved as a quote.");
    case "too_late":
      return t("{price} arrives {date}, after it is needed ({needed}): you decide. Saved as a quote; not agreed.", { price, date: n.reply ? dayShort(n.reply.arrivesOn, locale) : "", needed: dayShort(n.deliverOn, locale) });
    case "no_reply":
      return t("Still waiting. The order can go out at the first offer's {first}, or close this and order elsewhere.", { first: rm(n.firstOffer) });
    case "yours":
      return t("You took this over: the assistant does nothing more. Agree to a price, or close it.");
    default:
      return n.ownerReason ? explain(locale, n.ownerReason) : t("You decide");
  }
}
