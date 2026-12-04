import { BuyForm } from "../../../ui/owner/buy-form";
import { EveningSteps } from "../../../ui/owner/evening-steps";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { dayLabel } from "../../../ui/thumbs";
import { translate } from "../../../ui/locale";
import { demoStore } from "../../demo-store";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { setBuyQuantity } from "../actions";
import { OWNER_READY } from "../tabs";

export const dynamic = "force-dynamic";

// What to buy (pic/05 screen 2): need + buffer − in stock − on the way, in whole packs; totals live.
export default async function OwnerBuyPage() {
  await requireRole("owner");
  const owner = (await demoStore()).owner();
  const [locale, buy, applied] = await Promise.all([currentLanguage(), owner.whatToBuy(), owner.purchasing.summary()]);

  return (
    <main className="owner-planning">
      <PageHeader title="What to buy" subtitle={translate(locale, "For {date} · tap to edit", { date: dayLabel(buy.deliverOn, locale) })} back="/owner/replenishment" />
      <EveningSteps at={2} />
      <div className="page detail-grid detail-buy">
        <BuyForm buy={buy} setQuantity={setBuyQuantity} quotesPending={applied === null} />
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
