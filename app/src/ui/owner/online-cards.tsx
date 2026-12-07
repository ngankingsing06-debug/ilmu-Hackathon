import Link from "next/link";
import type { OwnerOnlineHome } from "../../packages/screens/shop";
import { translate, type Locale } from "../locale";
import { dayOf, rm, timeOf } from "../shop/format";

/**
 * The customer shop on the Owner's Today (pic/stockvia-shop-3-real-week.png, 13): "Share your shop page"
 * (one ready-made message, sent from the Owner's own WhatsApp), the door payments of the day with a tick for
 * each DuitNow stop, and an order nobody has set aside yet.
 */
export function OnlineCards({ locale, home, tick, count }: { locale: Locale; home: OwnerOnlineHome; tick: (form: FormData) => Promise<void>; count: (form: FormData) => Promise<void> }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const unticked = home.door.stops.filter((s) => s.tender === "duitnow_at_door" && !s.tickedAt).length;
  return (
    <div id="online" style={{ display: "contents" }}>
      {home.waiting.length > 0 && (
        <section className="card amber" aria-label={t("Online orders not set aside")}>
          <h2 className="heading">{t(home.waiting.length === 1 ? "{orders} has waited 30 minutes and is not set aside" : "{orders} have waited 30 minutes and are not set aside", { orders: home.waiting.map((w) => w.orderNumber).join(", ") })}</h2>
          <p className="caption" style={{ marginTop: 6 }}>{t("A walk-in customer can still buy those items. Ask Staff to put them behind the counter.")}</p>
          <Link href="/owner/orders?view=customers&status=active" className="btn sm" style={{ marginTop: 10 }}>{t("Open online orders")}</Link>
        </section>
      )}
      {home.share && (
        <section className="card white" style={{ boxShadow: "inset 4px 0 0 var(--gold), inset 0 0 0 1px var(--gray-100)" }} aria-label={t("Share your shop page")}>
          <h2 className="heading">{t("Share your shop page")}</h2>
          <p className="caption" style={{ marginTop: 4 }}>{t("Opens WhatsApp with the message ready.")}</p>
          <a href={home.share.whatsapp} target="_blank" rel="noreferrer" className="btn sm" style={{ marginTop: 12, background: "var(--gold)", boxShadow: "none" }}>{t("Share on WhatsApp ›")}</a>
          {/* The message itself, one tap away (UI polish: the full text crowded Today). */}
          <details className="caption" style={{ marginTop: 8 }}><summary>{t("See message")}</summary><p style={{ marginTop: 4, whiteSpace: "pre-line" }}>“{home.share.text}”</p></details>
        </section>
      )}
      {home.door.stops.length > 0 && (
        <section className="card white" aria-label={t("Paid at the door")}>
          <div className="card-head">
            <h2 className="heading">{t("Paid at the door")}</h2>
            <span className="caption">{t(unticked > 0 ? "tick in your bank app" : "all ticked")}</span>
          </div>
          <ul className="list" style={{ marginTop: 6 }}>
            {home.door.stops.map((s) => (
              <li key={s.orderNumber} className="row-item" style={{ display: "flex", alignItems: "center", gap: 12 }}>
                <span style={{ flex: 1 }}>
                  {s.orderNumber} · {t(s.tender === "cash" ? "cash to hand in" : "DuitNow")} · {timeOf(s.paidAt, locale)}
                  <span className="caption" style={{ display: "block" }}>{rm(s.amount)}{s.rungUpAt ? "" : ` · ${t("not rung up in the POS yet")}`}</span>
                </span>
                {s.tender === "duitnow_at_door" && (s.tickedAt ? <span className="chip">{t("Seen in the bank ✓")}</span> : (
                  <form action={tick}>
                    <input type="hidden" name="order" value={s.orderNumber} />
                    <button type="submit" className="chip-select line">{t("I see it in the bank")}</button>
                  </form>
                ))}
              </li>
            ))}
          </ul>
          {home.door.cashToHandIn > 0 && <p className="caption" style={{ marginTop: 6 }}>{t("Cash the driver hands in today: {amount}", { amount: rm(home.door.cashToHandIn) })}</p>}
        </section>
      )}
      {home.count.map((c) => {
        const now = new Date();
        const to = c.salesTo ? dayOf(c.salesTo, now, locale) : "";
        return (
          <section key={c.orderNumber} className="card amber" aria-label={t("Count check")}>
            <div className="card-head">
              <h2 className="heading">{t("Count check · {order}", { order: c.orderNumber })}</h2>
              <span className="chip">{t(c.kind === "linked_late" ? "Found in POS" : c.kind === "choose" ? "Which receipt?" : "Not in POS")}</span>
            </div>
            <p className="caption" style={{ marginTop: 6 }}>
              {c.kind === "not_in_pos" && t("Handed over {day}; the POS export (sales to {to}) has no match. It now counts from the online order. If the receipt turns up later, it is linked, not counted twice.", { day: dayOf(c.rungUpOn, now, locale), to })}
              {c.kind === "linked_late" && t("Its receipt turned up in a later POS export. It was linked to the order, so the sale is counted once.")}
              {c.kind === "choose" && t("More than one receipt on {day} holds this order's items. Pick the one that rang it up; Stockvia does not guess.", { day: dayOf(c.rungUpOn, now, locale) })}
            </p>
            {c.kind === "choose" ? (
              <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginTop: 10 }}>
                {c.candidates.map((r) => (
                  <form key={r.receiptId} action={count}>
                    <input type="hidden" name="order" value={c.orderNumber} />
                    <input type="hidden" name="receipt" value={r.receiptId} />
                    <button type="submit" className="chip-select line">{t("{receipt} · {time} · {lines} lines", { receipt: r.posReceipt, time: timeOf(r.soldAt, locale), lines: r.lines })}</button>
                  </form>
                ))}
              </div>
            ) : (
              <form action={count} style={{ marginTop: 10 }}>
                <input type="hidden" name="order" value={c.orderNumber} />
                <button type="submit" className="btn sm">{t("OK")}</button>
              </form>
            )}
          </section>
        );
      })}
    </div>
  );
}
