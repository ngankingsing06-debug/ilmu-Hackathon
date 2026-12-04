import { EveningSteps } from "../../../../ui/owner/evening-steps";
import { LimitsPanel } from "../../../../ui/owner/limits-panel";
import { PageHeader } from "../../../../ui/page-header";
import { TabBar } from "../../../../ui/tabbar";
import { demoStore } from "../../../demo-store";
import { requireRole } from "../../../session";
import { setItemLimit, setMayNegotiate, setOrderLimit } from "../../actions";
import { OWNER_READY } from "../../tabs";

export const dynamic = "force-dynamic";

// Your limits, before any negotiation (review 2026-12-04 r1, item 4).
export default async function OwnerLimitsPage() {
  await requireRole("owner");
  const limits = await (await demoStore()).owner().purchasing.limits();
  return (
    <main className="owner-planning">
      <PageHeader title="Your limits" subtitle="What the AI Purchasing Assistant may do without asking you" back="/owner/quotes" />
      <EveningSteps at={3} />
      <div className="page">
        <LimitsPanel limits={limits} setItemLimit={setItemLimit} setOrderLimit={setOrderLimit} setMayNegotiate={setMayNegotiate} />
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
