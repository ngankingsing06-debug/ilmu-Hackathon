import { notFound } from "next/navigation";
import { oldPurchasingPage } from "../../old-purchasing";
import { EveningSteps } from "../../../../ui/owner/evening-steps";
import { NegotiationView } from "../../../../ui/owner/negotiation-view";
import { PageHeader } from "../../../../ui/page-header";
import { TabBar } from "../../../../ui/tabbar";
import { dayLabel } from "../../../../ui/thumbs";
import { translate } from "../../../../ui/locale";
import { appStore } from "../../../store";
import { currentLanguage } from "../../../language";
import { requireRole } from "../../../session";
import { acceptOffer, agreeAsOwner, closeNegotiation, decideMyself, markCounterSent, orderAtFallback, setItemLimit, setMayNegotiate, setOrderLimit } from "../../actions";
import { OWNER_READY } from "../../tabs";

export const dynamic = "force-dynamic";

// One negotiation and the Owner's limits (pic/stockvia-quotes-3).
export default async function OwnerNegotiationPage({ params }: { params: Promise<{ negotiation: string }> }) {
  await requireRole("owner");
  oldPurchasingPage();
  const id = Number((await params).negotiation);
  const owner = (await appStore()).owner();
  const [locale, negotiation] = await Promise.all([currentLanguage(), owner.purchasing.negotiation(id).catch(() => null)]);
  if (!negotiation) notFound();
  const title = translate(locale, "Negotiation: {item}", { item: negotiation.item });
  const subtitle = translate(locale, "With {supplier} · {quantity} for {date}", {
    supplier: negotiation.supplier, quantity: `${negotiation.quantity} ${negotiation.unit}`, date: dayLabel(negotiation.deliverOn, locale),
  });

  return (
    <main className="owner-planning">
      <PageHeader title={title} subtitle={subtitle} back="/owner/quotes" />
      <EveningSteps at={3} />
      <div className="page">
        <NegotiationView negotiation={negotiation} markSent={markCounterSent} accept={acceptOffer} decideMyself={decideMyself} agreeAsOwner={agreeAsOwner}
          close={closeNegotiation} orderAtFallback={orderAtFallback} setItemLimit={setItemLimit} setOrderLimit={setOrderLimit} setMayNegotiate={setMayNegotiate} />
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
