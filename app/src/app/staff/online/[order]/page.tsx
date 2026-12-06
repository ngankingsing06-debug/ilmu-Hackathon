import { notFound } from "next/navigation";
import { explainShop, translate } from "../../../../ui/locale";
import { PageHeader } from "../../../../ui/page-header";
import { DoorOrder, PaidOrder, PickupOrder } from "../../../../ui/staff/online";
import { TabBar } from "../../../../ui/tabbar";
import { currentLanguage } from "../../../language";
import { staffReady } from "../../tabs";
import { onlineWorker, staffOnlineAct } from "../actions";
import "../online.css";

export const dynamic = "force-dynamic";

/**
 * One online order for Staff (pic/stockvia-shop-3-real-week.png, 12): a pickup's "customer is here" screen
 * with the amount to collect, or a door order before its run.
 */
export default async function StaffOnlineOrderPage({ params, searchParams }: { params: Promise<{ order: string }>; searchParams: Promise<{ problem?: string }> }) {
  const [worker, locale, { order: number }, query] = await Promise.all([onlineWorker(), currentLanguage(), params, searchParams]);
  if (!worker) notFound();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const order = await worker.staff.order(number);
  const now = new Date().toISOString();
  return (
    <main>
      <PageHeader title={order ? t(order.kind === "pickup" ? "Pickup {order}" : order.kind === "delivery" ? (order.status === "paid" ? "Pack {order}" : "Send {order}") : "Delivery {order}", { order: order.orderNumber }) : t("Online orders")} back="/staff/online" />
      <div className="page online-page">
        {query.problem && <p className="card amber" role="alert">{explainShop(locale, query.problem)}</p>}
        {!order && <p className="card white">{t("This order is done, or its hold has ended. Nothing more to do here.")}</p>}
        {order && order.kind === "pickup" && <PickupOrder locale={locale} order={order} now={now} act={staffOnlineAct} />}
        {order && order.kind === "door" && <DoorOrder locale={locale} order={order} now={now} act={staffOnlineAct} />}
        {order && order.kind === "delivery" && <PaidOrder locale={locale} order={order} act={staffOnlineAct} />}
      </div>
      {worker.role === "staff" && <TabBar role="staff" active="/staff/online" ready={staffReady()} />}
    </main>
  );
}
