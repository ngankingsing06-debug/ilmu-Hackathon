import { Text } from "../../ui/language";
import Link from "next/link";
import { wasteReasonsFor } from "../../packages/screens/index";
import { Icon } from "../../ui/icons";
import { TabBar } from "../../ui/tabbar";
import { ThrowAway } from "../../ui/throw-away";
import { dayLabel, shortDay } from "../../ui/thumbs";
import { ProductPhoto } from "../../ui/product-photo";
import { appStore, shopAlerts, shopOnline, shopStaffWaste } from "../store";
import { WasteTasks } from "../../ui/staff/waste-tasks";
import { wasteTaskDone } from "./waste-actions";
import { PushAlerts } from "../../ui/push-alerts";
import { pushState, subscribePush, testPush, unsubscribePush } from "../push-actions";
import { currentLanguage } from "../language";
import { currentStaffName, requireRole } from "../session";
import { throwAway } from "./actions";
import { staffReady } from "./tabs";

export const dynamic = "force-dynamic";

// Staff home (pic/01 screen 2): only what to do today: bake plan, Deliveries, use first.
export default async function StaffHomePage({ searchParams }: { searchParams: Promise<{ only?: string | string[] }> }) {
  await requireRole("staff");
  const staff = (await appStore()).staff(await currentStaffName());
  const [home, deliveries, locale] = await Promise.all([staff.home(), staff.receiving.today(), currentLanguage()]);
  const toCheck = deliveries.filter((d) => d.state !== "done");
  const ownerOnly = (await searchParams).only === "owner";
  // The real shop: new online orders reach an enrolled Staff phone (ticket real-shop/13, used by ticket 11).
  const alerts = (await shopAlerts()) ? await pushState() : null;
  // The real shop: the customer shop's orders waiting for Staff (ticket real-shop/11).
  const online = await shopOnline();
  const onlineOrders = online ? (await online.staff(home.staffName).orders()).length : 0;
  // The real shop: today's tasks from the Owner's Less waste (design 52; ticket real-shop/20): dates only, no amounts.
  const wasteTasks = await shopStaffWaste(home.staffName);
  const tasks = wasteTasks ? await wasteTasks.tasks() : [];

  return (
    <main>
      <header className="header">
        <div>
          <h1 className="title"><Text values={{ name: home.staffName }}>{"Morning, {name}"}</Text></h1>
          <p className="caption">{dayLabel(home.today, locale)} · <Text>Staff</Text></p>
        </div>
        <Link href="/staff/switch" className="chip-select line right">
          <Text>{"Switch"}</Text>
        </Link>
      </header>
      <div className="page staff-overview">
        {ownerOnly && (
          <p className="card amber caption" role="status">
            <Text>{"That page is the Owner's (buying, prices, Suppliers). Staff see today's work here. To look at it, switch to the Owner on the entry screen."}</Text>
          </p>
        )}
        {online && (
          <section className="card white" aria-label="Online orders">
            <div className="card-head">
              <h2 className="heading with-icon"><Icon name="cart" size={18} /><Text>{"Online orders"}</Text></h2>
              <span className="chip"><Text values={{ count: onlineOrders }}>{onlineOrders === 0 ? "none waiting" : "{count} to work on"}</Text></span>
            </div>
            <Link href="/staff/online" className="btn sm" style={{ marginTop: 12 }}><Text>{"Open online orders"}</Text> <Icon name="right" /></Link>
          </section>
        )}
        <WasteTasks locale={locale} tasks={tasks} done={wasteTaskDone} />
        <section className="card black">
          <div className="card-head">
            <h2 className="heading with-icon">
              <Icon name="check" size={18} />
              <Text>{"Today's shelf check"}</Text>
            </h2>
            <span className="chip"><Text values={{ count: home.bakePlan.products }}>{"{count} products"}</Text></span>
          </div>
          <p className="big" style={{ fontSize: 40, marginTop: 12 }}>
            {home.bakePlan.total} <span className="big-unit"><Text>{home.bakePlan.confirmed ? "selling packs counted" : "target selling packs"}</Text></span>
          </p>
          {home.bakePlan.confirmed && <p className="on-black-muted"><Text>Done for today. Thank you!</Text></p>}
          <Link href="/staff/shelf-check" className="btn inverse sm" style={{ marginTop: 14 }}>
            <Text>{home.bakePlan.confirmed ? "See recorded counts" : "Open shelf check"}</Text> <Icon name="right" />
          </Link>
        </section>

        <section className="card">
          <div className="card-head">
            <h2 className="heading with-icon">
              <Icon name="truck" size={18} />
              <Text>{"Deliveries today"}</Text>
            </h2>
            <span className="chip"><Text values={{ count: toCheck.length }}>{toCheck.length === 0 ? "all checked" : "{count} to check"}</Text></span>
          </div>
          <ul className="list deliveries">
            {deliveries.map((d) => (
              <li key={d.key} className="row-item">
                <Link href={`/staff/receive/${d.key}`} className="row-main">
                  <span className="thumb" aria-hidden="true"><ProductPhoto name={d.items[0]?.ingredient ?? ""} /></span>
                  <span className="row-name">
                    {d.supplier}
                    <span className="caption" style={{ display: "block" }}>
                      {d.items.map((i) => i.ingredient).join(", ")}
                    </span>
                  </span>
                  <span className={d.state === "in_progress" ? "chip solid" : "chip"}>
                    <Text>{d.state === "done" ? "Checked" : d.state === "in_progress" ? "Continue" : "Check"}</Text>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>

        <section className="card" id="stock-rotation">
          <h2 className="heading with-icon">
            <Icon name="clock" size={18} />
            <Text>{"Stock rotation"}</Text>
          </h2>
          {home.useFirst.length === 0 ? (
            <p className="caption" style={{ marginTop: 8 }}><Text>{"Nothing expires in the next 3 days."}</Text></p>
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
                      <span className="thumb" aria-hidden="true"><ProductPhoto name={l.ingredient} /></span>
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
        {alerts && (
          <section className="card" aria-label="Order alerts">
            <PushAlerts locale={locale} audience="staff" publicKey={alerts.publicKey} on={alerts.on} subscribe={subscribePush} unsubscribe={unsubscribePush} test={testPush} />
          </section>
        )}
      </div>
      <TabBar role="staff" active="/staff" ready={staffReady()} badges={{ "/staff/online": onlineOrders }} />
    </main>
  );
}
