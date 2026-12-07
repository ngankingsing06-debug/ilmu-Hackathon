import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { translate } from "../../../../ui/locale";
import { rm } from "../../../../ui/owner/format";
import { dayWeek, timeOf } from "../../../../ui/owner/quote-format";
import { ActForm } from "../../../../ui/owner/ready-actions";
import { PageHeader } from "../../../../ui/page-header";
import { TabBar } from "../../../../ui/tabbar";
import { currentLanguage } from "../../../language";
import { requireRole } from "../../../session";
import { shopFulfilment, shopManualPurchases } from "../../../store";
import { PAYMENT_WORDS, TRANSPORT_WORDS } from "../../../../ui/owner/manual-purchase-words";
import { setManualTerms } from "../../buy/manual/actions";
import { OWNER_READY } from "../../tabs";
import { arrivedAsOrdered, arrivedWithDifferences, bookedByHand, decideExtra, markPaid, saveBankAccount } from "./actions";
import "../../ready/ready.css";
import "./order.css";

export const dynamic = "force-dynamic";

/** Banks Billplz Payment Order pays into most often (SWIFT codes); "Other" takes a typed code. */
const BANKS: [string, string][] = [
  ["MBBEMYKL", "Maybank"], ["CIBBMYKL", "CIMB"], ["PBBEMYKL", "Public Bank"], ["RHBBMYKL", "RHB"], ["HLBBMYKL", "Hong Leong"],
  ["AMMBMYKL", "AmBank"], ["BIMBMYKL", "Bank Islam"], ["BKRMMYKL", "Bank Rakyat"], ["BSNAMYK1", "BSN"], ["UOVBMYKL", "UOB"], ["OCBCMYKL", "OCBC"],
];

/**
 * One order after the Owner's Yes (pic/stockvia-shop-5-negotiation.png 26–27, pic/stockvia-shop-4-purchasing.png
 * 19): the timeline from Yes to paid, transport (none when the Supplier delivers; Lalamove, or "book it in
 * your app" and Booked), "Arrived as ordered / Differences" with a use-by date only for perishables, and the
 * payment for what was accepted.
 */
export default async function OrderPage({ params }: { params: Promise<{ order: string }> }) {
  await requireRole("owner");
  const [{ order }, locale, f] = await Promise.all([params, currentLanguage(), shopFulfilment()]);
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  let j;
  try {
    j = await f.journey(Number(order));
  } catch {
    notFound();
  }
  // A purchase the Owner made by hand (user 2026-12-08): what was agreed, each "to be confirmed" until filled in.
  const manual = await (await shopManualPurchases()).ofOrder(j.orderId).catch(() => null);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });
  // A line priced by the case is worth its agreed amount for the share accepted, as what is owed is (review r2, 4).
  const amountOf = (ingredientId: number, quantity: number, unitPrice: number) => {
    const line = manual?.lines.find((x) => x.ingredientId === ingredientId);
    return line && line.units > 0 ? Math.round((line.amount * quantity / line.units) * 100) / 100 : quantity * unitPrice;
  };
  const when = (at: string | null) => (at ? `${dayWeek(new Date(at).toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" }), locale)} ${timeOf(at, locale)}` : "");
  const step = (name: string) => j.steps.find((s) => s.step === name)!;
  const tr = j.transport;
  const signed = j.delivery?.status === "closed";
  const open = j.status === "confirmed" || j.status === "sent";
  const perishable = j.lines.filter((l) => l.needsExpiry);
  const dateFields = perishable.map((l) => (
    <label key={l.ingredientId} className="order-date">
      {l.usualShelfDays === null ? t("{item}: use by", { item: l.item }) : t("{item}: use by (usual {days} days)", { item: l.item, days: l.usualShelfDays })}
      <input className="field" type="date" name={`expiry-${l.ingredientId}`} defaultValue={l.expiryDefault ?? ""} required={!l.expiryDefault} />
    </label>
  ));

  const transportLine = () => {
    // A purchase made by hand says how it travels itself (review D10): never "the Supplier delivers" beside "We collect".
    if (manual && (!tr || tr.status === "not_needed")) return <p className="caption">{manual.transport ? t(TRANSPORT_WORDS[manual.transport]) : t("To be confirmed")}</p>;
    if (!tr) return <p className="caption">{t(j.supplierDelivers ? "{supplier} delivers: nothing to book" : "Transport is arranged after the order", { supplier: j.supplier })}</p>;
    switch (tr.status) {
      case "not_needed": return <p className="caption">{t("{supplier} delivers: nothing to book", { supplier: j.supplier })}</p>;
      case "waiting": return <p className="caption">{t("Waiting: automatic sending is off. It is booked when you turn it on.")}</p>;
      case "booking": return <p className="caption">{t("Booking with Lalamove…")}</p>;
      case "picked_up": return <p className="caption">{t("The driver picked the goods up")}</p>;
      case "delivered": return <p className="caption">{t("Lalamove delivered it to the shop")}</p>;
      case "booked":
        return (
          <p className="caption">
            {tr.byHand ? t("You booked it in the Lalamove app") : t("{when} pickup at {supplier} · {price}", { when: tr.pickupAt ? when(tr.pickupAt) : t("Now"), supplier: j.supplier, price: tr.price === null ? "" : rm(tr.price) })}
            {tr.shareLink && <> · <a href={tr.shareLink} target="_blank" rel="noreferrer">{t("Track the driver ›")}</a></>}
          </p>
        );
      default:
        return (
          <>
            <p className="caption">{t(tr.status === "cancelled" ? "Lalamove cancelled the trip: book it again" : "Book it yourself")}</p>
            {tr.instructions && <p className="order-note">{tr.instructions}</p>}
            {tr.reason && <p className="caption">{t("Why: {reason}", { reason: tr.reason })}</p>}
            <ActForm action={bookedByHand} label="Booked" busy="Saving…" className="btn primary sm" hidden={{ order: j.orderId }} />
          </>
        );
    }
  };

  const sentAt = step("sent").at;
  const steps: { done: boolean; title: string; detail: ReactNode }[] = [
    { done: step("yes").at !== null, title: t("You said Yes"), detail: <p className="caption">{when(step("yes").at)}</p> },
    { done: step("sent").at !== null, title: sentAt ? t("Order sent") : t("Order not sent yet"), detail: <p className="caption">{when(step("sent").at)}</p> },
    {
      done: !!tr && ["not_needed", "booked", "picked_up", "delivered"].includes(tr.status),
      title: t(tr?.status === "not_needed" || (!tr && j.supplierDelivers) ? "Transport" : "Lalamove car"), detail: transportLine(),
    },
    { done: signed || tr?.status === "delivered", title: t("Arrives at the shop"), detail: <p className="caption">{dayWeek(j.deliverOn, locale)}</p> },
    {
      done: j.payment?.status === "paid", title: t("Signed for, then paid"),
      detail: signed ? <p className="caption">{t("Signed for {when}", { when: when(j.delivery!.at) })}{j.payment?.paidAt ? ` · ${t("paid {when}", { when: when(j.payment.paidAt) })}` : ""}</p> : null,
    },
  ];

  return (
    <main>
      <PageHeader title={t("{supplier} · order {number}", { supplier: j.supplier, number: j.number })} back="/owner/orders?view=suppliers" />
      <div className="page ready-page order-page">
        {/* The delivery check against their words (ticket real-shop/19, screen 53): once it is booked in (review r1, I-2). */}
        {signed && j.status !== "cancelled" && <a className="btn sm" href={`/owner/orders/${j.orderId}/check`}>{t("Check the delivery against their words ›")}</a>}
        <ol className="card white order-steps">
          {steps.map((s, i) => (
            <li key={i} className={s.done ? "done" : ""}>
              <b>{s.title}</b>
              {s.detail}
            </li>
          ))}
        </ol>

        {manual && (
          <section className="card white order-manual">
            <b>{t(manual.placedAs === "telegram" ? "Manual purchase: sent on Telegram, waiting for the Supplier to confirm" : "Manual purchase: recorded as already ordered, no message sent")}</b>
            {open ? (
              // Keyed by what is saved: after a save the form is built again with the new values. Without it the
              // browser reset the selects to their old defaults, and the next save cleared them (review D2).
              <ActForm key={[manual.expectedOn, manual.transport, manual.payment, manual.note].join("|")} action={setManualTerms} label="Save details" busy="Saving…" className="btn sm" hidden={{ order: j.orderId }} formClass="order-manual-form">
                <label>{t("Expected arrival")}{!manual.expectedOn && <small>{t("To be confirmed")}</small>}
                  <input className="field" type="date" name="expectedOn" min={manual.expectedOn && manual.expectedOn < today ? manual.expectedOn : today} defaultValue={manual.expectedOn ?? ""} />
                </label>
                <label>{t("Transport")}
                  <select className="field" name="transport" defaultValue={manual.transport ?? ""}>
                    <option value="">{t("To be confirmed")}</option>
                    {Object.entries(TRANSPORT_WORDS).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                  </select>
                </label>
                <label>{t("Payment method")}
                  <select className="field" name="payment" defaultValue={manual.payment ?? ""}>
                    <option value="">{t("To be confirmed")}</option>
                    {Object.entries(PAYMENT_WORDS).map(([value, label]) => <option key={value} value={value}>{t(label)}</option>)}
                  </select>
                </label>
                <label>{t("Note")}
                  <textarea className="field" name="note" rows={2} maxLength={500} defaultValue={manual.note ?? ""} />
                </label>
                {!manual.expectedOn && <p className="caption">{t("No arrival day is agreed yet: the day shown above is an estimate from this Supplier's usual lead time.")}</p>}
                <p className="caption">{t("The payment method is only what you agreed. It does not mark the order as paid.")}</p>
              </ActForm>
            ) : (
              <p className="caption">
                {t("Transport")}: {manual.transport ? t(TRANSPORT_WORDS[manual.transport]) : t("To be confirmed")} · {t("Payment method")}: {manual.payment ? t(PAYMENT_WORDS[manual.payment]) : t("To be confirmed")}
                {manual.note ? ` · ${manual.note}` : ""}
              </p>
            )}
          </section>
        )}

        {open && j.delivery?.status === "open" && <p className="demo-note">{t("Staff are receiving this delivery now: they finish it on their screen.")}</p>}

        {open && !j.delivery && (
          <section className="card white order-book-in">
            <ul className="order-lines">
              {j.lines.map((l) => (
                <li key={l.ingredientId}>
                  <span>{l.item} × {l.ordered}</span>
                  <span className="caption">{t(l.dateWord)}</span>
                </li>
              ))}
            </ul>
            <ActForm action={arrivedAsOrdered} label="Arrived as ordered" busy="Booking in…" className="btn ready-yes" hidden={{ order: j.orderId }} formClass="act-form order-dates">
              {dateFields}
            </ActForm>
            <details className="order-differences">
              <summary className="btn">{t("Differences")}</summary>
              <ActForm action={arrivedWithDifferences} label="Book in what arrived" busy="Booking in…" className="btn primary sm" hidden={{ order: j.orderId }} formClass="act-form order-dates">
                {j.lines.map((l) => (
                  <fieldset key={l.ingredientId} className="order-diff-line">
                    <legend>{t("{item} (ordered {ordered})", { item: l.item, ordered: l.ordered })}</legend>
                    <label>{t("Arrived")}<input className="field" name={`arrived-${l.ingredientId}`} inputMode="decimal" defaultValue={l.ordered} required /></label>
                    <label>{t("Turned away")}<input className="field" name={`rejected-${l.ingredientId}`} inputMode="decimal" defaultValue={0} /></label>
                  </fieldset>
                ))}
                {dateFields}
              </ActForm>
            </details>
            <p className="caption">{t("Stock goes up by what you accept. Tapping twice changes nothing.")}</p>
          </section>
        )}

        {signed && (
          <section className="card white order-pay">
            <ul className="order-lines">
              {j.lines.map((l) => (
                <li key={l.ingredientId}>
                  <span>{t("{item} · {accepted} of {ordered}", { item: l.item, accepted: l.accepted ?? 0, ordered: l.ordered })}</span>
                  <span>{rm(amountOf(l.ingredientId, l.accepted ?? 0, l.unitPrice))}</span>
                </li>
              ))}
            </ul>
            {j.lines.some((l) => (l.rejected ?? 0) > 0) && (
              <p className="caption">{t("{count} turned away: a Return claim was drafted", { count: j.lines.reduce((n, l) => n + (l.rejected ?? 0), 0) })}</p>
            )}
            <p className="order-due"><b>{t("Due for what you accepted")}</b><b>{rm(j.due ?? 0)}</b></p>
          </section>
        )}

        {signed && j.lines.filter((l) => l.extraHeld > 0).map((l) => (
          <section key={`extra-${l.ingredientId}`} className="card white ready-card gold order-pay order-extra">
            <p><b>{t("{item}: {extra} more than you ordered arrived", { item: l.item, extra: l.extraHeld })}</b></p>
            <p className="caption">{t("Not in stock and not paid until you decide. Payment waits.")}</p>
            <div className="order-extra-actions">
              <ActForm action={decideExtra} label={l.ordered === 0 ? "Keep" : "Keep at the agreed price"} busy="Saving…" className="btn ready-yes" hidden={{ order: j.orderId, item: l.ingredientId, decision: "keep" }} formClass="act-form" />
              <ActForm action={decideExtra} label="Send back" busy="Saving…" className="btn" hidden={{ order: j.orderId, item: l.ingredientId, decision: "return" }} formClass="act-form" />
            </div>
            <p className="caption">{l.ordered === 0
              ? t("Not on the order, so there is no agreed price: settle it with {supplier} if you keep it.", { supplier: j.supplier })
              : t("Keep: {extra} × {price} = {amount} more", { extra: l.extraHeld, price: rm(l.unitPrice), amount: rm(l.extraHeld * l.unitPrice) })}</p>
          </section>
        ))}

        {signed && j.payment && (
          <section className={`card ${j.payment.status === "paid" ? "white" : "white ready-card gold"} order-pay`}>
            {j.payment.status === "paid" ? (
              <p><b>{t("Paid ✓ {amount}", { amount: rm(j.payment.amount) })}</b>{j.payment.bankReference ? ` · ${j.payment.bankReference}` : ""}</p>
            ) : j.payment.status === "submitted" || j.payment.status === "submitting" ? (
              <p><b>{t("Billplz is paying {amount} to {supplier}", { amount: rm(j.payment.amount), supplier: j.supplier })}</b></p>
            ) : j.payment.status === "waiting" ? (
              <p className="caption">{t("Waiting: automatic sending is off. Billplz pays when you turn it on.")}</p>
            ) : (
              <>
                <p><b>{t("Pay {amount} to {supplier}", { amount: rm(j.payment.amount), supplier: j.supplier })}</b></p>
                {j.payment.instructions && <p className="caption">{j.payment.instructions}</p>}
                {j.payment.reason && <p className="caption">{t("Why: {reason}", { reason: j.payment.reason })}</p>}
                <ActForm action={markPaid} label="Paid" busy="Saving…" className="btn ready-yes" hidden={{ order: j.orderId }} formClass="act-form">
                  <label className="caption">{t("Bank reference (optional)")}<input className="field" name="reference" maxLength={60} autoComplete="off" /></label>
                </ActForm>
              </>
            )}
            <p className="caption">{t("Reference {reference}", { reference: j.payment.reference })}</p>
          </section>
        )}

        {j.payoutsOn && j.bankAccount && <p className="caption">{t("Billplz pays into {bank} ···{last4} ({name})", { bank: j.bankAccount.bankCode, last4: j.bankAccount.last4, name: j.bankAccount.accountName })}</p>}
        {j.payoutsOn && !j.bankAccount && (
          <details className="card white order-bank">
            <summary><b>{t("Add {supplier}'s bank account for Billplz", { supplier: j.supplier })}</b></summary>
            <ActForm action={saveBankAccount} label="Save bank details" busy="Saving…" className="btn primary sm" hidden={{ order: j.orderId, supplier: j.supplierId }} formClass="act-form order-dates">
              <label>{t("Bank")}
                <select className="field" name="bankCode" required defaultValue="">
                  <option value="" disabled>{t("Pick the bank")}</option>
                  {BANKS.map(([code, name]) => <option key={code} value={code}>{name}</option>)}
                </select>
              </label>
              <label>{t("Account number")}<input className="field" name="accountNumber" inputMode="numeric" autoComplete="off" required /></label>
              <label>{t("Account holder, as the bank has it")}<input className="field" name="accountName" autoComplete="off" required /></label>
              <p className="caption">{t("Kept encrypted. Only you see the last 4 digits.")}</p>
            </ActForm>
          </details>
        )}
        {!j.payoutsOn && <p className="demo-note">{t("Once Billplz is connected, this is paid automatically when the delivery is signed for.")}</p>}
      </div>
      <TabBar role="owner" active="/owner/orders" ready={OWNER_READY} />
    </main>
  );
}
