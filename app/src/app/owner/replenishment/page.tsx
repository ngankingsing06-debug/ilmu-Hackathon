import { EveningSteps } from "../../../ui/owner/evening-steps";
import { PlanForm } from "../../../ui/owner/plan-form";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { dayLabel } from "../../../ui/thumbs";
import { localeTags, translate } from "../../../ui/locale";
import { demoStore } from "../../demo-store";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { setPlanned } from "../actions";
import { OWNER_READY } from "../tabs";

export const dynamic = "force-dynamic";

// Tomorrow's Bake Plan (pic/05 screen 1): every change has a reason, an edit shows its consequence.
export default async function OwnerReplenishmentPage() {
  await requireRole("owner");
  const [locale, plan] = await Promise.all([currentLanguage(), demoStore().then((store) => store.owner().tomorrowPlan())]);
  const weekday = locale === "en" ? dayLabel(plan.date).slice(0, 3)
    : new Intl.DateTimeFormat(localeTags[locale], { weekday: "long" }).format(new Date(`${plan.date}T00:00:00`));
  const subtitle = translate(locale, "{date} · vs last {weekday}", { date: dayLabel(plan.date, locale), weekday });

  return (
    <main className="owner-planning">
      <PageHeader title="Tomorrow's replenishment plan" subtitle={subtitle} back="/owner" />
      <EveningSteps at={1} />
      <div className="page">
        <PlanForm plan={plan} setPlanned={setPlanned} />
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
