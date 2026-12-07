import type { Arrives } from "./delivery.js";

/** Availability as the customer sees it: a band, never a count (spec "Availability"). */
export type Band = "in_stock" | "few" | "same_day" | "back" | "out";

export interface ShopProduct {
  id: number;
  name: string;
  category: string | null;
  price: number;
  photo: string | null;
  chilled: boolean;
  band: Band;
  /** "Back Thu": the delivery day of a Supplier order that was sent. */
  backOn: string | null;
  orderable: boolean;
}

export interface ShopSet {
  id: number;
  a: ShopProduct;
  b: ShopProduct;
  itemsTotal: number;
  price: number;
  saving: number;
  /** The evidence in plain words, as stored when it was published (English; screens word it per language). */
  evidenceText: string;
  /** It has a POS key, so Staff can ring it up: it can be bought for pickup or the door. */
  atCounter: boolean;
  orderable: boolean;
}

export interface ShopInfo {
  onlinePaymentLive: boolean;
  /** Added to every carrier option (ticket 12), and the chilled packing fee; FPX offered from this total. */
  handlingFee: number;
  chilledFee: number;
  fpxFrom: number;
  /** When HitPay confirmed the Owner's test payment; online payment cannot be switched on before. */
  testPaymentPassedAt: string | null;
  businessName: string;
  registrationNumber: string;
  address: string;
  phone: string;
  lineLimit: number;
  /** weekday 0 = Sunday. A weekday without a row is closed. */
  hours: { weekday: number; opens: string; closes: string }[];
  zones: { name: string; from: string; to: string; fee: number }[];
  slots: { weekday: number; starts: string; ends: string; orderBy: string }[];
}

export interface Cart {
  items: { productId: number; quantity: number }[];
  sets: { setId: number; quantity: number }[];
  /** Festival Kits (ticket real-shop/15): the items the customer already has are in `without` (product ids). */
  kits?: { kitId: number; quantity: number; without: number[] }[];
}

export interface CartLine {
  kind: "item" | "set" | "kit";
  id: number;
  name: string;
  quantity: number;
  /** What this line costs (a set at its set price). */
  total: number;
  /** A set: what its items cost apart. */
  fullTotal: number;
  orderable: boolean;
}

export interface CartView {
  lines: CartLine[];
  units: number;
  itemsTotal: number;
  saving: number;
}

export interface DoorOptions {
  zone: string;
  fee: number;
  slots: { date: string; starts: string; ends: string }[];
}

/** `delivery`: paid online on HitPay's page and sent by Lalamove or a courier (ticket 12, online payment on). */
export type OrderKind = "pickup" | "door" | "delivery";
export type OrderStatus =
  | "awaiting_payment_at_pickup" | "awaiting_payment_at_door" | "on_run" | "handed_over" | "picked_up" | "not_home" | "cancelled"
  | "awaiting_payment" | "paid" | "packed" | "refunded";
export type Tender = "cash" | "duitnow_at_counter" | "duitnow_at_door" | "card_at_counter" | "online";

/** The delivery option an order was placed on, as the customer and Staff read it (never Lalamove's ids). */
export interface OrderDelivery {
  kind: "lalamove" | "courier";
  carrier: string;
  service: string;
  price: number;
  chilled: boolean;
  arrives: Arrives;
}

export interface PlaceOrder {
  kind: "pickup" | "door";
  cart: Cart;
  name: string;
  phone: string;
  door?: { postcode: string; address: string; slotDate: string; slotStarts: string };
  /** This browser's shop cookie and the request's IP: hashed here, used only for the order limits. */
  device: string;
  ip: string;
}

export interface Placed {
  orderNumber: string;
  /** The private token for My order: shown once, kept only hashed. */
  token: string;
  kind: OrderKind;
  total: number;
  units: number;
  holdUntil: string;
  needsCall: boolean;
}

/** My order: status and items; never the address or the phone (spec). */
export interface MyOrder {
  orderNumber: string;
  kind: OrderKind;
  status: OrderStatus;
  /** Why it was cancelled: the customer, the shop, the hold ended (no-show), nobody was home, or not paid in time. */
  reason: "customer" | "shop" | "no_show" | "not_home" | "unpaid" | null;
  /** Paid on HitPay's page: a delivery, or (Q57) a pickup paid before pickup. */
  paidOnline: boolean;
  pickupCode: string;
  placedAt: string;
  holdUntil: string;
  setAsideAt: string | null;
  setAsideBy: string | null;
  /** The item Staff found short, shown at once. */
  shortNote: string | null;
  needsCall: boolean;
  calledAt: string | null;
  outAt: string | null;
  paidAt: string | null;
  closedAt: string | null;
  slot: { date: string; starts: string; ends: string } | null;
  lines: { name: string; quantity: number; lineTotal: number; inSet: boolean }[];
  itemsTotal: number;
  saving: number;
  deliveryFee: number;
  total: number;
  /** Paid online: the carrier option, packing, the rider's tracking link, the courier's number. */
  delivery: OrderDelivery | null;
  packedAt: string | null;
  riderLink: string | null;
  tracking: string | null;
  /** Shown only after the Owner tapped "Refunded": how much, and the way it went back. */
  refund: { amount: number; at: string; way: "hitpay" | "bank_transfer" } | null;
  /** Paid, but cancelled or not collected: what the shop still owes back until the Owner refunds it (review r2 R2-3, R2-5). */
  refundDue: number | null;
}

/**
 * An order on the Staff "Online" tab. The only amount is `collect`, what the customer pays (Q47, DESIGN.md
 * §2): no unit price, cost, revenue or margin is in this shape. `contact` only while the order is open.
 */
export interface StaffOrder {
  orderNumber: string;
  kind: OrderKind;
  status: OrderStatus;
  reason: MyOrder["reason"];
  pickupCode: string;
  placedAt: string;
  holdUntil: string;
  setAsideAt: string | null;
  setAsideBy: string | null;
  shortNote: string | null;
  needsCall: boolean;
  callReason: "first_order" | "not_home_before" | "large_order" | null;
  calledAt: string | null;
  outAt: string | null;
  paidAt: string | null;
  tender: Tender | null;
  rungUpAt: string | null;
  slot: { date: string; starts: string; ends: string } | null;
  zone: string | null;
  lines: { name: string; quantity: number; posKey: string | null; chilled: boolean }[];
  /** Paid online (ticket 12): the carrier option; packing and the rider. */
  delivery: OrderDelivery | null;
  packedAt: string | null;
  riderBooked: boolean;
  /** Lalamove asks more than the customer paid: the Owner decides before it is booked. */
  riderHeld: boolean;
  riderLink: string | null;
  tracking: string | null;
  /** The amount to collect from the customer, delivery included (0 for an order paid online). */
  collect: number;
  /** The part of `collect` that is the delivery (rung up on the POS "Delivery" key). */
  collectDelivery: number;
  contact: { name: string; phone: string; postcode: string | null; address: string | null } | null;
  /** Its items were set aside (or came back from the run) and must go back on the shelf. */
  putBack: boolean;
}

export type StaffEvent =
  | "set_aside" | "short" | "hand_over" | "call_confirmed" | "start_run" | "paid" | "not_home" | "ring_up" | "staff_cancel" | "put_back"
  | "pack" | "hand_to_carrier";

export interface ShopSettings extends ShopInfo {
  doorCallAbove: number;
}

export interface DoorPayment {
  orderNumber: string;
  tender: "cash" | "duitnow_at_door";
  amount: number;
  paidAt: string;
  paidBy: string | null;
  rungUpAt: string | null;
  tickedAt: string | null;
}
