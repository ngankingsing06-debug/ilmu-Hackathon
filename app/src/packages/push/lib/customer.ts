import type { Session } from "../../db/index.js";
import type { AlertLocale, Delivery } from "./alerts.js";
import type { PushMessage, PushSender, SendOptions } from "./types.js";

/** What a customer is told (grilling-log Q56): only that their order is ready, or on its way. Never marketing. */
export type CustomerAlertKind = "ready" | "on_the_way";

const ORDER_NUMBER = /^SV-\d{1,8}$/;

const WORDS: Record<AlertLocale, Record<CustomerAlertKind, { title: string; body: string }>> = {
  en: {
    ready: { title: "Order {order} is ready", body: "Your items are set aside. Show your pickup code at the counter." },
    on_the_way: { title: "Order {order} is on its way", body: "Open My order to follow it." },
  },
  zh: {
    ready: { title: "订单 {order} 已备好", body: "商品已为您留好。到柜台出示取货码即可。" },
    on_the_way: { title: "订单 {order} 已出发", body: "打开「我的订单」查看进度。" },
  },
  ms: {
    ready: { title: "Pesanan {order} sudah siap", body: "Barang anda sudah diasingkan. Tunjukkan kod ambilan di kaunter." },
    on_the_way: { title: "Pesanan {order} dalam perjalanan", body: "Buka Pesanan saya untuk menjejakinya." },
  },
};

/**
 * The customer's alert. It takes only the order's number and what happened, so no name, phone, address or price
 * can reach a lock screen. A tap opens My order, which finds the order by the token kept on that phone.
 */
export function customerOrderAlert(input: { kind: CustomerAlertKind; orderNumber: string }): (locale: AlertLocale) => PushMessage {
  if (!(input.kind in WORDS.en)) throw new Error("A customer alert says ready or on its way");
  if (typeof input.orderNumber !== "string" || !ORDER_NUMBER.test(input.orderNumber)) throw new Error('An order number looks like "SV-1041"');
  return (locale) => {
    const w = (WORDS[locale] ?? WORDS.en)[input.kind];
    return { title: w.title.replace("{order}", input.orderNumber), body: w.body, url: "/shop/order", tag: `my-order-${input.orderNumber}` };
  };
}

export interface CustomerAlerts {
  readonly configured: boolean;
  /** Sends to every browser that turned alerts on for this open order, each in its own language. */
  send(input: { orderNumber: string; message: (locale: AlertLocale) => PushMessage; options?: SendOptions; at: string }): Promise<Delivery>;
}

/** `session`: the Owner (customer_order_alerts is readable by the Owner's desk only, migration 0043). */
export function customerAlertsOn(session: Session, sender: PushSender): CustomerAlerts {
  return {
    configured: sender.configured,
    async send({ orderNumber, message, options, at }) {
      if (session.actor.role !== "owner") throw new Error("Only the Owner's desk sends customer alerts");
      const delivery: Delivery = { devices: 0, delivered: 0, failed: 0, gone: 0, reasons: [] };
      if (!sender.configured || !ORDER_NUMBER.test(orderNumber)) return delivery;
      // Nothing is kept for a finished order: its browsers' addresses go with it.
      await session.query(`delete from customer_order_alerts a using online_orders o where o.id = a.order_id and o.closed_at is not null`);
      const rows = await session.query<{ id: number; endpoint: string; p256dh: string; auth: string; locale: AlertLocale }>(
        `select a.id, a.endpoint, a.p256dh, a.auth, a.locale from customer_order_alerts a join online_orders o on o.id = a.order_id
         where o.order_number = $1 order by a.id`,
        [orderNumber],
      );
      delivery.devices = rows.length;
      // All phones at once: Staff's tap waits for the slowest push service only, not their sum (review r2 R2-7).
      const results = await Promise.all(rows.map((row) => sender.send(row, message(row.locale), options)));
      for (const [i, row] of rows.entries()) {
        const result = results[i]!;
        if (result.kind === "sent") {
          delivery.delivered++;
          await session.query(`update customer_order_alerts set last_sent_at = $2 where id = $1`, [row.id, at]);
        } else if (result.kind === "gone") {
          delivery.gone++;
          await session.query(`delete from customer_order_alerts where id = $1`, [row.id]);
        } else {
          delivery.failed++;
          if (!delivery.reasons.includes(result.reason)) delivery.reasons.push(result.reason);
          await session.query(`update customer_order_alerts set last_failed_at = $2, last_failure = $3 where id = $1`, [row.id, at, result.reason.slice(0, 300)]);
        }
      }
      return delivery;
    },
  };
}
