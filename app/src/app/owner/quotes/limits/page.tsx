import { EveningSteps } from "../../../../ui/owner/evening-steps";
import { LimitsPanel } from "../../../../ui/owner/limits-panel";
import { PageHeader } from "../../../../ui/page-header";
import { TabBar } from "../../../../ui/tabbar";
import { appStore, shopNegotiation } from "../../../store";
import { WeeklyCapForm } from "../../../../ui/owner/trust-ladder";
import { currentLanguage } from "../../../language";
import { setWeeklyCap } from "../../suppliers/trust-actions";
import { requireRole } from "../../../session";
import { confirmSuggestedLimits, setItemLimit, setMayNegotiate, setOrderLimit } from "../../actions";
import { OWNER_READY } from "../../tabs";

export const dynamic = "force-dynamic";

// Your limits, before any negotiation (review 2026-12-04 r1, item 4).
export default async function OwnerLimitsPage() {
  await requireRole("owner");
  const limits = await (await appStore()).owner().purchasing.limits();
  // The weekly total for Stockvia's own orders (ticket real-shop/19): only where it orders by itself, the real shop.
  const loop = await shopNegotiation();
  const [trust, locale] = await Promise.all([loop ? loop.trust() : null, currentLanguage()]);
  return (
    <main className="owner-planning">
      <PageHeader title="Your limits" subtitle="What the AI Purchasing Assistant may do without asking you" back="/owner/quotes" />
      <EveningSteps at={3} />
      <div className="page">
        <LimitsPanel limits={limits} setItemLimit={setItemLimit} setOrderLimit={setOrderLimit} setMayNegotiate={setMayNegotiate} confirmSuggested={confirmSuggestedLimits} />
        {trust && <WeeklyCapForm cap={trust.week.cap} spent={trust.week.spent} locale={locale} action={setWeeklyCap} />}
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
