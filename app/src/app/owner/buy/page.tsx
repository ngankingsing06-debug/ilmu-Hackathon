import { BuyForm } from "../../../ui/owner/buy-form";
import { EveningSteps } from "../../../ui/owner/evening-steps";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { dayLabel } from "../../../ui/thumbs";
import { demoStore } from "../../demo-store";
import { requireRole } from "../../session";
import { setBuyQuantity } from "../actions";
import { OWNER_READY } from "../tabs";

export const dynamic = "force-dynamic";

// What to buy (pic/05 screen 2): need + buffer − in stock − on the way, in whole packs; totals live.
export default async function OwnerBuyPage() {
  await requireRole("owner");
  const buy = await (await demoStore()).owner().whatToBuy();

  return (
    <main>
      <PageHeader title="What to buy" subtitle={`For ${dayLabel(buy.deliverOn)} · tap to edit`} back="/owner/bake-plan" />
      <EveningSteps at={2} />
      <div className="page">
        <BuyForm buy={buy} setQuantity={setBuyQuantity} />
      </div>
      <TabBar role="owner" active="/owner/bake-plan" ready={OWNER_READY} />
    </main>
  );
}
