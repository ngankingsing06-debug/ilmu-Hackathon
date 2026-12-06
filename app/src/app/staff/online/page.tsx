import { explainShop, translate } from "../../../ui/locale";
import { PageHeader } from "../../../ui/page-header";
import { AutoRefresh } from "../../../ui/auto-refresh";
import { OnlineList } from "../../../ui/staff/online";
import { TabBar } from "../../../ui/tabbar";
import { currentLanguage } from "../../language";
import { staffReady } from "../tabs";
import { onlineWorker } from "./actions";
import "./online.css";

export const dynamic = "force-dynamic";

/**
 * The Staff "Online" tab (pic/stockvia-shop-2-backoffice.png, 5; ticket real-shop/11): pickup orders waiting
 * for their customer and the shop's own deliveries. The only amount on these screens is the amount to
 * collect. The list reads itself again every 60 seconds while it is open.
 */
export default async function StaffOnlinePage({ searchParams }: { searchParams: Promise<{ problem?: string; done?: string }> }) {
  const [worker, locale, query] = await Promise.all([onlineWorker(), currentLanguage(), searchParams]);
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const orders = worker ? await worker.staff.orders() : [];
  const role = worker?.role ?? "staff";
  return (
    <main>
      <PageHeader title="Online orders" back={role === "owner" ? "/owner" : "/staff"} />
      <div className="page online-page">
        {!worker && <p className="card white">{t("Online orders are in the real shop.")}</p>}
        {query.problem && <p className="card amber" role="alert">{explainShop(locale, query.problem)}</p>}
        {query.done && /^SV-[0-9]{1,8}$/.test(query.done) && <p className="card white" role="status">{t("{order} is done.", { order: query.done })}</p>}
        {worker && <OnlineList locale={locale} orders={orders} now={new Date().toISOString()} />}
      </div>
      <AutoRefresh seconds={60} />
      {role === "staff" && <TabBar role="staff" active="/staff/online" ready={staffReady()} badges={{ "/staff/online": orders.length }} />}
    </main>
  );
}
