import { TrackingList } from "../../../ui/owner/tracking-list";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { translate } from "../../../ui/locale";
import { demoStore } from "../../demo-store";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { markPaid, recordReply, returnOutcome, setMonthlyTerms } from "../actions";
import { OWNER_READY } from "../tabs";

export const dynamic = "force-dynamic";

// Orders & returns (pic/06 screen 3): every order and Return, reachable any time from the tab bar.
export default async function OwnerOrdersPage() {
  await requireRole("owner");
  const [locale, tracking] = await Promise.all([currentLanguage(), demoStore().then((store) => store.owner().tracking())]);

  return (
    <main>
      <PageHeader title="Orders & returns" subtitle={translate(locale, "{sent} sent tonight · {skipped} skipped", { sent: tracking.sentTonight, skipped: tracking.skippedTonight })} />
      <div className="page detail-grid detail-orders">
        <TrackingList initial={tracking} reply={recordReply} paid={markPaid} terms={setMonthlyTerms} outcome={returnOutcome} />
      </div>
      <TabBar role="owner" active="/owner/orders" ready={OWNER_READY} />
    </main>
  );
}
