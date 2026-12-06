import { TrackingList } from "../../../ui/owner/tracking-list";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { translate } from "../../../ui/locale";
import Link from "next/link";
import { rm } from "../../../ui/owner/format";
import { dayWeek } from "../../../ui/owner/quote-format";
import { appStore, shopFulfilment } from "../../store";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { markPaid, recordReply, returnOutcome, setMonthlyTerms } from "../actions";
import { OWNER_READY } from "../tabs";
import "./[order]/order.css";

/** What an order on its way waits for, as the list says it (ticket real-shop/07). */
const TITLES = {
  ordered: "Ordered · not sent yet",
  transport_to_book: "Book transport",
  on_its_way: "On its way",
  signed: "Signed for · to pay",
  paid: "Paid",
} as const;

export const dynamic = "force-dynamic";

// Orders & returns (pic/06 screen 3): every order and Return, reachable any time from the tab bar.
export default async function OwnerOrdersPage() {
  await requireRole("owner");
  const [locale, tracking, f] = await Promise.all([currentLanguage(), appStore().then((store) => store.owner().tracking()), shopFulfilment()]);
  // The real shop: each order from Yes to paid has its own page (transport, booking-in, payment).
  const journeys = f ? await f.journeys() : [];
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);

  return (
    <main>
      <PageHeader title="Orders & returns" subtitle={translate(locale, "{sent} sent tonight · {skipped} skipped", { sent: tracking.sentTonight, skipped: tracking.skippedTonight })} />
      <div className="page detail-grid detail-orders">
        {journeys.length > 0 && (
          <section className="card white">
            <h2 className="order-list-title">{t("From Yes to paid")}</h2>
            <ul className="order-list">
              {journeys.map((j) => (
                <li key={j.orderId}>
                  <Link href={`/owner/orders/${j.orderId}`}>
                    <span><b>{t("{supplier} · order {number}", { supplier: j.supplier, number: j.number })}</b><br /><span className="caption">{dayWeek(j.deliverOn, locale)} · {t(TITLES[j.stage])}</span></span>
                    <span>{rm(j.total)} ›</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        {/* The real shop follows orders from Yes to paid above; the demo's reply tracker is not shown there (build review round 1, gap 7). */}
        <TrackingList initial={tracking} reply={recordReply} paid={markPaid} terms={setMonthlyTerms} outcome={returnOutcome} orders={!f} otherOrders={journeys.length} />
      </div>
      <TabBar role="owner" active="/owner/orders" ready={OWNER_READY} />
    </main>
  );
}
