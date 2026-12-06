import type { AlertLocale } from "./alerts.js";
import type { PushMessage } from "./types.js";

/** How the customer gets the order (ticket real-shop/11). */
export type OrderKind = "pickup" | "door" | "delivery";

/** The shop's order numbers ("SV-1041"). */
const ORDER_NUMBER = /^SV-\d{1,8}$/;

const WORDS: Record<AlertLocale, { title: Record<OrderKind, string>; items: (n: number) => string }> = {
  en: {
    title: { pickup: "New pickup order {order}", door: "New pay-at-door order {order}", delivery: "New delivery order {order}" },
    items: (n) => `${n} item${n === 1 ? "" : "s"}`,
  },
  zh: {
    title: { pickup: "新自取订单 {order}", door: "新送货上门（到付）订单 {order}", delivery: "新配送订单 {order}" },
    items: (n) => `${n} 件商品`,
  },
  ms: {
    title: { pickup: "Pesanan ambil sendiri baharu {order}", door: "Pesanan bayar di pintu baharu {order}", delivery: "Pesanan penghantaran baharu {order}" },
    items: (n) => `${n} barang`,
  },
};

/**
 * The new-order alert for the Owner and enrolled Staff phones (spec "Customer shop": "New pickup order
 * SV-1041 · 2 items"). It takes only the order's kind, number and item count, so a name, phone number or
 * address cannot reach a lock screen. A tap opens the app at "/", which sends each person to their own home (ticket 11 may point it at the Online tab).
 */
export function newOrderAlert(input: { kind: OrderKind; orderNumber: string; items: number }): (locale: AlertLocale) => PushMessage {
  if (!(input.kind in WORDS.en.title)) throw new Error("An order is pickup, pay at the door, or delivery");
  if (typeof input.orderNumber !== "string" || !ORDER_NUMBER.test(input.orderNumber)) throw new Error('An order number looks like "SV-1041"');
  if (!Number.isSafeInteger(input.items) || input.items < 1 || input.items > 999) throw new Error("An order has 1 to 999 items");
  return (locale) => {
    const w = WORDS[locale] ?? WORDS.en;
    return { title: w.title[input.kind].replace("{order}", input.orderNumber), body: w.items(input.items), url: "/", tag: `order-${input.orderNumber}` };
  };
}
