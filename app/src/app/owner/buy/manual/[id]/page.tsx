import { notFound, redirect } from "next/navigation";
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

/** A manual purchase's draft, opened again to edit. Once ordered it is a purchase order: its own page. */
export default async function EditManualPurchasePage({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("owner");
  const manual = await shopManualPurchases();
  const draft = await manual.get(Number((await params).id)).catch(() => null);
  if (!draft) notFound();
  if (draft.orderId !== null) redirect(`/owner/orders/${draft.orderId}`);
  if (draft.state === "sending") redirect(`/owner/buy/manual/${draft.id}/review`);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kuala_Lumpur" });
  return (
    <main className="owner-planning buy-page">
      <PageHeader title="Edit purchase draft" subtitle={draft.supplier} back="/owner/buy" />
      <div className="page manual-page">
        <ManualPurchaseForm choices={await manual.choices()} draft={draft} today={today} save={saveManualPurchase} />
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
