import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { translate } from "../../../../../../ui/locale";
import { rm } from "../../../../../../ui/owner/format";
import { ConfirmedAct } from "../../../../../../ui/owner/manual-purchase-actions";
import { PAYMENT_WORDS, TRANSPORT_WORDS } from "../../../../../../ui/owner/manual-purchase-words";
import { dayWeek } from "../../../../../../ui/owner/quote-format";
import { ActForm } from "../../../../../../ui/owner/ready-actions";
import { PageHeader } from "../../../../../../ui/page-header";
import { TabBar } from "../../../../../../ui/tabbar";
import { currentLanguage } from "../../../../../language";
import { requireRole } from "../../../../../session";
import { shopManualPurchases } from "../../../../../store";
import { OWNER_READY } from "../../../../tabs";
import { recordManualPurchase, removeManualPurchase, sendManualPurchase } from "../../actions";
import "../../../../ready/ready.css";
import "../../../buy.css";

export const dynamic = "force-dynamic";

/**
 * Review a manual purchase before it goes out (user 2026-12-08): the Supplier, every line, the total and what is
 * agreed about the delivery; then Send via Telegram, or Record as already ordered. Neither pays or books transport.
 */
export default async function ReviewManualPurchasePage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("owner");
  const [{ id }, locale, manual] = await Promise.all([params, currentLanguage(), shopManualPurchases()]);
  const p = await manual.get(Number(id)).catch(() => null);
  if (!p) notFound();
  if (p.orderId !== null) redirect(`/owner/orders/${p.orderId}`);
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const pending = <span className="manual-pending">{t("To be confirmed")}</span>;
  const count = (value: number) => String(Math.round(value * 1000) / 1000);
  // A line at RM 0 is almost always a price nobody typed (ILMU's draft with no price on record): review D8.
  const free = p.lines.filter((l) => l.price === 0).map((l) => l.item);

  return (
    <main className="owner-planning buy-page">
      <PageHeader title="Review purchase" subtitle={p.supplier} back={`/owner/buy/manual/${p.id}`} />
      <div className="page manual-page">
        {p.state === "failed" && (
          <p className="card manual-alert" role="status">
            <b>{t("The last send failed. The draft is kept.")}</b>
            {p.failure && <span>{t("Why: {reason}", { reason: t(p.failure) })}</span>}
          </p>
        )}
        {p.state === "unknown" && (
          <p className="card manual-alert" role="status">
            <b>{t("The last send got no answer.")}</b>
            <span>{t(p.failure ?? "The message may or may not have reached the Supplier. Check your conversation with them before you send again.")}</span>
            <Link href={`/owner/suppliers/${p.supplierId}`}>{t("Open the conversation ›")}</Link>
          </p>
        )}
        {p.state === "sending" && <p className="card manual-alert" role="status"><b>{t("This purchase is being sent. Refresh in a moment.")}</b></p>}

        {free.length > 0 && (
          <p className="card manual-alert" role="status">
            <b>{t("These items have no price (RM 0): {items}", { items: free.join(", ") })}</b>
            <span>{t("Type the price before you send this on Telegram. You can still record an order you already placed.")}</span>
            <Link href={`/owner/buy/manual/${p.id}`}>{t("Edit draft")} ›</Link>
          </p>
        )}
        <section className="card white manual-card">
          <div className="manual-review-head">
            <div><span className="caption">{t("Supplier")}</span><b>{p.supplier}</b></div>
            <span className="manual-chip" data-on={p.telegram}>{t(p.telegram ? "Telegram connected" : "Not on Telegram")}</span>
          </div>
          <table className="manual-table">
            <thead><tr><th>{t("Item")}</th><th>{t("Quantity")}</th><th>{t("Price")}</th><th>{t("Subtotal")}</th></tr></thead>
            <tbody>
              {p.lines.map((l) => (
                <tr key={l.ingredientId}>
                  <td><b>{l.item}</b></td>
                  <td>
                    {l.enteredAs === "case" ? t("{count} case(s) of {size} {unit}", { count: count(l.quantity), size: count(l.caseSize), unit: l.unit }) : `${count(l.quantity)} ${l.unit}`}
                    {l.enteredAs === "case" && <small>{t("= {units} {unit} into stock", { units: count(l.units), unit: l.unit })}</small>}
                  </td>
                  <td className="num">{l.enteredAs === "case" ? t("{price} per case", { price: rm(l.price) }) : t("{price} per {unit}", { price: rm(l.price), unit: l.unit })}</td>
                  <td className="num"><b>{rm(l.amount)}</b></td>
                </tr>
              ))}
            </tbody>
            <tfoot><tr><td colSpan={3}>{t("Total")}</td><td className="num"><b>{rm(p.total)}</b></td></tr></tfoot>
          </table>
        </section>

        <section className="card white manual-card">
          <b className="manual-label">{t("Delivery details")}</b>
          <dl className="manual-terms-list">
            <div><dt>{t("Expected arrival")}</dt><dd>{p.expectedOn ? dayWeek(p.expectedOn, locale) : pending}</dd></div>
            <div><dt>{t("Transport")}</dt><dd>{p.transport ? t(TRANSPORT_WORDS[p.transport]) : pending}</dd></div>
            <div><dt>{t("Payment method")}</dt><dd>{p.payment ? t(PAYMENT_WORDS[p.payment]) : pending}</dd></div>
            <div><dt>{t("Note")}</dt><dd>{p.note ?? "–"}</dd></div>
          </dl>
          <p className="caption">{t("Sending or recording does not pay the Supplier or book transport.")}</p>
        </section>

        {p.state !== "sending" && (
          <div className="manual-acts">
            <ConfirmedAct action={sendManualPurchase} id={p.id} primary again={p.state === "unknown"}
              title="Send via Telegram" why="Stockvia sends this purchase to the Supplier's Telegram chat. It then shows under Orders › Purchases as sent, waiting for the Supplier to confirm."
              confirm={p.state === "unknown" ? "I checked the conversation: the Supplier did not get it. Send it again." : "I checked the items and the total. Send this purchase to the Supplier."}
              label="Send via Telegram" busy="Sending…"
              disabled={!p.telegram ? "This Supplier has not connected Telegram. Use Record as already ordered." : free.length ? "Type the missing price first: an order at RM 0 is not sent." : null} />
            <ConfirmedAct action={recordManualPurchase} id={p.id}
              title="Record as already ordered" why="For an order you already placed by phone, WhatsApp or in person. Stockvia records it under Orders › Purchases and sends no message."
              confirm="I already placed this order with the Supplier myself." label="Record as already ordered" busy="Recording…" />
          </div>
        )}

        <div className="manual-foot">
          <Link className="btn sm" href={`/owner/buy/manual/${p.id}`}>{t("Edit draft")}</Link>
          {p.state !== "sending" && <ActForm action={removeManualPurchase} label="Delete draft" busy="Deleting…" className="btn sm manual-delete" hidden={{ id: p.id }} />}
        </div>
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
