import type { Geocoder, SupplierPayout, Transport, WebhookRequest } from "../../connections/index.js";

/** The shop, as a driver and Lalamove need it (the drop-off of every booked trip). */
export interface ShopPlace {
  name: string;
  address: string | null;
  /** E.164 ("+60123456789"): Lalamove's recipient. */
  phone: string | null;
  lat: number | null;
  lng: number | null;
}

export interface FulfilmentOptions {
  transport: Transport;
  payout: SupplierPayout;
  /** Looks up a pin for an address without one (Lalamove needs coordinates). */
  geocoder?: Geocoder;
  /**
   * Billplz is connected (live or sandbox): payment after signed receipt is automatic, and only then are a
   * Supplier's bank details kept (ADR-0012). Off: the Owner pays in the bank app and taps Paid.
   */
  payoutsOn: boolean;
  /** The key that encrypts Supplier bank account numbers (SUPPLIER_BANK_KEY); null: none can be kept. */
  bankKey: string | null;
  shop: ShopPlace;
  /** The store's clock: a time with its zone. */
  now: () => string;
  /** Today in Malaysia. */
  today: () => string;
}

export type TransportStatus = "not_needed" | "waiting" | "booking" | "to_book" | "booked" | "picked_up" | "delivered" | "cancelled";
export type PaymentStatus = "waiting" | "due" | "submitting" | "submitted" | "paid";

export interface TransportView {
  status: TransportStatus;
  /** The Owner booked it in the Lalamove app and tapped Booked. */
  byHand: boolean;
  /** RM, what Lalamove quoted (null by hand). */
  price: number | null;
  /** Lalamove's tracking page. */
  shareLink: string | null;
  /** What the Owner does by hand ("Book a Lalamove in your app: pickup …, drop …, then tap Booked."). */
  instructions: string | null;
  /** Why it was not booked automatically (Lalamove refused, an address missing, automatic sending off). */
  reason: string | null;
  pickupAt: string | null;
  bookedAt: string | null;
}

export interface PaymentView {
  status: PaymentStatus;
  method: "billplz" | "bank_app";
  /** RM: accepted quantity × agreed price. */
  amount: number;
  /** "PO-0413": the payment reference the Supplier sees. */
  reference: string;
  instructions: string | null;
  reason: string | null;
  bankReference: string | null;
  paidAt: string | null;
}

/** What booking-in says about an item's date. */
export type DateWord = "perishable" | "date on the pack" | "no date needed";

export interface JourneyLine {
  ingredientId: number;
  item: string;
  unit: string;
  ordered: number;
  /** RM, agreed. */
  unitPrice: number;
  /** Perishable: booking-in asks for a use-by date (moulds and boxes ask nothing). */
  needsExpiry: boolean;
  /** Days the item usually keeps (setup); null when not known. */
  usualShelfDays: number | null;
  /** What booking-in says about its date: perishable only when it keeps 120 days or fewer. */
  dateWord: DateWord;
  /** Today + the item's usual shelf days: what the date field starts with (null: no usual shelf life). */
  expiryDefault: string | null;
  /** After the goods were signed for. */
  arrived: number | null;
  accepted: number | null;
  rejected: number | null;
  expiryDate: string | null;
  /** Arrived beyond the order and waiting for the Owner's Keep / Send back: not in stock, not paid. */
  extraHeld: number;
}

export type JourneyStep =
  | { step: "yes"; at: string | null }
  | { step: "sent"; at: string | null }
  | { step: "transport"; status: TransportStatus | null; at: string | null }
  | { step: "arrives"; on: string; at: null }
  | { step: "signed"; at: string | null }
  | { step: "paid"; at: string | null };

/** One order from the Owner's Yes to paid (pic/…-5 screens 26–27, pic/…-4 screen 19). */
export interface OrderJourney {
  orderId: number;
  /** "0412". */
  number: string;
  supplierId: number;
  supplier: string;
  supplierDelivers: boolean;
  status: "confirmed" | "sent" | "received" | "cancelled";
  deliverOn: string;
  /** RM ordered. */
  total: number;
  lines: JourneyLine[];
  /** Oldest first; a step without `at` is still to come. */
  steps: JourneyStep[];
  transport: TransportView | null;
  /** The Delivery that brought it. `open`: Staff are receiving it now. */
  delivery: { id: number; status: "open" | "closed"; at: string; by: string } | null;
  /** RM due for what was accepted; null before it was signed for. */
  due: number | null;
  payment: PaymentView | null;
  payoutsOn: boolean;
  bankAccount: { bankCode: string; accountName: string; last4: string } | null;
}

/** A purchase order and the recorded fulfilment facts, for the Owner's Orders list. */
export interface JourneySummary {
  orderId: number;
  number: string;
  supplier: string;
  deliverOn: string;
  receivedAt: string | null;
  supplierDelivers: boolean;
  lines: { id: string; item: string; quantity: number; unit: string }[];
  total: number;
  paymentMethod: PaymentView["method"] | "monthly_terms" | null;
  paymentDueOn: string | null;
  stage: "ordered" | "transport_to_book" | "on_its_way" | "signed" | "paid" | "cancelled";
}

export interface JourneyPage {
  limit: number;
  offset: number;
  search: string;
  days: number;
  status: "all" | "active" | "closed" | "incoming";
}

/** What Staff receive today: the shop's own orders due by today and not yet signed for, or signed for today (no prices). */
export interface ExpectedOrder {
  orderId: number;
  supplier: string;
  items: { ingredient: string; ordered: number; needsExpiry: boolean }[];
  /** Signed for today (by the Owner's booking-in or by Staff): listed as done. */
  done: boolean;
}

export interface BookInInput {
  /** "Differences": what arrived and what was turned away, per order line. Omitted: arrived as ordered. */
  lines?: { ingredientId: number; arrived: number; rejected: number }[];
  /** Use-by dates for perishable lines, by item id; a missing one takes today + its usual shelf days. */
  expiry?: Record<number, string>;
}

export type HookResult = { ok: true; duplicate: boolean; outcome: string } | { ok: false; reason: string };

export interface Fulfilment {
  /**
   * Right after the Owner's Yes: no transport when the Supplier delivers; otherwise Lalamove is quoted and
   * booked (Supplier's pickup → the shop), or the Owner is told to book it by hand. Safe to call again.
   */
  afterOrder(orderId: number): Promise<TransportView>;
  /** The Owner booked it in the Lalamove app (the stand-in's "Booked"). */
  bookedByHand(orderId: number): Promise<void>;
  /** A Lalamove status webhook: verified, kept once by its event id, never moving a trip backwards. */
  transportHook(request: WebhookRequest): Promise<HookResult>;
  /**
   * "Arrived as ordered" (no `lines`) or "Differences": the Delivery for this order is closed through the
   * existing delivery-close function with the accepted quantities, then payment follows. Twice changes nothing.
   */
  bookIn(orderId: number, input?: BookInInput): Promise<{ deliveryId: number; due: number; payment: PaymentView | null; again: boolean }>;
  /** After signed receipt: the amount due, paid by Billplz when payouts are on, else due for the Owner's bank app. */
  pay(orderId: number): Promise<PaymentView>;
  /**
   * More arrived than was ordered: the extra was held (not in stock, not paid). Keep: into stock and paid at the
   * agreed price; return: a Return draft. Once every held extra is decided, payment follows.
   */
  decideExtra(orderId: number, ingredientId: number, decision: "keep" | "return"): Promise<{ due: number; payment: PaymentView | null }>;
  /** The Owner paid in the bank app. Paying twice is refused. */
  markPaid(orderId: number, input?: { bankReference?: string | null }): Promise<void>;
  /** A Billplz Payment Order callback: verified, kept once. */
  payoutHook(request: WebhookRequest): Promise<HookResult>;
  /** Orders signed for by Staff (receiving) with no payment yet: payment follows. */
  afterReceipts(): Promise<number>;
  /** Automatic sending is on again: waiting bookings and payouts go now. */
  resume(): Promise<{ booked: number; paid: number }>;
  journey(orderId: number): Promise<OrderJourney>;
  journeys(page?: JourneyPage): Promise<JourneySummary[]>;
  orderCounts(): Promise<{ total: number; today: number; incoming: number; next: string | null }>;
  expectedBy(day: string): Promise<ExpectedOrder[]>;
  /** A Supplier's bank account for Billplz payouts: only once payouts are on; the number is kept encrypted. */
  setBankAccount(supplierId: number, input: { bankCode: string; accountNumber: string; accountName: string }): Promise<void>;
}
