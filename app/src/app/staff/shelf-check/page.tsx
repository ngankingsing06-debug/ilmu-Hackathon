import { Text } from "../../../ui/language";
import { translate } from "../../../ui/locale";
import { SHELF_CHANGE_REASONS } from "../../../packages/screens/index";
import { BakePlanForm } from "../../../ui/bake-plan-form";
import { Icon } from "../../../ui/icons";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { dayLabel } from "../../../ui/thumbs";
import { ProductPhoto } from "../../../ui/product-photo";
import { demoStore } from "../../demo-store";
import { currentLanguage } from "../../language";
import { currentStaffName, requireRole } from "../../session";
import { confirmBakePlan } from "../actions";
import { STAFF_READY } from "../tabs";

export const dynamic = "force-dynamic";

// pic/01 screen 3: change only what differed; a reason is required for each change.
export default async function StaffBakePlanPage() {
  await requireRole("staff");
  const [name, locale] = await Promise.all([currentStaffName(), currentLanguage()]);
  const plan = await (await demoStore()).staff(name).bakePlan();
  const counted = plan.items.reduce((s, i) => s + (i.actual ?? i.planned), 0);
  const header = { title: "Shelf check · today", subtitle: `${dayLabel(plan.date, locale)} · ${name}`, back: "/staff" };

  return (
    <main>
      {plan.confirmed ? (
        <>
          <PageHeader {...header} right={<span className="chip"><Text>{"Done"}</Text></span>} />
          <div className="page">
            <section className="card black">
              <h2 className="heading with-icon">
                <Icon name="check" size={18} />
                <Text>{"Done for today"}</Text>
              </h2>
              <p className="big" style={{ fontSize: 40, marginTop: 12 }}>
                {counted} <span className="big-unit"><Text>{"selling packs counted"}</Text></span>
              </p>
            </section>
            <ul className="card list" aria-label={translate(locale, "Shelf counts today")}>
              {plan.items.map((i) => (
                <li key={i.product} className="row-item">
                  <div className="row-main">
                    <span className="thumb sm" aria-hidden="true"><ProductPhoto name={i.product} /></span>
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
        <BakePlanForm items={plan.items} reasons={SHELF_CHANGE_REASONS} confirm={confirmBakePlan} header={header} />
      )}
      <TabBar role="staff" active="/staff/shelf-check" ready={STAFF_READY} />
    </main>
  );
}
