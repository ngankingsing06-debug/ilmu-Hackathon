import { notFound } from "next/navigation";
import { translate } from "../../../../../ui/locale";
import { rm } from "../../../../../ui/owner/format";
import { dayWeek, timeOf } from "../../../../../ui/owner/quote-format";
import { DeliveryCheckForm, ReadyMessage } from "../../../../../ui/owner/trust-actions";
import { PageHeader } from "../../../../../ui/page-header";
import { TabBar } from "../../../../../ui/tabbar";
import { currentLanguage } from "../../../../language";
import { requireRole } from "../../../../session";
import { shopNegotiation } from "../../../../store";
import { OWNER_READY } from "../../../tabs";
import { sendToSupplier } from "../../../suppliers/actions";
import { checkDelivery } from "../../../suppliers/trust-actions";
import "../../../ready/ready.css";
import "../../../suppliers/suppliers.css";
import "../../../../../ui/owner/trust.css";

export const dynamic = "force-dynamic";

const VERDICT_WORDS = {
  matched: "matched the order ✓",
  read_wrong: "Stockvia read it wrong",
  changed: "they changed it or sent less",
} as const;

/**
 * Check a delivery against their words (pic/stockvia-shop-9-trust-and-waste.png, 53; ADR-0014): the order (what
 * Stockvia read), what the Supplier wrote and the delivery note side by side; the outcome pre-selected, the Owner
 * confirms. Owner only: Staff count what came on Receive and never see prices.
 */
export default async function DeliveryCheckPage({ params }: { params: Promise<{ order: string }> }) {
  await requireRole("owner");
  const [{ order }, locale, loop] = await Promise.all([params, currentLanguage(), shopNegotiation()]);
  const id = Number(order);
  if (!loop || !Number.isSafeInteger(id) || id <= 0) notFound();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const check = await loop.deliveryCheck(id).catch(() => null);
  if (!check) notFound();
  const when = (at: string) => `${dayWeek(new Date(at).toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" }), locale)} ${timeOf(at, locale)}`;
  return (
    <main>
      <PageHeader title={t("Check {supplier}'s delivery", { supplier: check.supplier })} subtitle={t("{number} · delivery {day}", { number: check.number, day: dayWeek(check.deliverOn, locale) })} back={`/owner/orders/${check.orderId}`} />
      <div className="page suppliers-page">
        <p className="caption">{t(check.placedBy === "agent"
          ? "Ordered by Stockvia without your Yes: the order, their words and the delivery note side by side."
          : "The order, their words and the delivery note side by side.")}</p>
        <section className="card white" aria-label={t("{supplier} wrote", { supplier: check.supplier })}>
          <h2 className="heading">{t("{supplier} wrote", { supplier: check.supplier })}</h2>
          {check.words.length ? check.words.map((w, i) => (
            <p key={i} className="thread-text trust-message">“{w.text}” <span className="caption">· {when(w.at)}</span></p>
          )) : <p className="caption">{t("No words from them in this round.")}</p>}
        </section>
        {check.refusal ? (
          <p className="card amber caption" role="status">{t(check.refusal)}</p>
        ) : check.checked ? (
          <>
          <ul className="supplier-list">
            {check.lines.map((l) => (
              <li key={l.ingredientId} className={`card ${l.verdict === "matched" ? "white" : "amber"} trust-card`}>
                <div className="connection-head"><b>{l.item}</b><span className="num">{l.delivered === null ? "" : rm(l.delivered)}</span></div>
                <p className="caption">{t("Ordered at {price}", { price: rm(l.ordered) })} · {l.verdict ? t(VERDICT_WORDS[l.verdict]) : ""}</p>
              </li>
            ))}
            <li className="caption">{t("This delivery is checked already")}</li>
          </ul>
          {/* The message the check made ready stays here to send after Confirm (review r1, I-1). */}
          {check.message && <ReadyMessage supplierId={check.message.supplierId} text={check.message.text} send={sendToSupplier} />}
          </>
        ) : (
          <DeliveryCheckForm orderId={check.orderId} supplier={check.supplier} lines={check.lines} counts={check.placedBy === "agent"} action={checkDelivery} send={sendToSupplier} />
        )}
      </div>
      <TabBar role="owner" active="/owner/orders" ready={OWNER_READY} />
    </main>
  );
}
