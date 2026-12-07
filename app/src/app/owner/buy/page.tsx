import { BuyForm } from "../../../ui/owner/buy-form";
import { EveningSteps } from "../../../ui/owner/evening-steps";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { dayLabel } from "../../../ui/thumbs";
import { translate } from "../../../ui/locale";
import Link from "next/link";
import { Icon } from "../../../ui/icons";
import { appStore, shopManualPurchases, shopNegotiation } from "../../store";
import { rm } from "../../../ui/owner/format";
import { removeManualPurchase } from "./manual/actions";
import { ActForm } from "../../../ui/owner/ready-actions";
import { askForQuotes, confirmLimits } from "../ready/actions";
import "../ready/ready.css";
import "./buy.css";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { confirmFestival, setBuyQuantity, setSeasonBuy } from "../actions";
import { SalesTo, SeasonBanner } from "../../../ui/owner/season-banner";
import { FestivalCards } from "../../../ui/owner/festival-cards";
import { OWNER_READY } from "../tabs";

export const dynamic = "force-dynamic";

// What to buy (pic/05 screen 2): need + buffer − in stock − on the way, in whole packs; totals live.
export default async function OwnerBuyPage() {
  await requireRole("owner");
  const owner = (await appStore()).owner();
  const [locale, buy, loop, manual] = await Promise.all([currentLanguage(), owner.whatToBuy(), shopNegotiation(), shopManualPurchases()]);
  // Purchases the Owner is building by hand (user 2026-12-08): drafts stay here until sent or recorded.
  const drafts = await manual.drafts();
  // The agent asks the Suppliers and negotiates within your limits (ticket real-shop/06).
  const board = await loop.board();
  // Spec story 23: an item without a limit is never asked; the last price + 10% is ready to confirm here too.
  const pendingLimits = (await owner.purchasing.limits()).items.filter((i) => i.suggested !== null).length;

  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);

  // Drawn to the user's mockup in plain words (2026-12-07): Seasonal stock, Get best prices, Monthly plan.
  return (
    <main className="owner-planning buy-page">
      <PageHeader title="Buy stock" subtitle={dayLabel(buy.deliverOn, locale)} back="/owner/replenishment"
        right={<Link className="btn ready-yes sm new-purchase" href="/owner/buy/manual/new"><Icon name="plus" size={18} />{t("New purchase")}</Link>} />
      <EveningSteps at={2} />
      <div className="page detail-grid detail-buy">
        {/* Festivals coming up (ticket real-shop/16); ticket 08's banner stays for a season the calendar does not know. */}
        {buy.festivals && <FestivalCards festivals={buy.festivals} locale={locale} setSeasonBuy={setSeasonBuy} confirmFestival={confirmFestival} />}
        {buy.season && !buy.festivals?.some((f) => f.key !== null && f.festival === buy.season!.festival) && <SeasonBanner season={buy.season} locale={locale} setSeasonBuy={setSeasonBuy} />}
        {buy.salesTo && <SalesTo date={buy.salesTo} locale={locale} />}
        <section className="card white prices-card" aria-labelledby="prices-title">
          <div className="prices-head">
            <span className="prices-icon" aria-hidden="true"><Icon name="sparkle" size={20} /></span>
            <div>
              <h2 id="prices-title" className="prices-title">{t("Get best prices")}</h2>
              <p className="caption">{t("Stockvia gets quotes and negotiates within your limits.")}</p>
            </div>
          </div>
          {pendingLimits > 0 && (
            <div className="prices-limits" data-ilmu="buy.limits">
              <b>{t(pendingLimits === 1 ? "1 item needs a price limit" : "{count} items need price limits", { count: pendingLimits })}</b>
              <span className="caption">{t("Suggested limit: last price + 10%")}</span>
              <span className="caption">{t("Items without a limit are not asked.")}</span>
            </div>
          )}
          {pendingLimits > 0 && (
            <div className="prices-limit-btns">
              <Link className="btn sm" href="/owner/quotes/limits">{t("Edit limits")}</Link>
              <ActForm action={confirmLimits} label="Approve limits" busy="Saving…" className="btn sm" mark="buy.approve-limits" />
            </div>
          )}
          <ActForm action={askForQuotes} label="Get quotes" busy="Asking…" className="btn ready-yes sm" mark="buy.get-quotes" />
          {(board.ready.length + board.held.length + board.waiting.length) > 0 && (
            <Link className="btn sm" href="/owner/ready">
              {t("Review order: {ready} ready · {held} need you · {waiting} waiting", { ready: board.ready.length, held: board.held.length, waiting: board.waiting.length })}
            </Link>
          )}
          <p className="caption prices-promise"><Icon name="shield" size={15} />{t("No orders without your approval.")}</p>
        </section>
        {drafts.length > 0 && (
          <section className="card white manual-drafts" aria-labelledby="manual-drafts-title">
            <h2 id="manual-drafts-title" className="prices-title">{t("Purchase drafts")}</h2>
            <p className="caption">{t("Not sent yet. A draft is not under Orders › Purchases and is not counted as on the way or to pay.")}</p>
            <ul>
              {drafts.map((d) => (
                <li key={d.id}>
                  <div className="manual-draft-text">
                    <b>{d.supplier}</b>
                    <span className="caption">{t(d.lines.length === 1 ? "1 item" : "{count} items", { count: d.lines.length })} · {rm(d.total)}</span>
                    {d.state === "failed" && <span className="manual-chip" data-tone="bad">{t("Send failed")}</span>}
                    {d.state === "unknown" && <span className="manual-chip" data-tone="bad">{t("Send unclear: check the conversation")}</span>}
                    {d.state === "sending" && <span className="manual-chip">{t("Sending…")}</span>}
                  </div>
                  <div className="manual-draft-btns">
                    <Link className="btn sm" href={`/owner/buy/manual/${d.id}`}>{t("Edit")}</Link>
                    <Link className="btn sm" href={`/owner/buy/manual/${d.id}/review`}>{t("Review")}</Link>
                    {d.state !== "sending" && <ActForm action={removeManualPurchase} label="Delete" busy="Deleting…" className="btn sm manual-delete" hidden={{ id: d.id }} />}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}
        <Link className="card white month-link" href="/owner/buy/month">
          <span>
            <b>{t("Monthly plan")}</b>
            <span className="caption">{t("What to buy for next month, by Supplier.")}</span>
          </span>
          <Icon name="right" />
        </Link>
        <BuyForm buy={buy} setQuantity={setBuyQuantity} />
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
