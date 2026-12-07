import { notFound } from "next/navigation";
import { translate } from "../../../ui/locale";
import { ActForm } from "../../../ui/owner/ready-actions";
import { SupplierOrderCard, type SupplierOrderView } from "../../../ui/owner/ready-to-order";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { shopNegotiation } from "../../store";
import { OWNER_READY } from "../tabs";
import { enterPrices, markOrderSent, pasteReply, sayNo, sayYes } from "./actions";
import "../suppliers/suppliers.css";
import "./ready.css";

export const dynamic = "force-dynamic";

/**
 * Ready to order (pic/stockvia-shop-5-negotiation.png, 25): the best offer per Supplier order, each with the
 * conversation behind it, and the Owner's Yes or No; then what the agent holds for the Owner, the orders
 * still waiting for a reply (paste a WhatsApp reply in), and what was decided lately.
 */
export default async function ReadyToOrderPage() {
  await requireRole("owner");
  const [locale, loop] = await Promise.all([currentLanguage(), shopNegotiation()]);
  if (!loop) notFound();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const board = await loop.board();
  // Every held item, whatever held it, and every item still waiting: the Owner checks or changes the price and the
  // day (the form starts from what was read), and Stockvia decides from them (build review r2: no dead end).
  const typePrices = (o: SupplierOrderView) => {
    const open = o.lines.filter((l) => l.orderedFrom === null && (l.status === "asked" || l.status === "countered" || l.status === "held"));
    if (!open.length) return null;
    const held = o.status === "held";
    return (
      <ActForm action={enterPrices} label={held ? "Save and decide" : "Save the prices"} busy="Saving…" className="btn sm" hidden={{ id: o.id }} formClass="act-form ready-prices">
        <p className="caption">{t(held
          ? "Check the prices and the arrival day, change what is wrong, then save. Stockvia decides from them: if a rule still holds it, you can order at these prices."
          : "Type the prices from their reply. Stockvia decides from them as if it had read them.")}</p>
        {open.map((l) => (
          <label key={l.ingredientId}>
            {t("{item}: RM per {unit}", { item: l.item, unit: l.unit })}
            <input className="field" name={`price-${l.ingredientId}`} inputMode="decimal" autoComplete="off" defaultValue={l.suggested === null ? "" : l.suggested.toFixed(2)} />
          </label>
        ))}
        <label>
          {t("Arrives on (if they said)")}
          <input className="field" type="date" name="arrivesOn" defaultValue={o.arrivesOn ?? ""} />
        </label>
      </ActForm>
    );
  };
  const nothing = !board.ready.length && !board.held.length && !board.waiting.length && !board.done.length;
  return (
    <main>
      <PageHeader title="Ready to order" subtitle={t("Nothing is ordered until you tap Yes.")} back="/owner/buy" />
      <div className="page ready-page">
        {!board.automatic && <p className="demo-note">{t("Automatic sending is off: Stockvia keeps every message waiting. Turn it on in Suppliers.")}</p>}
        {board.reader === "code" && (
          <p className="demo-note">{t("ILMU is not connected: Stockvia reads replies with its own reader, from the names each Supplier uses. The first reply it reads from a Supplier waits for you to check; anything it cannot read waits for you to type.")}</p>
        )}
        {board.reader === "stand-in" && (
          <p className="demo-note">{t("Reading replies is not connected (ILMU) yet: when a reply comes in, you type its prices and Stockvia decides from them.")}</p>
        )}
        {nothing && <p className="caption">{t("No quotes yet. On What to buy, tap Ask Suppliers for quotes.")}</p>}

        {board.ready.length > 0 && (
          <ul className="ready-list">
            {board.ready.map((o) => (
              <SupplierOrderCard key={o.id} o={o} locale={locale} tone="gold" actions={
                <div className="ready-taps">
                  <ActForm action={sayYes} label="Yes, order" busy="Ordering…" className="btn ready-yes sm" hidden={{ id: o.id }} />
                  <ActForm action={sayNo} label="No" busy="…" className="btn sm" hidden={{ id: o.id }} />
                </div>
              } />
            ))}
          </ul>
        )}

        {board.held.length > 0 && (
          <>
            <h2 className="ready-section">{t("For you to decide")}</h2>
            <ul className="ready-list">
              {board.held.map((o) => (
                <SupplierOrderCard key={o.id} o={o} locale={locale} tone="amber" actions={
                  <>
                    {typePrices(o)}
                    <div className="ready-taps">
                      {o.canOrderAnyway
                        ? <ActForm action={sayYes} label="Order at these prices" busy="Ordering…" className="btn sm" hidden={{ id: o.id, anyway: 1 }} />
                        : <span />}
                      <ActForm action={sayNo} label="No" busy="…" className="btn sm" hidden={{ id: o.id }} />
                    </div>
                  </>
                } />
              ))}
            </ul>
          </>
        )}

        {board.waiting.length > 0 && (
          <>
            <h2 className="ready-section">{t("Waiting for their reply")}</h2>
            <ul className="ready-list">
              {board.waiting.map((o) => (
                <SupplierOrderCard key={o.id} o={o} locale={locale} tone="white" actions={
                  <>
                    {o.lastOut?.status === "prepared" ? (
                      <>
                        <p className="caption">{t(o.status === "countered" ? "Counter-offer ready: send it from WhatsApp, then paste their answer here." : "Request ready: send it from WhatsApp, then paste their prices here.")}</p>
                        {o.lastOut.link && <a className="btn primary sm" href={o.lastOut.link} target="_blank" rel="noreferrer">{t("Send it from WhatsApp ›")}</a>}
                      </>
                    ) : o.lastOut?.status === "paused" ? (
                      <p className="caption">{t("Waiting: automatic sending is off. It goes out when you turn it on.")}</p>
                    ) : o.lastOut?.status === "failed" ? (
                      <p className="merchant-form-error">{t("The message could not be sent: open the conversation.")}</p>
                    ) : (
                      <p className="caption">{t(o.status === "countered" ? "Counter-offer sent: waiting for their answer." : "Request sent: waiting for their prices.")}</p>
                    )}
                    {o.channel === "whatsapp" && (
                      <ActForm action={pasteReply} label="Read this reply" busy="Reading…" className="btn sm" hidden={{ id: o.id }} formClass="act-form ready-paste">
                        <label className="caption" htmlFor={`paste-${o.id}`}>{t("They answer on WhatsApp: paste their reply here")}</label>
                        <textarea id={`paste-${o.id}`} className="field" name="text" rows={3} maxLength={4000} required />
                      </ActForm>
                    )}
                    <div className="ready-taps"><span /><ActForm action={sayNo} label="Stop asking" busy="…" className="btn sm" hidden={{ id: o.id }} /></div>
                  </>
                } />
              ))}
            </ul>
          </>
        )}

        {board.done.length > 0 && (
          <>
            <h2 className="ready-section">{t("Decided lately")}</h2>
            <ul className="ready-list">
              {board.done.map((o) => (
                <SupplierOrderCard key={o.id} o={o} locale={locale} tone="white" actions={
                  o.status === "declined" ? <p className="caption">{t("You said No: nothing ordered.")}</p> : (
                    <>
                      <p className="caption">
                        {t(o.order?.status === "sent" ? "Ordered · the order went out"
                          : o.order?.message === "paused" ? "Ordered · the message waits: automatic sending is off"
                          : o.order?.message === "prepared" ? "Ordered · send it from WhatsApp, then tap I sent it"
                          : o.order?.message === "failed" ? "Ordered · the message could not be sent: open the conversation"
                          : "Ordered")}
                      </p>
                      {o.order && <a className="btn sm" href={`/owner/orders/${o.order.id}`}>{t("Transport, delivery and payment ›")}</a>}
                      {o.order?.status === "confirmed" && o.order.message === "prepared" && (
                        <div className="ready-taps">
                          {o.order.link ? <a className="btn sm" href={o.order.link} target="_blank" rel="noreferrer">{t("Send it from WhatsApp ›")}</a> : <span />}
                          <ActForm action={markOrderSent} label="I sent it" busy="…" className="btn sm" hidden={{ id: o.id }} />
                        </div>
                      )}
                    </>
                  )
                } />
              ))}
            </ul>
          </>
        )}
        <p className="demo-note">{t("Every message is kept here. Nothing is ordered until you tap Yes.")}</p>
      </div>
      <TabBar role="owner" active="/owner" ready={OWNER_READY} />
    </main>
  );
}
