/**
 * The customer shop (tickets real-shop/11 and 12; spec "Customer shop (ADR-0011)"): the
 * public shop page, orders reserved for pickup (paid at the counter) or for the shop's own delivery (paid at
 * the door), the Staff "Online" tab and the Owner's settings and evening list.
 *
 * Three faces, each on its own database role (migration 0031):
 *   - `shopFrontFor(db, …)`: the customer page, as `rotipilot_customer_web` (no table grant; prices,
 *     availability and limits are decided in the database's order function, never from the browser);
 *   - `staffOnlineFor(session, …)`: Staff; the only amount in its shape is the amount to collect;
 *   - `ownerOnlineFor(session)`: the Owner.
 */
export { shopFrontFor, type ShopFront } from "./lib/front.js";
export { staffOnlineFor, type StaffOnline } from "./lib/staff.js";
export { ownerOnlineFor, type AvailabilityRow, type OnlineOrderRow, type OnlineOrdersQuery, type OwnerOnline } from "./lib/owner.js";
export { countingFor, type CountCheck, type Counting, type MatchRun } from "./lib/counting.js";
export { ORDER_TOKEN, pickupCode } from "./lib/token.js";
export { shareMessage, type ShareLocale, type ShareMessage } from "./lib/share.js";
export {
  chooseDelivery, courierDays, isMalaysianPostcode, lalamoveCity, readyAt, tripMinutes, weightBand,
  type Arrives, type DeliveryCandidate, type DeliveryChoice, type DeliveryChoiceInput, type DeliveryLabel, type DeliveryNote, type DeliveryOption,
} from "./lib/delivery.js";
export {
  onlineCheckoutFor, paymentMethods, PAYMENT_UNAVAILABLE, SOURCE_TIMEOUT_MS,
  type CheckoutPorts, type CheckState, type LalamoveState, type OnlineCheckout, type QuoteAnswer, type ShopOrigin,
} from "./lib/checkout.js";
export { bookRider, ownerPaymentsFor, refundWay, type OwnerPayments, type PaymentProblem, type RefundCard, type RiderResult } from "./lib/payments-owner.js";
export type {
  Band, Cart, CartLine, CartView, DoorOptions, DoorPayment, MyOrder, OrderDelivery, OrderKind, OrderStatus, Placed, PlaceOrder,
  ShopInfo, ShopProduct, ShopSet, ShopSettings, StaffEvent, StaffOrder, Tender,
} from "./lib/types.js";
