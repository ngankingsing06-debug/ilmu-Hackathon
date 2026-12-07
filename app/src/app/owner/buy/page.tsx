import { BuyForm } from "../../../ui/owner/buy-form";
import { EveningSteps } from "../../../ui/owner/evening-steps";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { dayLabel } from "../../../ui/thumbs";
import { translate } from "../../../ui/locale";
import Link from "next/link";
import { appStore, shopNegotiation } from "../../store";
import { ActForm } from "../../../ui/owner/ready-actions";
import { askForQuotes, confirmLimits } from "../ready/actions";
import "../ready/ready.css";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { setBuyQuantity, setSeasonBuy } from "../actions";
import { SalesTo, SeasonBanner } from "../../../ui/owner/season-banner";
import { FestivalCards } from "../../../ui/owner/festival-cards";
import { OWNER_READY } from "../tabs";

export const dynamic = "force-dynamic";

// What to buy (pic/05 screen 2): need + buffer − in stock − on the way, in whole packs; totals live.
export default async function OwnerBuyPage() {
  await requireRole("owner");
  const owner = (await appStore()).owner();
  const [locale, buy, applied, loop] = await Promise.all([currentLanguage(), owner.whatToBuy(), owner.purchasing.summary(), shopNegotiation()]);
  // The real shop: the agent asks the Suppliers and negotiates within your limits (ticket real-shop/06).
  const board = loop ? await loop.board() : null;
  // Spec story 23: an item without a limit is never asked; the last price + 10% is ready to confirm here too.
  const pendingLimits = board ? (await owner.purchasing.limits()).items.filter((i) => i.suggested !== null).length : 0;

  return (
    <main className="owner-planning">
      <PageHeader title="What to buy" subtitle={dayLabel(buy.deliverOn, locale)} back="/owner/replenishment" />
      <EveningSteps at={2} />
      <div className="page detail-grid detail-buy">
        {/* Festivals coming up (ticket real-shop/16); ticket 08's banner stays for a season the calendar does not know. */}
        {buy.festivals && <FestivalCards festivals={buy.festivals} locale={locale} setSeasonBuy={setSeasonBuy} />}
        {buy.season && !buy.festivals?.some((f) => f.key !== null && f.festival === buy.season!.festival) && <SeasonBanner season={buy.season} locale={locale} setSeasonBuy={setSeasonBuy} />}
        {buy.salesTo && <SalesTo date={buy.salesTo} locale={locale} />}
        {board && (
          <section className="card white ready-card">
            <b>{translate(locale, "Let Stockvia get the prices")}</b>
            <p className="caption">{translate(locale, "One tap: Stockvia asks each Supplier who sells these items, counters within your limits, and brings you the best offers. Nothing is ordered until you tap Yes.")}</p>
            {pendingLimits > 0 && (
              <>
                <p className="caption">{translate(locale, pendingLimits === 1 ? "1 item has no limit yet, so it is not asked. Its suggested limit is its last price + 10%." : "{count} items have no limit yet, so they are not asked. Their suggested limits are their last price + 10%.", { count: pendingLimits })}</p>
                <ActForm action={confirmLimits} label="Confirm suggested limits" busy="Saving…" className="btn sm" />
                <Link className="caption" href="/owner/quotes/limits">{translate(locale, "See or change the limits")}</Link>
              </>
            )}
            <ActForm action={askForQuotes} label="Ask Suppliers for quotes" busy="Asking…" className="btn ready-yes sm" />
            {(board.ready.length + board.held.length + board.waiting.length) > 0 && (
              <Link className="btn sm" href="/owner/ready">
                {translate(locale, "Ready to order: {ready} · for you: {held} · waiting: {waiting}", { ready: board.ready.length, held: board.held.length, waiting: board.waiting.length })}
              </Link>
            )}
          </section>
        )}
        {loop && (
          <Link className="card white ready-home" href="/owner/buy/month">
            <b>{translate(locale, "Monthly buy plan")}</b>
            <span className="caption">{translate(locale, "Next month by Supplier: expected sales + safety stock − stock on the 1st, in packs.")}</span>
          </Link>
        )}
        <BuyForm buy={buy} setQuantity={setBuyQuantity} quotesPending={applied === null && !board} readyNext={board !== null} />
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
