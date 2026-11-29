import { BAKE_CHANGE_REASONS } from "../../../packages/screens/index";
import { BakePlanForm } from "../../../ui/bake-plan-form";
import { Icon } from "../../../ui/icons";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { dayLabel, thumb } from "../../../ui/thumbs";
import { demoStore } from "../../demo-store";
import { currentStaffName, requireRole } from "../../session";
import { confirmBakePlan } from "../actions";
import { STAFF_READY } from "../tabs";

export const dynamic = "force-dynamic";

// pic/01 screen 3: change only what differed; a reason is required for each change.
export default async function StaffBakePlanPage() {
  await requireRole("staff");
  const name = await currentStaffName();
  const plan = await (await demoStore()).staff(name).bakePlan();
  const baked = plan.items.reduce((s, i) => s + (i.actual ?? i.planned), 0);
  const header = { title: "Bake plan · today", subtitle: `${dayLabel(plan.date)} · ${name}`, back: "/staff" };

  return (
    <main>
      {plan.confirmed ? (
        <>
          <PageHeader {...header} right={<span className="chip">Done</span>} />
          <div className="page">
            <section className="card black">
              <h2 className="heading with-icon">
                <Icon name="check" size={18} />
                Done for today
              </h2>
              <p className="big" style={{ fontSize: 40, marginTop: 12 }}>
                {baked} <span className="big-unit">pieces baked</span>
              </p>
            </section>
            {plan.shortOf.length > 0 && (
              <section className="card amber" role="status">
                <h2 className="heading with-icon">
                  <Icon name="info" size={18} />
                  Running short
                </h2>
                <p className="body-text" style={{ marginTop: 6 }}>
                  Today&apos;s baking used more {plan.shortOf.join(", ")} than the shop has on record. Tell the owner before tonight&apos;s order.
                </p>
              </section>
            )}
            <ul className="card list" aria-label="Baked today">
              {plan.items.map((i) => (
                <li key={i.product} className="row-item">
                  <div className="row-main">
                    <span className="thumb sm" aria-hidden="true">{thumb(i.product)}</span>
                    <span className="row-name">{i.product}</span>
                    {i.actual !== i.planned && <s className="strike num">{i.planned}</s>}
                    <b className="num">{i.actual}</b>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </>
      ) : (
        <BakePlanForm items={plan.items} reasons={BAKE_CHANGE_REASONS} confirm={confirmBakePlan} header={header} />
      )}
      <TabBar role="staff" active="/staff/bake-plan" ready={STAFF_READY} />
    </main>
  );
}
