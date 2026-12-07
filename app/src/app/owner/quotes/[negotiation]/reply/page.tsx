import { notFound, redirect } from "next/navigation";
import { oldPurchasingPage } from "../../../old-purchasing";
import { EveningSteps } from "../../../../../ui/owner/evening-steps";
import { ReplyReader } from "../../../../../ui/owner/reply-reader";
import { timeOf } from "../../../../../ui/owner/quote-format";
import { PageHeader } from "../../../../../ui/page-header";
import { TabBar } from "../../../../../ui/tabbar";
import { translate } from "../../../../../ui/locale";
import { appStore } from "../../../../store";
import { currentLanguage } from "../../../../language";
import { requireRole } from "../../../../session";
import { readReply, saveReply } from "../../../actions";
import { OWNER_READY } from "../../../tabs";

export const dynamic = "force-dynamic";

// Read a Supplier's reply to the counter-offer (pic/stockvia-quotes-2).
export default async function OwnerReadReplyPage({ params }: { params: Promise<{ negotiation: string }> }) {
  await requireRole("owner");
  oldPurchasingPage();
  const id = Number((await params).negotiation);
  const owner = (await appStore()).owner();
  const [locale, negotiation] = await Promise.all([currentLanguage(), owner.purchasing.negotiation(id).catch(() => null)]);
  if (!negotiation) notFound();
  const sent = negotiation.messages.find((m) => m.direction === "out")?.sentAt ?? null;
  // No reply before the counter-offer went out (review r1, B5). A negotiation decided in another tab
  // stays on this page, so the Owner reads why their reply was not saved (r2, n1).
  if (negotiation.status === "countered" && !sent) redirect(`/owner/quotes/${id}`);
  const title = translate(locale, "Read {supplier}'s reply", { supplier: negotiation.supplier });
  const subtitle = translate(locale, sent ? "About your counter-offer: {item} · {quantity} at {price} (sent {time})" : "About your counter-offer: {item} · {quantity} at {price}", {
    item: negotiation.item, quantity: `${negotiation.quantity} ${negotiation.unit}`, price: `RM ${negotiation.counterOffer.toFixed(2)}`, time: timeOf(sent, locale),
  });

  return (
    <main className="owner-planning">
      <PageHeader title={title} subtitle={subtitle} back={`/owner/quotes/${id}`} />
      <EveningSteps at={3} />
      <div className="page">
        <ReplyReader negotiation={negotiation} reader={negotiation.reader} sampleReplies={negotiation.sampleReplies} read={readReply} save={saveReply} />
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
