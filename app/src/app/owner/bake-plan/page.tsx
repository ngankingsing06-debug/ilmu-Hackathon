import { EveningSteps } from "../../../ui/owner/evening-steps";
import { PlanForm } from "../../../ui/owner/plan-form";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { dayLabel } from "../../../ui/thumbs";
import { demoStore } from "../../demo-store";
import { requireRole } from "../../session";
import { setPlanned } from "../actions";
import { OWNER_READY } from "../tabs";

export const dynamic = "force-dynamic";

// Tomorrow's Bake Plan (pic/05 screen 1): every change has a reason, an edit shows its consequence.
export default async function OwnerBakePlanPage() {
  await requireRole("owner");
  const plan = await (await demoStore()).owner().tomorrowPlan();
  const weekday = dayLabel(plan.date).slice(0, 3);

  return (
    <main>
      <PageHeader title="Tomorrow's bake plan" subtitle={`${dayLabel(plan.date)} · vs last ${weekday}`} back="/owner" />
      <EveningSteps at={1} />
      <div className="page">
        <PlanForm plan={plan} setPlanned={setPlanned} />
      </div>
      <TabBar role="owner" active="/owner/bake-plan" ready={OWNER_READY} />
    </main>
  );
}
