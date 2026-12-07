import { EveningSteps } from "../../../ui/owner/evening-steps";
import { oldPurchasingPage } from "../old-purchasing";
import { QuotesCompare } from "../../../ui/owner/quotes-compare";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { dayLabel } from "../../../ui/thumbs";
import { translate } from "../../../ui/locale";
import { appStore } from "../../store";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { acceptOrderAskAsOwner, answerOrderAsk, askForQuote, chooseSupplier, declineOrderAsk, draftCounterOffer, draftOrderAsk, markOrderAskSent, markQuoteRequestSent, reenterOrderAsk, useComparison } from "../actions";
import { OWNER_READY } from "../tabs";

export const dynamic = "force-dynamic";

// Step 3 · Quotes (pic/stockvia-quotes-1): the whole order compared across Suppliers' quotes.
export default async function OwnerQuotesPage() {
  await requireRole("owner");
  oldPurchasingPage();
  const [locale, quotes] = await Promise.all([currentLanguage(), appStore().then((store) => store.owner().purchasing.compare())]);
  const subtitle = translate(locale, "For {date} · the whole order is compared: each supplier's delivery fee is paid once per order", { date: dayLabel(quotes.deliverOn, locale) });

  return (
    <main className="owner-planning">
      <PageHeader title="Compare quotes" subtitle={subtitle} back="/owner/buy" />
      <EveningSteps at={3} />
      <div className="page quotes-page">
        <QuotesCompare quotes={quotes} draftCounterOffer={draftCounterOffer} askForQuote={askForQuote} markQuoteRequestSent={markQuoteRequestSent} applyComparison={useComparison}
          chooseSupplier={chooseSupplier} draftOrderAsk={draftOrderAsk} markOrderAskSent={markOrderAskSent} answerOrderAsk={answerOrderAsk}
          reenterOrderAsk={reenterOrderAsk} acceptOrderAskAsOwner={acceptOrderAskAsOwner} declineOrderAsk={declineOrderAsk} />
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
