import { useSyncExternalStore } from "react";
import { orderStatuses } from "../../retail/contracts";
import { pageSize, useRead } from "../../retail/live-state";
import { useLanguage } from "./i18n";
import { hashRecord, mobileWorkspaceQuery } from "./navigation";
import { Glyph } from "./view";

const quickStatuses = ["Pending Confirmation", "Ordered", "In Transit", "Partially Received"] as const;
type OrderStatus = (typeof orderStatuses)[number];

export function orderStatusFrom(tab?: string): OrderStatus | undefined {
  return orderStatuses.find((status) => tab === `filter?status=${status}`);
}

function subscribeToLayout(notify: () => void) {
  const query = window.matchMedia(mobileWorkspaceQuery);
  query.addEventListener("change", notify);
  return () => query.removeEventListener("change", notify);
}

export function LivePurchaseOrdersEntry() {
  const mobile = useSyncExternalStore(subscribeToLayout, () => window.matchMedia(mobileWorkspaceQuery).matches, () => false);
  const { result } = useRead("orders", { limit: pageSize }, mobile);
  const page = result.status === "ready" ? result.data : undefined;
  const complete = page && !page.previousCursor && !page.nextCursor && (page.total === undefined || page.total === page.items.length);
  return <PurchaseOrdersEntry orders={complete ? page.items : undefined} />;
}

export function PurchaseOrdersEntry({ orders }: { orders?: readonly { status: OrderStatus }[] }) {
  const { t, locale } = useLanguage();
  const format = new Intl.NumberFormat(locale);
  return <nav className="rp-mobile-only rp-order-entry" aria-label={t("Purchase orders")}>
    <a className="rp-order-entry-title" href="#orders">
      <span className="rp-order-entry-icon"><Glyph name="clipboard" size={19} /></span>
      <strong>{t("Purchase orders")}</strong><Glyph name="arrow" size={17} />
    </a>
    <div className="rp-order-entry-statuses">
      {quickStatuses.map((status) => <a key={status} href={hashRecord("orders", `filter?status=${status}`)}>
        <span>{t(status === "Ordered" ? "Awaiting receipt" : status)}</span>
        {orders && <strong>{format.format(orders.filter((order) => order.status === status).length)}</strong>}
      </a>)}
    </div>
  </nav>;
}
