import { translate, type Locale } from "../../../ui/locale";
import { OnlineRefundCards } from "../../../ui/owner/online-payments";
import { TrackingList } from "../../../ui/owner/tracking-list";
import { appStore, shopOnline } from "../../store";
import { staffOnlineAct } from "../../staff/online/actions";
import { returnOutcome } from "../actions";
import { refundOnline } from "../payments/actions";

export async function loadOrderReturns() {
  const [store, online] = await Promise.all([appStore(), shopOnline()]);
  const [tracking, refunds, active] = await Promise.all([
    store.owner().tracking(), online.payments().refunds(), online.staff("Owner").orders(),
  ]);
  const toRestock = active.filter((order) => order.putBack);
  const claimCount = tracking.returns.filter((r) => !r.onDelivery && ["draft", "requested", "replied"].includes(r.status)).length;
  const customerCount = new Set([...refunds, ...toRestock].map((order) => order.orderNumber)).size;
  return { tracking, refunds, toRestock, pending: claimCount + customerCount };
}

export function OrderReturns({ locale, data }: { locale: Locale; data: Awaited<ReturnType<typeof loadOrderReturns>> }) {
  const { tracking, refunds, toRestock } = data;
  const t = (key: string) => translate(locale, key);
  return (
    <>
      <section className="owner-return-group" aria-labelledby="customer-refunds">
        <h2 id="customer-refunds" className="heading">{t("Customer refunds")}</h2>
        {refunds.length ? <OnlineRefundCards locale={locale} refunds={refunds} refund={refundOnline} inOrders />
          : <p className="card white">{t("No pending customer refunds.")}</p>}
      </section>
      {toRestock.length > 0 && (
        <section className="owner-return-group" aria-labelledby="return-to-shelf">
          <h2 id="return-to-shelf" className="heading">{t("Put back on the shelf")}</h2>
          {toRestock.map((order) => (
            <section className="card white stack" key={order.orderNumber}>
              <h3 className="heading">{order.orderNumber}</h3>
              <ul className="owner-order-lines">
                {order.lines.map((line, index) => <li key={index}><span>{line.name}</span><b>{line.quantity}</b></li>)}
              </ul>
              <form action={staffOnlineAct}>
                <input type="hidden" name="order" value={order.orderNumber} />
                <input type="hidden" name="event" value="put_back" />
                <input type="hidden" name="returnTo" value="returns" />
                <button type="submit" className="btn sm">{t("Back on the shelf")}</button>
              </form>
            </section>
          ))}
        </section>
      )}
      <section className="owner-return-group" aria-labelledby="supplier-returns">
        <h2 id="supplier-returns" className="heading">{t("Supplier returns")}</h2>
        <TrackingList initial={tracking} outcome={returnOutcome} />
      </section>
    </>
  );
}
