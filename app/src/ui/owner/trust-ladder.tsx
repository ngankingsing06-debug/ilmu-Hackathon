import Link from "next/link";
import type { ReactNode } from "react";
import { translate, type Locale } from "../locale";
import { rm } from "./format";
import { ActForm } from "./ready-actions";
import { dayWeek, timeOf } from "./quote-format";
import "./trust.css";

/**
 * The trust ladder on the Owner's screens (ticket real-shop/19, ADR-0014; pic/stockvia-shop-9-trust-and-waste.png
 * 44, 45, 46 and 47). Data comes from `screens` (negotiation().trust(), board()); these views only show it.
 */
export interface TrustSupplierView {
  supplierId: number;
  supplier: string;
  inARow: number;
  allowed: boolean;
  channel: "telegram" | "whatsapp_business" | "manual";
  canAllow: boolean;
  nextYesCheckIn: number | null;
  lastCheck: { at: string; verdict: "matched" | "read_wrong" | "changed" } | null;
  lastReset: { at: string; reason: string | null } | null;
  items: string[];
}

export interface TrustView {
  suppliers: TrustSupplierView[];
  week: { monday: string; spent: number; cap: number; orders: number };
  maxOrderTotal: number | null;
  automatic: boolean;
}

export interface WaitingView {
  id: number;
  supplierId: number;
  supplier: string;
  text: string;
  at: string;
  orderId: number | null;
}

const READINGS = 5;
/** Allowed, but the channel fell back to the Owner sending by hand (Telegram disconnected): nothing goes by itself (review r2, 9). */
const waitingForTelegram = (s: TrustSupplierView) => s.allowed && s.channel === "manual";
const dayOf = (at: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(at));

/** Why a Supplier went back to 0, in the Owner's language (the reasons the backend keeps, ADR-0014). */
export function resetWords(reason: string | null, locale: Locale): string {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  if (!reason) return t("read wrong");
  const parts = reason.split("; ").map((part) => {
    // "Cocoa 1 kg read wrong: RM 52.00, Stockvia read RM 25.00" (typed on a held line), "… was RM 25.00" (delivery check).
    const m = /^(.+) read wrong: (RM ?[\d.,]+), (?:Stockvia read|was) (RM ?[\d.,]+)$/.exec(part);
    if (m) return t("{item}: it was {right}, Stockvia read {read}", { item: m[1]!, right: m[2]!, read: m[3]! });
    if (/: you said Stockvia read the order wrong$/.test(part)) return t("you said Stockvia read the order wrong");
    return part;
  });
  return parts.join("; ");
}

/** The count of 5 as a bar (screen 44). */
function CountBar({ count, locale }: { count: number; locale: Locale }) {
  const shown = Math.min(count, READINGS);
  return (
    <div className="trust-bar" role="img" aria-label={translate(locale, "{count} of {total} read right in a row", { count: shown, total: READINGS })}>
      {Array.from({ length: READINGS }, (_, i) => <span key={i} className={i < shown ? "on" : undefined} />)}
    </div>
  );
}

/**
 * One Supplier's track record (screen 44): the count of 5, whether Stockvia orders from them by itself, the
 * channel, the next Yes check, the last delivery check and why they went back to 0.
 */
export function TrustCard({ s, locale, stop }: { s: TrustSupplierView; locale: Locale; stop: ReactNode }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const channel = s.channel === "telegram" ? t("Telegram ✓") : s.channel === "whatsapp_business" ? t("WhatsApp Business ✓") : t("WhatsApp (you send): cannot be allowed");
  // Allowed but now sent by hand: "cannot be allowed" would contradict the chip; the reason is said once below.
  const facts: string[] = waitingForTelegram(s) ? [] : [channel];
  if (s.items.length) facts.push(s.items.slice(0, 3).join(", ") + (s.items.length > 3 ? "…" : ""));
  if (waitingForTelegram(s)) {
    facts.push(t("Allowed, but they are not on Telegram now: every order waits for your Yes until Telegram is connected again."));
  } else if (s.allowed) {
    facts.push(t("{count} right in a row", { count: s.inARow }));
    if (s.nextYesCheckIn !== null) facts.push(t(s.nextYesCheckIn === 1 ? "the next order asks your Yes" : "next Yes check in {count} orders", { count: s.nextYesCheckIn }));
  } else if (s.canAllow) {
    facts.push(t("read right {count} times in a row", { count: s.inARow }));
  } else if (s.channel !== "manual" && s.inARow > 0) {
    facts.push(t("every order waits for your Yes for now"));
  }
  if (s.lastCheck) {
    const day = dayWeek(dayOf(s.lastCheck.at), locale);
    facts.push(s.lastCheck.verdict === "matched" ? t("delivery {day} matched ✓", { day })
      : s.lastCheck.verdict === "changed" ? t("delivery {day}: they changed it or sent less", { day })
      : t("delivery {day}: read wrong", { day }));
  }
  const reset = s.inARow === 0 && s.lastReset
    ? t("back to 0: {reason}, {day}.", { reason: resetWords(s.lastReset.reason, locale), day: dayWeek(dayOf(s.lastReset.at), locale) })
    : null;
  return (
    <li className={`card ${s.allowed && !waitingForTelegram(s) ? "gold" : "white"} trust-card`}>
      <div className="trust-head">
        <b>{s.supplier}</b>
        {waitingForTelegram(s) ? <span className="chip line-chip">{t("Allowed, waiting for Telegram")}</span>
          : s.allowed ? <span className="chip solid">{t("Orders by itself")}</span>
          : <span className="caption num">{t("{count} of {total}", { count: Math.min(s.inARow, READINGS), total: READINGS })}</span>}
      </div>
      {!s.allowed && <CountBar count={s.inARow} locale={locale} />}
      <p className="caption">{facts.join(" · ")}</p>
      {reset && <p className="caption red-ink">{reset}</p>}
      {s.canAllow && <Link className="btn primary sm" href={`/owner/suppliers/${s.supplierId}/allow`}>{t("Let Stockvia order from {supplier} ›", { supplier: s.supplier })}</Link>}
      {s.allowed && stop}
    </li>
  );
}

/** Screen 44's list: allowed first, then those that may be allowed, then by count. */
export function TrustList({ trust, locale, stopFor }: { trust: TrustView; locale: Locale; stopFor: (supplierId: number) => ReactNode }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  if (!trust.suppliers.length) return null;
  return (
    <section className="trust-section" aria-labelledby="trust-title">
      <h2 className="heading" id="trust-title">{t("Track records")}</h2>
      <p className="caption">{t("You may allow a Supplier after 5 replies in a row read right.")}</p>
      <ul className="supplier-list">
        {trust.suppliers.map((s) => <TrustCard key={s.supplierId} s={s} locale={locale} stop={stopFor(s.supplierId)} />)}
      </ul>
      <p className="caption">
        {t("Stockvia's own orders this week: {spent} of {cap}.", { spent: rm(trust.week.spent), cap: rm(trust.week.cap) })}{" "}
        <Link href="/owner/quotes/limits">{t("Limits")}</Link>
      </p>
    </section>
  );
}

/** What waited while automatic sending was off (ADR-0014): each one is sent or cancelled by the Owner, never by itself. */
export function WaitingList({ list, locale, send, cancel }: { list: WaitingView[]; locale: Locale; send: (id: number) => ReactNode; cancel: (id: number) => ReactNode }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  if (!list.length) return null;
  return (
    <section className="trust-section" aria-labelledby="waiting-title">
      <h2 className="heading" id="waiting-title">{t("Waiting to go out")}</h2>
      <p className="caption">{t("These waited while automatic sending was off. Nothing goes by itself: choose Send or Cancel for each.")}</p>
      <ul className="supplier-list">
        {list.map((w) => (
          <li key={w.id} className="card white trust-card">
            <div className="connection-head">
              <b>{w.supplier}</b>
              <span className="caption">{dayWeek(dayOf(w.at), locale)} · {timeOf(w.at, locale)}</span>
            </div>
            {w.orderId !== null && <p className="caption">{t("An order: Cancel also cancels the order.")}</p>}
            <p className="thread-text trust-message">{w.text}</p>
            <div className="trust-actions">{send(w.id)}{cancel(w.id)}</div>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Screen 45: what allowing one Supplier means, with the Owner's own limits. */
export function AllowRules({ supplier, maxOrderTotal, weeklyCap, locale }: { supplier: string; maxOrderTotal: number | null; weeklyCap: number; locale: Locale }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  return (
    <div className="trust-allow">
      <section className="card white">
        <h2 className="heading">{t("Without asking you, only when")}</h2>
        <ul className="trust-rules">
          <li>{t("{supplier}'s offer is the best of the round, after every Supplier asked has replied or the round closed (12 shop hours after asking, as for reminders);", { supplier })}</li>
          <li>{t("nothing was held: one held line and the whole order waits;")}</li>
          <li>{maxOrderTotal === null
            ? t("you set a limit for one order first (none yet), and all of Stockvia's own orders this week come to at most {cap}.", { cap: rm(weeklyCap) })
            : t("the order is at most {max}, and all of Stockvia's own orders this week come to at most {cap}.", { max: rm(maxOrderTotal), cap: rm(weeklyCap) })}</li>
        </ul>
        <p className="caption">{t("Both amounts and the round's hours are for all Suppliers (week = Mon–Sun):")} <Link href="/owner/quotes/limits">{t("Limits")}</Link></p>
      </section>
      <section className="card white">
        <h2 className="heading">{t("Each order is checked when it arrives")}</h2>
        <p className="caption">{t("If the delivery differs from the order, you see what {supplier} wrote beside both: Stockvia read it wrong ({supplier} back to 0), or {supplier} changed it or sent less ({supplier} keeps its count). Every 5th order still asks your Yes.", { supplier })}</p>
      </section>
      <section className="card white">
        <h2 className="heading">{t("It stops by itself")}</h2>
        <p className="caption">{t("One wrong reading and {supplier} is back to 0 of 5: every order waits for your Yes again, including any being negotiated.", { supplier })}</p>
      </section>
    </div>
  );
}

/** Screen 47's track records under the shift report. */
export function TrackRecords({ suppliers, locale }: { suppliers: TrustSupplierView[]; locale: Locale }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  if (!suppliers.length) return null;
  return (
    <div className="shift-col trust-records">
      <p className="shift-row"><b>{t("Track records")}</b><Link className="caption" href="/owner/suppliers">{t("Suppliers")}</Link></p>
      {suppliers.map((s) => (
        <p key={s.supplierId} className="shift-row">
          <span>{s.supplier}</span>
          <span className="caption">
            {waitingForTelegram(s) ? t("Allowed, waiting for Telegram")
              : s.allowed ? t("orders by itself · {count}", { count: s.inARow })
              : s.canAllow ? t("{count} of {total} · you can allow", { count: Math.min(s.inARow, READINGS), total: READINGS })
              : s.inARow === 0 && s.lastReset ? t("{count} of {total} (read wrong)", { count: 0, total: READINGS })
              : t("{count} of {total}", { count: Math.min(s.inARow, READINGS), total: READINGS })}
          </span>
        </p>
      ))}
      <p className="caption">{t("How it counts: one reply is one reading. It counts when you say Yes to it unchanged, or confirm a held reading unchanged. A delivery that matches the order counts too. “Read wrong” puts the Supplier back to 0; a short delivery does not. Asking for a better price, or saying No, changes nothing.")}</p>
    </div>
  );
}

/** An order Stockvia placed by itself, as Today shows it (screen 46). */
export interface AutoOrderView {
  id: number;
  supplier: string;
  total: number | null;
  arrivesOn: string | null;
  replies: number;
  lines: { ingredientId: number; item: string; quantity: number; unitPrice: number | null; orderedFrom: string | null }[];
  order: { id: number; status: string; message: "sent" | "prepared" | "failed" | "paused" | null; placedBy: "owner" | "agent" } | null;
}

/**
 * "Ordered by Stockvia, no Yes needed" on Today (screen 46): each order an allowed Supplier got without the Yes,
 * with "Read wrong" and "Cancel order" (each makes a message the Owner sends) and the delivery check.
 */
export function AutoOrderedCard({ orders, locale, readWrong, cancel }: {
  orders: AutoOrderView[]; locale: Locale; readWrong: (id: number) => ReactNode; cancel: (id: number) => ReactNode;
}) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const shown = orders.filter((o) => o.order?.placedBy === "agent" && o.order.status !== "cancelled");
  if (!shown.length) return null;
  return (
    <section className="card white trust-auto" aria-labelledby="auto-ordered">
      <h2 className="heading" id="auto-ordered">{t("Ordered by Stockvia, no Yes needed")}</h2>
      <ul className="supplier-list">
        {shown.map((o) => (
          <li key={o.id} className="trust-auto-order">
            <div className="connection-head"><b>{o.supplier}</b>{o.total !== null && <span className="ready-total">{rm(o.total)}</span>}</div>
            <p className="ready-lines">
              {o.lines.filter((l) => l.orderedFrom === null).map((l) => l.unitPrice === null
                ? t("{item} × {quantity}", { item: l.item, quantity: l.quantity })
                : t("{item} × {quantity} at {price}", { item: l.item, quantity: l.quantity, price: rm(l.unitPrice) })).join(" · ")}
              {o.arrivesOn ? ` · ${t("arrives {day}", { day: dayWeek(o.arrivesOn, locale) })}` : ""}
            </p>
            <p className="caption">
              {t(o.replies > 1 ? "The round closed: best of {count} replies." : "The round closed: the only reply.", { count: o.replies })}{" "}
              {t(o.order?.message === "sent" ? "Sent." : o.order?.message === "paused" ? "Waiting: automatic sending is off." : o.order?.message === "prepared" ? "Prepared: send it from WhatsApp." : "Not sent")}
            </p>
            <div className="trust-actions">{readWrong(o.id)}{cancel(o.id)}</div>
            {o.order && <Link className="caption" href={`/owner/orders/${o.order.id}/check`}>{t("Check the delivery against their words ›")}</Link>}
          </li>
        ))}
      </ul>
      <p className="caption">{t("Each shows a message to them; Stockvia sends it when you tap Send. “Read wrong” also puts them back to 0.")}</p>
    </section>
  );
}

type Act = Parameters<typeof ActForm>[0]["action"];

/** Limits: the weekly total for all of Stockvia's own orders (Mon–Sun, default RM 1,500; ADR-0014). */
export function WeeklyCapForm({ cap, spent, locale, action }: { cap: number; spent: number; locale: Locale; action: Act }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  return (
    <section className="card" aria-labelledby="weekly-cap">
      <h2 className="heading" id="weekly-cap">{t("Most for Stockvia's own orders in a week")}</h2>
      <ActForm action={action} label="Save" busy="Saving…" className="btn sm quotes-outline" formClass="act-form limits-row">
        <label className="visually-hidden" htmlFor="weekly-cap-input">{t("Most for Stockvia's own orders in a week (RM)")}</label>
        <input id="weekly-cap-input" name="cap" className="field" inputMode="decimal" defaultValue={cap.toFixed(2)} required />
      </ActForm>
      <p className="caption">{t("All Suppliers together, Monday to Sunday. Over it, an order Stockvia would place by itself waits for your Yes. This week so far: {spent}.", { spent: rm(spent) })}</p>
    </section>
  );
}
