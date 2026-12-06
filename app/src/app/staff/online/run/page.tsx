import { notFound } from "next/navigation";
import { explainShop } from "../../../../ui/locale";
import { PageHeader } from "../../../../ui/page-header";
import { AutoRefresh } from "../../../../ui/auto-refresh";
import { DeliveryRun } from "../../../../ui/staff/online";
import { TabBar } from "../../../../ui/tabbar";
import { currentLanguage } from "../../../language";
import { staffReady } from "../../tabs";
import { onlineWorker, staffOnlineAct } from "../actions";
import "../online.css";

export const dynamic = "force-dynamic";

/** Today's door delivery run (pic/stockvia-shop-4-purchasing.png, 22). */
export default async function StaffRunPage({ searchParams }: { searchParams: Promise<{ problem?: string }> }) {
  const [worker, locale, query] = await Promise.all([onlineWorker(), currentLanguage(), searchParams]);
  if (!worker) notFound();
  const orders = await worker.staff.orders();
  return (
    <main>
      <PageHeader title="Delivery run" back="/staff/online" />
      <div className="page online-page">
        {query.problem && <p className="card amber" role="alert">{explainShop(locale, query.problem)}</p>}
        <DeliveryRun locale={locale} orders={orders} now={new Date().toISOString()} act={staffOnlineAct} />
      </div>
      <AutoRefresh seconds={60} />
      {worker.role === "staff" && <TabBar role="staff" active="/staff/online" ready={staffReady()} />}
    </main>
  );
}
