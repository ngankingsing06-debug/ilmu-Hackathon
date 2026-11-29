import { TrackingList } from "../../../ui/owner/tracking-list";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { demoStore } from "../../demo-store";
import { requireRole } from "../../session";
import { markPaid, recordReply, returnOutcome } from "../actions";
import { OWNER_READY } from "../tabs";

export const dynamic = "force-dynamic";

// Orders & returns (pic/06 screen 3): every order and Return, reachable any time from the tab bar.
export default async function OwnerOrdersPage() {
  await requireRole("owner");
  const tracking = await (await demoStore()).owner().tracking();

  return (
    <main>
      <PageHeader title="Orders & returns" subtitle={`${tracking.sentTonight} sent tonight · ${tracking.skippedTonight} skipped`} />
      <div className="page">
        <TrackingList initial={tracking} reply={recordReply} paid={markPaid} outcome={returnOutcome} />
      </div>
      <TabBar role="owner" active="/owner/orders" ready={OWNER_READY} />
    </main>
  );
}
