import { Text } from "../../../ui/language";
import Link from "next/link";
import { Icon } from "../../../ui/icons";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { ProductPhoto } from "../../../ui/product-photo";
import { appStore } from "../../store";
import { currentStaffName, requireRole } from "../../session";
import { STAFF_READY } from "../tabs";

export const dynamic = "force-dynamic";

const STATE = { not_started: "Not checked", in_progress: "Continue", done: "Checked" } as const;

// Receive: today's Deliveries (ticket 05, US13). Picking one tells the system which order to match.
export default async function ReceiveListPage() {
  await requireRole("staff");
  const deliveries = await (await appStore()).staff(await currentStaffName()).receiving.today();

  return (
    <main>
      <PageHeader title="Receive" subtitle="Deliveries expected today" />
      <div className="page">
        {deliveries.length === 0 && <p className="card caption" role="status"><Text>{"Nothing due today."}</Text></p>}
        {deliveries.length > 0 && <ul className="card list deliveries" aria-label="Deliveries today">
          {deliveries.map((d) => (
            <li key={d.key} className="row-item">
              <Link href={`/staff/receive/${d.key}`} className="row-main" style={{ minHeight: 64 }}>
                <span className="thumb" aria-hidden="true"><ProductPhoto name={d.items[0]?.ingredient ?? ""} /></span>
                <span className="row-name">
                  <b>{d.supplier}</b>
                  <span className="caption" style={{ display: "block" }}>
                    {d.items.length > 2 ? <Text values={{ count: d.items.length }}>{"{count} items"}</Text> : d.items.map((i) => `${i.ingredient} ${i.unit === "pcs" ? i.ordered : `${i.ordered} ${i.unit}`}`).join(" · ")}
                  </span>
                </span>
                <span className={d.state === "done" ? "state" : d.state === "in_progress" ? "chip solid" : "chip"}>
                  {d.state === "done" && <Icon name="check" size={14} />}
                  <Text>{STATE[d.state]}</Text>
                </span>
                <Icon name="right" />
              </Link>
            </li>
          ))}
        </ul>}
      </div>
      <TabBar role="staff" active="/staff/receive" ready={STAFF_READY} />
    </main>
  );
}
