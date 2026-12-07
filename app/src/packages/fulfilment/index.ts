/**
 * fulfilment: an order from the Owner's Yes to paid (ticket real-shop/07, ADR-0008, ADR-0012,
 * pic/stockvia-shop-5-negotiation.png 26–27, pic/stockvia-shop-4-purchasing.png 19).
 *
 *   const f = fulfilmentFor(db.as(OWNER), { transport, payout, payoutsOn, bankKey, shop, now, today });
 *   await f.afterOrder(orderId)   → no transport when the Supplier delivers; else Lalamove (or "book it by hand")
 *   await f.bookIn(orderId)        → "Arrived as ordered": the Delivery closes through close_delivery
 *   await f.bookIn(orderId, { lines })   → "Differences": what arrived, what was turned away
 *   → payment follows: accepted quantity × agreed price, by Billplz when payouts are on, else the bank app
 *   await f.markPaid(orderId)      → the Owner paid in the bank app (twice is refused)
 *
 * Transport and payouts go through the connections ports (ADR-0012): the real adapter when its keys are set,
 * the honest stand-in otherwise. Both webhooks are verified by the port and kept once. Automatic bookings and
 * payouts wait while the stop switch is off. Every step is an agent event. Owner only.
 */
import type { Session } from "../db/index.js";
import { fulfilmentOn } from "./lib/fulfilment.js";
import type { Fulfilment, FulfilmentOptions } from "./lib/types.js";

export type {
  BookInInput, DateWord, ExpectedOrder, Fulfilment, FulfilmentOptions, HookResult, JourneyLine, JourneyStep, JourneySummary, OrderJourney, PaymentStatus,
  PaymentView, ShopPlace, TransportStatus, TransportView,
} from "./lib/types.js";
export { dateWord, orderNumber } from "./lib/fulfilment.js";
export { MIN_BANK_KEY } from "./lib/bank.js";

export function fulfilmentFor(session: Session, options: FulfilmentOptions): Fulfilment {
  return fulfilmentOn(session, options);
}
