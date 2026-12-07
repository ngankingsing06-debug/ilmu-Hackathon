import { ManualPurchaseForm } from "../../../../../ui/owner/manual-purchase-form";
import { PageHeader } from "../../../../../ui/page-header";
import { TabBar } from "../../../../../ui/tabbar";
import { requireRole } from "../../../../session";
import { shopManualPurchases } from "../../../../store";
import { OWNER_READY } from "../../../tabs";
import { saveManualPurchase } from "../actions";
import "../../../ready/ready.css";
import "../../buy.css";

export const dynamic = "force-dynamic";

/** New purchase (user 2026-12-08): the Owner's own Supplier, items and quantities, without the suggested list. */
export default async function NewManualPurchasePage() {
  await requireRole("owner");
  const choices = await (await shopManualPurchases()).choices();
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });
  return (
    <main className="owner-planning buy-page">
      <PageHeader title="New purchase" subtitle="Pick the Supplier, the items and the quantities yourself." back="/owner/buy" />
      <div className="page manual-page">
        <ManualPurchaseForm choices={choices} draft={null} today={today} save={saveManualPurchase} />
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
