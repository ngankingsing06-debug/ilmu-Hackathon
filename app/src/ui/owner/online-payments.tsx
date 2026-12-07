import type { PaymentProblem, RefundCard } from "../../packages/customer-shop/index";
import { translate, type Locale } from "../locale";
import { rm, timeOf } from "../shop/format";

type Act = (form: FormData) => Promise<void>;
export interface OnlinePaymentsHome {
  today: { orders: number; total: number };
  refunds: RefundCard[];
  problems: PaymentProblem[];
  riders: { orderNumber: string; paid: number }[];
}

const PROBLEM_WORDS = {
  unknown_request: "HitPay reported a payment that is not one of the shop's orders.",
  wrong_amount: "HitPay reported a payment for {order} of another amount than the order. It was not marked paid.",
  wrong_currency: "HitPay reported a payment for {order} in another currency. It was not marked paid.",
  second_payment: "{order} was paid a second time on HitPay. Refund one of the payments in HitPay's dashboard.",
} as const;

/**
 * Online payment on the Owner's Today (pic/stockvia-shop-2-backoffice.png, 7): what was paid online today, each
 * payment to refund by hand, the way that order was paid decides how (FPX and cards in HitPay's dashboard;
 * DuitNow from the bank app to the customer's number, because HitPay cannot refund it), a rider dearer than
 * quoted, and payments that matched no order. Stockvia refunds nothing and messages no customer itself.
 */
export function OnlinePaymentCards({ locale, home, live, refund, bookAnyway, seen, problem }: {
  locale: Locale; home: OnlinePaymentsHome; live: boolean; refund: Act; bookAnyway: Act; seen: Act; problem?: string | null;
}) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  return (
    <>
      {problem && <p className="card amber caption" role="alert">{problem}</p>}
      {live && home.today.orders > 0 && (
        <section className="card white" style={{ boxShadow: "inset 4px 0 0 var(--gold), inset 0 0 0 1px var(--gray-100)" }} aria-label={t("Paid online today")}>
          <div className="card-head">
            <h2 className="heading">{rm(home.today.total)}</h2>
            <span className="caption">{t(home.today.orders === 1 ? "online · {count} paid order" : "online · {count} paid orders", { count: home.today.orders })}</span>
          </div>
          <p className="caption" style={{ marginTop: 6 }}>{t("Confirmed by HitPay · settlement to your bank per HitPay")}</p>
        </section>
      )}
      <OnlineRefundCards locale={locale} refunds={home.refunds} refund={refund} />
      {home.riders.map((r) => (
        <section key={r.orderNumber} className="card amber stack" aria-label={r.orderNumber}>
          <h2 className="heading">{t("Lalamove asks more than quoted for {order}", { order: r.orderNumber })}</h2>
          <p className="caption">{t("The customer paid {amount} for the rider. Book it anyway (the shop pays the difference), or book it yourself in Lalamove's app.", { amount: rm(r.paid) })}</p>
          <form action={bookAnyway}>
            <input type="hidden" name="order" value={r.orderNumber} />
            <button type="submit" className="btn primary">{t("Book it anyway")}</button>
          </form>
        </section>
      ))}
      {home.problems.map((p) => (
        <section key={p.id} className="card amber stack" aria-label={t("HitPay payment to check")}>
          <h2 className="heading">{t("HitPay payment to check")}</h2>
          <p className="caption">{t(PROBLEM_WORDS[p.outcome], { order: p.orderNumber ?? "" })} {p.amount !== null ? `${p.currency ?? ""} ${p.amount.toFixed(2)}`.trim() : ""} · {timeOf(p.at, locale)}</p>
          <form action={seen}>
            <input type="hidden" name="id" value={p.id} />
            <button type="submit" className="btn">{t("OK, I've looked at it")}</button>
          </form>
        </section>
      ))}
    </>
  );
}

export function OnlineRefundCards({ locale, refunds, refund, inOrders = false }: {
  locale: Locale; refunds: RefundCard[]; refund: Act; inOrders?: boolean;
}) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  return (
    <>
      {refunds.map((r) => {
        const message = t(r.item ? "Sorry, {item} sold out. We've refunded {amount} for it; the rest of your order is on its way. ({order})" : r.noShow ? "Your order {order} was not collected by its pickup time, so we've refunded {amount}." : "Sorry, we could not send your order {order}. We've refunded {amount}.", { item: r.item ?? "", amount: rm(r.amount), order: r.orderNumber });
        return (
          <section key={r.orderNumber} className="card amber stack" aria-label={r.orderNumber}>
            <div className="card-head">
              <h2 className="heading">{t("! Needs you · {order}", { order: r.orderNumber })}</h2>
              <span className="chip line-chip">{t(r.reason === "paid_item_short" ? "Paid, item short" : r.noShow ? "Paid, not collected" : "Paid, order cancelled")}</span>
            </div>
            <p className="caption" style={{ color: "var(--black)" }}>
              {r.item ? t("{item} is short. Paid {amount} for it by {method}.", { item: r.item, amount: rm(r.amount), method: r.method ?? t("HitPay") }) : t(r.noShow ? "Paid {amount} by {method} but not collected by its pickup time: back on the shelf." : "Paid {amount} by {method} for an order that was cancelled.", { amount: rm(r.amount), method: r.method ?? t("HitPay") })}
            </p>
            <p className="caption" style={{ color: "var(--black)" }}>
              {r.way === "bank_transfer"
                ? t("DuitNow can't be refunded in HitPay: transfer {amount} from your bank app to {phone}.", { amount: rm(r.amount), phone: `+${r.phone}` })
                : t("Refund {amount} in HitPay's dashboard: Transactions → this payment → Refund.", { amount: rm(r.amount) })}
              {r.way === "bank_transfer" && <b> {t("Check that your bank app shows “{name}” before you send.", { name: r.name })}</b>}
            </p>
            <p className="caption" style={{ color: "var(--black)" }}>{t("After you tap, this shows on the customer's order page (WhatsApp draft optional):")} <i>“{message}”</i></p>
            <form action={refund}>
              {inOrders && <input type="hidden" name="returnTo" value="returns" />}
              <input type="hidden" name="order" value={r.orderNumber} />
              <input type="hidden" name="amount" value={r.amount.toFixed(2)} />
              <button type="submit" className="btn primary">{t("I've refunded {amount}", { amount: rm(r.amount) })}</button>
            </form>
            <div className="card-btns">
              <a className="btn" href={`tel:+${r.phone}`}>{t("Call {name} first", { name: r.name })}</a>
              <a className="btn" href={`https://wa.me/${r.phone}?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">{t("WhatsApp draft")}</a>
            </div>
          </section>
        );
      })}
    </>
  );
}

/**
 * Online payment in Manage → Connections (ticket real-shop/12): the switch for `online_payment_live`, allowed only
 * while HitPay is connected and after one test payment HitPay confirmed.
 */
export function OnlinePaymentSwitch({ locale, state, startTest, setLive, problem, testResult }: {
  locale: Locale;
  state: { live: boolean; testPassedAt: string | null; badSignaturesThisHour: number; hitpay: "connected" | "test" | "not-yet" | "incomplete"; sandbox: boolean };
  startTest: () => Promise<void>; setLive: Act; problem?: string | null; testResult?: string | null;
}) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const connected = state.hitpay === "connected" || state.hitpay === "test";
  return (
    <section className="card manage-stack" aria-labelledby="online-payment-heading">
      <div className="card-head">
        <h2 className="heading" id="online-payment-heading">{t("Online payment and delivery")}</h2>
        <span className={state.live ? "chip solid" : "chip line-chip"}>{t(state.live ? "On" : "Off")}</span>
      </div>
      <p className="caption">{t(state.live ? "Customers can choose Lalamove or a courier and pay on HitPay's page. Pickup and your own delivery stay." : "Customers reserve for pickup or take your own delivery, paid in person.")}</p>
      {problem && <p className="caption" role="alert" style={{ color: "var(--red-ink)" }}>{problem}</p>}
      {testResult && <p className="caption" role="status">{t(testResult === "paid" ? "HitPay confirmed the test payment ✓" : "HitPay has not confirmed the test payment yet. Open this page again in a minute.")}</p>}
      {!connected && <p className="caption">{t("Connect HitPay first: set its keys on the server (see HitPay above).")}</p>}
      {connected && !state.testPassedAt && (
        <form action={startTest}>
          <p className="caption">{t("Before customers can pay, make one test payment of RM 1.00 on HitPay's page. Online payment can be switched on once HitPay confirms it.")}</p>
          <button type="submit" className="btn">{t("Make a test payment (RM 1.00)")}</button>
        </form>
      )}
      {state.testPassedAt && <p className="caption">{t("Test payment confirmed by HitPay ✓")}</p>}
      {connected && state.testPassedAt && (
        <form action={setLive}>
          <input type="hidden" name="on" value={state.live ? "false" : "true"} />
          <button type="submit" className={state.live ? "btn" : "btn primary"}>{t(state.live ? "Switch online payment off" : "Switch online payment on")}</button>
        </form>
      )}
      {state.sandbox && <p className="caption">{t("Test mode: HitPay's sandbox takes test cards only; no real money moves.")}</p>}
      {state.badSignaturesThisHour > 0 && <p className="caption">{t("{count} forged payment messages refused this hour.", { count: state.badSignaturesThisHour })}</p>}
    </section>
  );
}
