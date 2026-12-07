import Link from "next/link";
import { Fragment, type ReactNode } from "react";
import type { OnlineOrderRow, OwnerJourneySummary } from "../../../packages/screens/shop";
import { Icon } from "../../../ui/icons";
import { localeTags, translate, type Locale } from "../../../ui/locale";
import { amount } from "../../../ui/owner/format";
import { ProductPhoto } from "../../../ui/product-photo";
import { arrivesWords, clockOf, rm, serviceName, timeOf } from "../../../ui/shop/format";

const CUSTOMER_STATUS: Record<OnlineOrderRow["status"], string> = {
  awaiting_payment_at_pickup: "Waiting for pickup",
  awaiting_payment_at_door: "Waiting for the run",
  awaiting_payment: "Waiting for payment",
  on_run: "On the run",
  handed_over: "Delivered",
  picked_up: "Collected",
  not_home: "Nobody was home",
  cancelled: "Cancelled",
  paid: "Paid",
  packed: "Packed",
  refunded: "Refunded",
};

const TENDER: Record<Exclude<OnlineOrderRow["tender"], "online" | null>, string> = {
  cash: "Cash",
  duitnow_at_counter: "DuitNow",
  duitnow_at_door: "DuitNow",
  card_at_counter: "Card",
};

const ONLINE_METHODS: Record<string, string> = { fpx: "FPX", duitnow: "DuitNow", card: "Card" };

const SUPPLIER_STATUS = {
  ordered: "Order not sent yet",
  transport_to_book: "Book transport",
  on_its_way: "Order sent",
  signed: "Received",
  paid: "Paid",
  cancelled: "Cancelled",
} satisfies Record<OwnerJourneySummary["stage"], string>;

const SUPPLIER_PAYMENT = {
  bank_app: "Bank transfer",
  billplz: "Billplz",
  monthly_terms: "Monthly terms",
} satisfies Record<NonNullable<OwnerJourneySummary["paymentMethod"]>, string>;

const date = (value: string, locale: Locale) =>
  new Intl.DateTimeFormat(localeTags[locale], { dateStyle: "medium", timeZone: "Asia/Kuala_Lumpur" }).format(new Date(value));

const dateTime = (value: string, locale: Locale) => `${date(value, locale)} · ${timeOf(value, locale)}`;
type Line = { id: string; name: string; quantity: string };
type Fact = { label: string; value: string };

function OrderTable({ locale, supplier, children }: { locale: Locale; supplier?: boolean; children: ReactNode }) {
  const t = (key: string) => translate(locale, key);
  return (
    <table className="owner-order-table" aria-label={t(supplier ? "Supplier orders" : "Customer orders")}>
      <thead>
        <tr>
          {["Order ID", supplier ? "Supplier" : "Customer", "Ordered items", "Total", "Delivery", "Payment", "Status"]
            .map((label) => <th scope="col" key={label}>{t(label)}</th>)}
          <th scope="col"><span className="visually-hidden">{t("Details")}</span></th>
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function OrderRow({ label, party, supplier, note, status, tone, total, lines, transport, delivery, payment, facts = [], action, locale, expanded }: {
  label: string; party?: string | null; supplier?: boolean; note?: string; status: string; tone: "good" | "blue" | "amber" | "neutral";
  total: number; lines: Line[]; transport: string; delivery: Fact; payment: string; facts?: Fact[];
  action?: { href: string; label: string }; locale: Locale; expanded?: boolean;
}) {
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const detailsId = `details-${label}`;
  return (
    <Fragment>
      <tr className="owner-order-row">
        <th scope="row" className="order-id">{label}</th>
        <td className="order-party" data-label={t(supplier ? "Supplier" : "Customer")}>{party || "—"}</td>
        <td className="order-items" data-label={t("Ordered items")}>
          <div className="order-photos">
            {lines.slice(0, 3).map((line) => (
              <span title={line.name} key={line.id}>
                <ProductPhoto name={line.name} knownOnly />
                <span className="order-item-placeholder"><Icon name="box" size={15} /></span>
              </span>
            ))}
            {lines.length > 3 && <span className="order-more">{t("+{count} more", { count: lines.length - 3 })}</span>}
          </div>
          {lines.length > 0 && <span className="order-first-item">{lines[0]!.name}{lines.length > 1 ? "…" : ""}</span>}
        </td>
        <td className="order-total num" data-label={t("Total")}>{rm(total)}</td>
        <td className="order-delivery" data-label={t("Delivery")}>
          <span className="order-cell-label"><Icon name="truck" size={17} />{transport}</span>
          <span className="order-detail-text">{delivery.label} · {delivery.value}</span>
        </td>
        <td className="order-payment" data-label={t("Payment")}>
          <span className="order-cell-label"><Icon name="receipt" size={17} />{payment}</span>
        </td>
        <td className="order-state"><span className="order-status" data-tone={tone}>{status}</span></td>
        <td className="order-toggle">
          <details name="owner-order-details" open={expanded}>
            <summary aria-controls={detailsId} aria-label={t("Details for {order}", { order: label })}><Icon name="right" size={17} /></summary>
          </details>
        </td>
      </tr>
      <tr id={detailsId} className="owner-order-expanded">
        <td colSpan={8}>
          {note && <p className="caption">{note}</p>}
          {lines.length > 0 && <ul className="owner-order-lines" aria-label={t("Ordered items")}>
            {lines.map((line) => <li key={line.id}><span>{line.name}</span><b>{line.quantity}</b></li>)}
          </ul>}
          {facts.length > 0 && <dl className="owner-order-facts">
            {facts.map(({ label: name, value }) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
          </dl>}
          {action && <Link className="btn sm" href={action.href}>{action.label}</Link>}
        </td>
      </tr>
    </Fragment>
  );
}

function customerPaymentMethod(order: OnlineOrderRow): string {
  if (order.tender && order.tender !== "online") return TENDER[order.tender];
  if (order.tender === "online" || order.checkoutOnline) {
    const method = order.paymentMethod;
    return method ? ONLINE_METHODS[method.toLowerCase()] ?? method : "HitPay";
  }
  if (order.paid) return "Method unrecorded";
  return order.kind === "pickup" ? "Pay at the counter" : "Pay at the door";
}

export function CustomerOrderCards({ orders, locale, openOrder }: { orders: OnlineOrderRow[]; locale: Locale; openOrder?: string }) {
  const t = (key: string) => translate(locale, key);
  const now = new Date();
  return (
    <OrderTable locale={locale}>
      {orders.map((order) => {
        const { kind, status, delivery, slot } = order;
        const pickup = kind === "pickup";
        const transport = pickup ? t("Pickup")
          : kind === "door" ? t("Shop delivery") : delivery ? serviceName(delivery, t) || t("Courier") : t("Delivery");
        const complete = status === "picked_up" || status === "handed_over";
        const paymentMethod = t(customerPaymentMethod(order));
        const paymentState = order.refundDue > 0 ? t("Refund due")
          : status === "refunded" ? t("Refunded") : order.paid ? t("Paid") : t("Unpaid");
        const arrives = delivery?.arrives;
        const schedule = pickup ? dateTime(order.holdUntil, locale)
          : slot ? `${date(slot.date, locale)} · ${clockOf(slot.starts, locale)}–${clockOf(slot.ends, locale)}`
          : arrives ? arrivesWords(arrives.kind === "today" ? { kind: "on", at: arrives.at } : arrives, locale, now)
          : t("Time to be confirmed");
        const work = status === "awaiting_payment_at_pickup" || status === "awaiting_payment_at_door"
          || status === "on_run" || status === "paid" || status === "packed";
        const ready = pickup && order.setAside && (status === "awaiting_payment_at_pickup" || status === "paid");
        const packedForRun = status === "awaiting_payment_at_door" && order.setAside;
        const tone = complete || status === "on_run" ? "good" : ready || packedForRun || status === "packed" ? "blue"
          : work || status === "awaiting_payment" ? "amber" : "neutral";
        return <OrderRow key={order.orderNumber} locale={locale} label={order.orderNumber} expanded={order.orderNumber === openOrder}
          party={order.customerName} note={order.sample ? t("Trial order") : undefined} tone={tone}
          status={t(ready ? "Ready for pickup" : packedForRun ? "Packed for the run"
            : status === "handed_over" && kind === "delivery" ? "Handed to carrier" : CUSTOMER_STATUS[status])}
          total={order.total} lines={order.lines.map((l) => ({ id: l.id, name: l.name, quantity: String(l.quantity) }))}
          transport={transport}
          delivery={complete && order.closedAt && kind !== "delivery"
              ? { label: t(pickup ? "Collected" : "Delivered"), value: dateTime(order.closedAt, locale) }
              : { label: t(pickup ? "Pickup deadline" : kind === "door" ? "Delivery window" : "Estimated arrival"), value: schedule }}
          payment={`${paymentMethod} · ${paymentState}`}
          facts={[
            ...(kind === "delivery" && complete && order.closedAt
              ? [{ label: t("Handed to carrier"), value: dateTime(order.closedAt, locale) }] : []),
            ...(order.tracking ? [{ label: t("Tracking number"), value: order.tracking }] : []),
            ...(order.refunded > 0 ? [{ label: t("Refunded"), value: rm(order.refunded) }] : []),
          ]}
          action={work ? { href: `/staff/online/${order.orderNumber}`, label: t("Work on order") } : undefined}
        />;
      })}
    </OrderTable>
  );
}

export function SupplierOrderCards({ orders, locale }: { orders: OwnerJourneySummary[]; locale: Locale }) {
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  return (
    <OrderTable locale={locale} supplier>
      {orders.map((order) => {
        const { paymentMethod, paymentDueOn, stage } = order;
        const method = paymentMethod ? t(SUPPLIER_PAYMENT[paymentMethod])
          : t(stage === "paid" ? "Method unrecorded" : stage === "cancelled" ? "Payment not applicable" : "Pay after receiving");
        return <OrderRow key={order.orderId} locale={locale} supplier label={`PO-${order.number}`} party={order.supplier}
          tone={stage === "paid" || stage === "signed" ? "good" : stage === "on_its_way" ? "blue" : stage === "cancelled" ? "neutral" : "amber"}
          status={t(SUPPLIER_STATUS[stage])} total={order.total}
          lines={order.lines.map((l) => ({ id: l.id, name: l.item, quantity: amount(l.quantity, l.unit) }))}
          transport={t(order.supplierDelivers ? "Supplier delivery" : "Lalamove car")}
          delivery={order.receivedAt ? { label: t("Received"), value: dateTime(order.receivedAt, locale) }
            : { label: t("Expected delivery"), value: date(order.deliverOn, locale) }}
          payment={paymentDueOn && stage !== "paid" && stage !== "cancelled"
            ? `${method} · ${t("Due {date}", { date: date(paymentDueOn, locale) })}` : method}
          action={{ href: `/owner/orders/${order.orderId}`, label: t("Transport, delivery and payment ›") }}
        />;
      })}
    </OrderTable>
  );
}
