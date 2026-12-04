"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Icon } from "../icons";
import { useLanguage } from "../language";
import { explain, translate } from "../locale";
import { rm } from "./format";
import { caseLine, ChoiceButtons, ChoiceNote, fallbackWords } from "./negotiation-view";
import { timeOf } from "./quote-format";
import { HeldAskActions } from "./held-order-ask";
import type { HeldOrderAsk, Negotiation, NeedsYouCase, NeedsYouItem, Result } from "./types";

const TITLES: Record<NeedsYouCase, string> = {
  ready: "Waiting for your OK",
  over_first_offer: "Over their first offer",
  over_limit: "Over your limit",
  no_price: "No price in the reply",
  too_late: "Arrives too late",
  no_reply: "No reply yet",
  yours: "You decide",
  other: "You decide",
};

/** The design's four cases (pic/stockvia-quotes-6), shown as examples: the demo clock never reaches "no reply in 12 hours". */
const EXAMPLES: (Pick<NeedsYouItem, "case" | "firstOffer" | "counterOffer" | "deliverOn" | "reply" | "last" | "proposedPrice">)[] = [
  { case: "over_first_offer", firstOffer: 17.6, counterOffer: 17.2, deliverOn: "2026-12-01", proposedPrice: null, reply: { unitPrice: 17.9, arrivesOn: "2026-12-01" },
    last: { direction: "in", text: "RM17.90 boss. Can send Tuesday.", sentAt: "2026-11-30T21:20:00+08:00" } },
  { case: "no_price", firstOffer: 17.6, counterOffer: 17.2, deliverOn: "2026-12-01", proposedPrice: null, reply: null,
    last: { direction: "in", text: "Sorry boss, call me tomorrow.", sentAt: "2026-11-30T21:20:00+08:00" } },
  { case: "too_late", firstOffer: 17.6, counterOffer: 17.2, deliverOn: "2026-12-01", proposedPrice: null, reply: { unitPrice: 17.3, arrivesOn: "2026-12-03" },
    last: { direction: "in", text: "RM17.30 ok, can send Thursday.", sentAt: "2026-11-30T21:20:00+08:00" } },
  { case: "no_reply", firstOffer: 17.6, counterOffer: 17.2, deliverOn: "2026-12-01", proposedPrice: null, reply: null,
    last: { direction: "out", text: "… could you do RM 17.20 each …?", sentAt: "2026-11-30T20:41:00+08:00" } },
];

/**
 * Needs you (pic/stockvia-quotes-6): what the assistant stopped on and handed to the Owner. Nothing
 * was sent or agreed; the Owner agrees, compares again, or closes.
 */
export function NeedsYou({ items, held, agreeAsOwner, close, orderAtFallback, reenterOrderAsk, acceptOrderAskAsOwner, declineOrderAsk }: {
  items: NeedsYouItem[];
  held: HeldOrderAsk[];
  reenterOrderAsk: (supplierId: number) => Promise<Result<unknown>>;
  acceptOrderAskAsOwner: (supplierId: number, confirmed?: boolean) => Promise<Result<unknown>>;
  declineOrderAsk: (supplierId: number) => Promise<Result<unknown>>;
  agreeAsOwner: (id: number) => Promise<Result<Negotiation>>;
  close: (id: number) => Promise<Result<Negotiation>>;
  orderAtFallback: (id: number) => Promise<Result<unknown>>;
}) {
  const locale = useLanguage();
  const router = useRouter();
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function act(work: () => Promise<Result<unknown>>, then?: () => void) {
    setBusy(true);
    setError(null);
    const r = await work().catch(() => ({ ok: false as const, error: "Could not save. Try again." }));
    setBusy(false);
    if (!r.ok) return setError(r.error);
    if (then) then();
    else router.refresh();
  }

  return (
    <>
      {items.length === 0 && held.length === 0 && (
        <section className="card">
          <p className="body-text">{t("Nothing needs you: the assistant has handed nothing over.")}</p>
          <Link href="/owner/quotes" className="btn sm quotes-outline" style={{ marginTop: 12, width: "fit-content" }}>{t("Compare quotes")} <Icon name="right" /></Link>
        </section>
      )}
      {error && <p className="caption red-ink" role="alert">{explain(locale, error)}</p>}
      <div className="needs-grid">
        {held.map((h) => (
          // A whole-order answer code handed over (review r4, B3): the same three actions as on Quotes.
          <section key={`held-${h.supplierId}`} className="card needs-card" aria-label={t(h.kind === "discount" ? "Discount for the whole order" : "Free delivery for the whole order")}>
            <div className="card-head">
              <h2 className="heading">{t(h.kind === "discount" ? "Discount for the whole order" : "Free delivery for the whole order")}</h2>
              <span className="tag line">{h.supplier} · {rm(h.askedTotal)}</span>
            </div>
            {h.reply && (
              <div className="thread-msg">
                <p className="thread-who">{h.supplier}</p>
                <p className="thread-text">{h.reply}</p>
              </div>
            )}
            <p className="thread-rule">{h.reason ? t("{reason}.", { reason: explain(locale, h.reason) }) : t("You decide")}</p>
            <HeldAskActions ask={h} busy={busy}
              onReenter={() => act(() => reenterOrderAsk(h.supplierId), () => router.push("/owner/quotes"))}
              onAccept={(confirmed) => act(() => acceptOrderAskAsOwner(h.supplierId, confirmed))}
              onDecline={() => act(() => declineOrderAsk(h.supplierId))} />
          </section>
        ))}
        {items.map((n) => (
          <section key={n.id} className="card needs-card" aria-label={t(TITLES[n.case])}>
            <div className="card-head">
              <h2 className="heading">{t(TITLES[n.case])}</h2>
              <span className="tag line">{n.supplier} · {n.item}</span>
            </div>
            {n.last && (
              <div className={`thread-msg${n.last.direction === "out" ? " me" : ""}`}>
                <p className="thread-who">{n.last.direction === "out" ? (n.last.sentAt ? t("You sent · {time}", { time: timeOf(n.last.sentAt, locale) }) : t("Drafted by Stockvia · not sent yet")) : `${n.supplier} · ${timeOf(n.last.sentAt, locale)}`}</p>
                <p className="thread-text">{n.last.text}</p>
              </div>
            )}
            <p className="thread-rule">{caseLine({ ...n, ownerReason: n.why }, t, locale)}</p>
            {(() => {
              // The cheaper path first: their still-valid price list (or the best on-time quote), then agreeing (r2, N5).
              const f = n.case === "ready" ? null : fallbackWords(n, t);
              return (
                <div className="quotes-btns">
                  {n.case === "ready" && <Link href={`/owner/quotes/${n.id}`} className="btn primary">{t("Open the negotiation")}</Link>}
                  {n.case !== "ready" && (
                    <ChoiceButtons n={n} canAgree={n.canAgree} busy={busy} t={t}
                      agree={() => act(() => agreeAsOwner(n.id))} orderFallback={() => act(() => orderAtFallback(n.id), () => router.push("/owner/quotes"))} />
                  )}
                  {!f && <Link href="/owner/quotes" className="btn">{t("Compare quotes again")}</Link>}
                  <button type="button" className="btn quiet link-btn" disabled={busy} onClick={() => act(() => close(n.id))}>{t("Close: no deal")}</button>
                  {n.canAgree && n.reply && <ChoiceNote n={n} t={t} />}
                </div>
              );
            })()}
          </section>
        ))}
      </div>
      <details className="examples" open={items.length === 0}>
        <summary>{t("Examples of each case")}</summary>
        <p className="caption">{t("Examples only: Penang and the chocolate, as the assistant would hand them to you.")}</p>
        <div className="needs-grid">
          {EXAMPLES.map((n) => (
            <section key={n.case} className="card needs-card" aria-label={t(TITLES[n.case])}>
              <div className="card-head">
                <h2 className="heading">{t(TITLES[n.case])}</h2>
                <span className="tag line">{t("Example")} · Penang · {t("chocolate")}</span>
              </div>
              {n.last && (
                <div className={`thread-msg${n.last.direction === "out" ? " me" : ""}`}>
                  <p className="thread-who">{n.last.direction === "out" ? t("You sent · {time}", { time: timeOf(n.last.sentAt, locale) }) : `Penang · ${timeOf(n.last.sentAt, locale)}`}</p>
                  <p className="thread-text">{n.last.text}</p>
                </div>
              )}
              <p className="thread-rule">{caseLine({ ...n, supplier: "Penang", ownerReason: null }, t, locale)}</p>
            </section>
          ))}
        </div>
      </details>
      <p className="caption">{t("Over your limit, an order over your limit, a reply that is not understood, a late delivery, or your “Decide myself”: the assistant never guesses, never counters twice, and never agrees on its own.")}</p>
    </>
  );
}
