import Link from "next/link";
import { wasteReasonsFor } from "../../packages/screens/index";
import { Icon } from "../../ui/icons";
import { TabBar } from "../../ui/tabbar";
import { ThrowAway } from "../../ui/throw-away";
import { dayLabel, shortDay, thumb } from "../../ui/thumbs";
import { demoStore } from "../demo-store";
import { currentStaffName, requireRole } from "../session";
import { throwAway } from "./actions";
import { STAFF_READY } from "./tabs";

export const dynamic = "force-dynamic";

// Staff home (pic/01 screen 2): only what to do today: bake plan, Deliveries, use first.
export default async function StaffHomePage() {
  await requireRole("staff");
  const staff = (await demoStore()).staff(await currentStaffName());
  const [home, deliveries] = await Promise.all([staff.home(), staff.receiving.today()]);
  const toCheck = deliveries.filter((d) => d.state !== "done");

  return (
    <main>
      <header className="header">
        <div>
          <h1 className="title">Morning, {home.staffName}</h1>
          <p className="caption">{dayLabel(home.today)} · Staff</p>
        </div>
        <Link href="/staff/switch" className="chip-select line right">
          Switch
        </Link>
      </header>
      <div className="page">
        <section className="card black">
          <div className="card-head">
            <h2 className="heading with-icon">
              <Icon name="bread" size={18} />
              Today&apos;s bake plan
            </h2>
            <span className="chip">{home.bakePlan.products} products</span>
          </div>
          <p className="big" style={{ fontSize: 40, marginTop: 12 }}>
            {home.bakePlan.total} <span className="big-unit">pieces</span>
          </p>
          <p className="on-black-muted" style={{ marginTop: 6 }}>
            {home.bakePlan.confirmed ? "Done for today. Thank you!" : "Bake as planned, then tap once. Change only what was different."}
          </p>
          <Link href="/staff/bake-plan" className="btn inverse sm" style={{ marginTop: 14 }}>
            {home.bakePlan.confirmed ? "See what was baked" : "Open bake plan"} <Icon name="right" />
          </Link>
        </section>

        <section className="card">
          <div className="card-head">
            <h2 className="heading with-icon">
              <Icon name="truck" size={18} />
              Deliveries today
            </h2>
            <span className="chip">{toCheck.length === 0 ? "all checked" : `${toCheck.length} to check`}</span>
          </div>
          <ul className="list deliveries">
            {deliveries.map((d) => (
              <li key={d.key} className="row-item">
                <Link href={`/staff/receive/${d.key}`} className="row-main">
                  <span className="thumb" aria-hidden="true">{thumb(d.items[0]?.ingredient ?? "")}</span>
                  <span className="row-name">
                    {d.supplier}
                    <span className="caption" style={{ display: "block" }}>
                      {d.items.map((i) => i.ingredient).join(", ")}
                    </span>
                  </span>
                  <span className={d.state === "in_progress" ? "chip solid" : "chip"}>
                    {d.state === "done" ? "Checked" : d.state === "in_progress" ? "Continue" : "Check"}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="card">
          <h2 className="heading with-icon">
            <Icon name="clock" size={18} />
            Use first
          </h2>
          {home.useFirst.length === 0 ? (
            <p className="caption" style={{ marginTop: 8 }}>Nothing expires in the next 3 days.</p>
          ) : (
            <ul className="list">
              {home.useFirst.map((l) => {
                // One row per lot: the same ingredient can come twice with different dates.
                const lot = l.daysLeft < 0 ? `expired ${shortDay(l.expiryDate)}` : l.daysLeft === 0 ? "expires today" : `expires ${shortDay(l.expiryDate)}`;
                const thrown = home.thrownToday.find((t) => t.ingredient === l.ingredient && t.expiryDate === l.expiryDate);
                return (
                  <li key={`${l.ingredient}-${l.expiryDate}`} className="row-item">
                    <ThrowAway
                      ingredient={l.ingredient}
                      expiryDate={l.expiryDate}
                      lot={lot}
                      unit={l.unit}
                      // "Expired" only once the date has come (r6 nit 3); the server refuses it too.
                      reasons={wasteReasonsFor(l.expiryDate, home.today)}
                      thrownReason={thrown?.reason ?? null}
                      throwAway={throwAway}
                    >
                      <span className="thumb" aria-hidden="true">{thumb(l.ingredient)}</span>
                      <span className="row-name">
                        {l.ingredient}
                        <span className="caption" style={{ display: "block" }}>
                          {l.daysLeft > 0 ? `${lot} · ${l.daysLeft} day${l.daysLeft === 1 ? "" : "s"} left` : lot}
                        </span>
                      </span>
                    </ThrowAway>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
      <TabBar role="staff" active="/staff" ready={STAFF_READY} />
    </main>
  );
}
