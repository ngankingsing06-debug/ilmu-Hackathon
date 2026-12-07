import { EveningSteps } from "../../../ui/owner/evening-steps";
import { PlanForm } from "../../../ui/owner/plan-form";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { dayLabel } from "../../../ui/thumbs";
import { localeTags, translate } from "../../../ui/locale";
import { appStore } from "../../store";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { setPlanned } from "../actions";
import { OWNER_READY } from "../tabs";

export const dynamic = "force-dynamic";

// Tomorrow's Bake Plan (pic/05 screen 1): every change has a reason, an edit shows its consequence.
export default async function OwnerReplenishmentPage({ searchParams }: {
  searchParams: Promise<{ updated?: string | string[]; focus?: string | string[] }>;
}) {
  await requireRole("owner");
  const [locale, plan, query] = await Promise.all([currentLanguage(), appStore().then((store) => store.owner().tomorrowPlan()), searchParams]);
  const updated = typeof query?.updated === "string" && /^\d{1,16}$/.test(query.updated) ? query.updated : plan.date;
  const focus = typeof query?.focus === "string" && plan.items.some((item) => item.product === query.focus) ? query.focus : undefined;
  const weekday = locale === "en" ? dayLabel(plan.date).slice(0, 3)
    : new Intl.DateTimeFormat(localeTags[locale], { weekday: "long" }).format(new Date(`${plan.date}T00:00:00`));
  const subtitle = translate(locale, "{date} · vs last {weekday}", { date: dayLabel(plan.date, locale), weekday });

  return (
    <main className="owner-planning">
      <PageHeader title="Tomorrow's restock plan" subtitle={subtitle} back="/owner" />
      <EveningSteps at={1} />
      <div className="page">
        <PlanForm key={updated} plan={plan} focus={focus} setPlanned={setPlanned} />
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
