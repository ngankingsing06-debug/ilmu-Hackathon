import { EveningSteps } from "../../../ui/owner/evening-steps";
import { oldPurchasingPage } from "../old-purchasing";
import { NeedsYou } from "../../../ui/owner/needs-you";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { appStore } from "../../store";
import { requireRole } from "../../session";
import { acceptOrderAskAsOwner, agreeAsOwner, closeNegotiation, declineOrderAsk, orderAtFallback, reenterOrderAsk } from "../actions";
import { OWNER_READY } from "../tabs";

export const dynamic = "force-dynamic";

// Needs you (pic/stockvia-quotes-6): what the AI Purchasing Assistant handed to the Owner.
export default async function OwnerNeedsYouPage() {
  await requireRole("owner");
  oldPurchasingPage();
  const purchasing = (await appStore()).owner().purchasing;
  const [items, held] = await Promise.all([purchasing.needsYou(), purchasing.heldOrderAsks()]);
  return (
    <main className="owner-planning">
      <PageHeader title="Needs you" subtitle="The assistant stopped and handed these to you. Nothing was sent or agreed." back="/owner/quotes" />
      <EveningSteps at={3} />
      <div className="page">
        <NeedsYou items={items} held={held} agreeAsOwner={agreeAsOwner} close={closeNegotiation} orderAtFallback={orderAtFallback}
          reenterOrderAsk={reenterOrderAsk} acceptOrderAskAsOwner={acceptOrderAskAsOwner} declineOrderAsk={declineOrderAsk} />
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
