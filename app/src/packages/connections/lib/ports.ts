/**
 * The ports: one small interface per outside service (ADR-0012). Each has a real adapter, an honest
 * stand-in that does the manual version of the step, and an in-memory adapter for tests.
 * Money is in RM (ringgit, 2 decimals); adapters convert to what their service wants.
 */

export type Env = Record<string, string | undefined>;

/** The step the Owner (or the customer) does by hand because a service is not connected. */
export interface ManualStep {
  kind: "manual";
  instructions: string;
}

export interface Failed {
  kind: "failed";
  reason: string;
}

/** A webhook as it arrived: headers, the raw body exactly as received (signatures cover these bytes), and the URL path. */
export interface WebhookRequest {
  headers: Headers;
  rawBody: string;
  /** e.g. "/api/hooks/lalamove". Lalamove signs it. */
  path?: string;
}

export type Verified<T> = { ok: true; event: T } | { ok: false; reason: string };
/** A Supplier webhook may carry several messages (WhatsApp batches them): the first as `event`, the rest in `more`. */
export type VerifiedMessages = { ok: true; event: InboundMessage | null; more?: InboundMessage[] } | { ok: false; reason: string };

// --- Supplier messaging (Telegram, WhatsApp Business; stand-in: a prepared WhatsApp message) ---------

export interface SupplierContact {
  name: string;
  /** Digits only, country code first (wa.me). */
  whatsapp?: string | null;
  /** Set once the Supplier tapped the shop's bot link. */
  telegramChatId?: string | null;
  /** When they last wrote on WhatsApp Business (ISO): inside 24 hours a message may go as text, else as a template. */
  whatsappLastIn?: string | null;
}

export type SendResult =
  | { kind: "sent"; channel: "telegram" | "whatsapp"; messageId: string }
  /** Not sent: the Owner taps `link` to send `text` from their own WhatsApp. */
  | { kind: "prepared"; channel: "whatsapp"; text: string; link: string; why: string }
  | Failed;

/** A photo or document in an incoming message, by the service's file id (downloaded with `download`). */
export interface InboundFile {
  kind: "photo" | "document";
  fileId: string;
  fileName: string | null;
  mimeType: string | null;
  /** Bytes, when the service said. */
  size: number | null;
}

/** One incoming Telegram message. `startCode` is the code after /start when a Supplier taps the shop's link. */
export interface InboundMessage {
  updateId: number;
  chatId: string;
  messageId: string;
  /** The text, or a photo's or document's caption. */
  text: string | null;
  startCode: string | null;
  from: string | null;
  /** When the Supplier sent it (ISO, UTC), when the service said. */
  sentAt: string | null;
  files: InboundFile[];
}

export type Downloaded = { kind: "file"; bytes: Uint8Array } | Failed;

export interface SupplierMessaging {
  send(to: SupplierContact, text: string): Promise<SendResult>;
  /** `t.me/<bot>?start=<code>`, or null when no bot is connected. */
  startLink(code: string): string | null;
  /** Points the service's webhook at `url` (with the shop's secret). */
  setWebhook(url: string): Promise<{ ok: true } | { ok: false; reason: string }>;
  /** `event` is null for an update that is not a message (edits, joins): accept it and do nothing. */
  verifyWebhook(request: WebhookRequest): VerifiedMessages;
  /**
   * A file a Supplier sent, at most `maxBytes` (a larger one is a failure that says so). Missing on an
   * adapter that cannot download: the file is then kept as a reference only.
   */
  download?(fileId: string, maxBytes: number): Promise<Downloaded>;
}

// --- Transport (Lalamove v3) -------------------------------------------------------------------------

export interface Place {
  address: string;
  /** Lalamove needs coordinates: look the address up first (geocoder). */
  lat?: number;
  lng?: number;
}

export interface Contact {
  name: string;
  /** E.164, e.g. +60123456789. */
  phone: string;
}

export interface Trip {
  pickup: Place;
  dropoff: Place;
  /** Lalamove service type, e.g. "MOTORCYCLE", "CAR" (MY strings from GET /v3/cities). */
  serviceType: string;
  /** UTC ISO 8601; omitted = now. */
  scheduleAt?: string;
}

export interface TransportQuoted {
  kind: "quoted";
  quotationId: string;
  price: number;
  currency: string;
  /** Lalamove honours a quotation for 5 minutes. */
  expiresAt: string;
  distanceM: number | null;
  /** Pickup and drop stop ids, needed to book. */
  stopIds: [string, string];
}

export type TransportEvent = { eventId: string; eventType: string; orderId: string | null; status: string | null; data: unknown };

export interface Transport {
  quote(trip: Trip): Promise<TransportQuoted | ManualStep | Failed>;
  book(order: { quote: TransportQuoted; sender: Contact; recipient: Contact; remarks?: string }): Promise<{ kind: "booked"; orderId: string; shareLink: string | null } | ManualStep | Failed>;
  setWebhook(url: string): Promise<{ ok: true } | { ok: false; reason: string }>;
  verifyWebhook(request: WebhookRequest): Verified<TransportEvent>;
}

// --- Supplier payout (Billplz Payment Order V5) -----------------------------------------------------

export interface Payout {
  supplier: string;
  /** Billplz bank code (SWIFT-style, e.g. MBBEMYKL). */
  bankCode: string;
  accountNumber: string;
  accountName: string;
  /** RM. */
  amount: number;
  /** Our reference, e.g. the order number. */
  reference: string;
  description: string;
}

export type PayoutEvent = { id: string; status: string; amount: number; reference: string | null };

export interface SupplierPayout {
  pay(payout: Payout): Promise<{ kind: "submitted"; id: string; status: string } | ManualStep | Failed>;
  verifyWebhook(request: WebhookRequest): Verified<PayoutEvent>;
}

// --- Customer payment (HitPay hosted page) -----------------------------------------------------------

export interface PaymentRequest {
  /** RM. */
  amount: number;
  currency: string;
  /** Our order number (HitPay `reference_number`). */
  reference: string;
  redirectUrl: string;
  expiresAfterMinutes?: number;
  paymentMethods?: string[];
  name?: string;
  email?: string;
  phone?: string;
}

export type PaymentStatus = "pending" | "completed" | "failed" | "expired" | "canceled" | "inactive";

/**
 * `paymentId`: HitPay's id of the payment itself (a repeat of the same payment carries the same one);
 * `method`: how the customer paid ("duitnow", "fpx", "card", ...), which decides how a refund is made.
 */
export type PaymentEvent = {
  requestId: string; status: string; amount: number | null; currency: string | null; reference: string | null; eventType: string | null;
  paymentId?: string | null; method?: string | null;
};

export interface CustomerPayment {
  createRequest(request: PaymentRequest): Promise<{ kind: "checkout"; id: string; url: string; status: string } | ManualStep | Failed>;
  status(requestId: string): Promise<{
    kind: "status"; id: string; status: string; amount: number | null; currency: string | null; reference: string | null;
    paymentId?: string | null; method?: string | null;
  } | ManualStep | Failed>;
  verifyWebhook(request: WebhookRequest): Verified<PaymentEvent>;
}

// --- Carrier quotes (EasyParcel) ---------------------------------------------------------------------

export interface Parcel {
  fromPostcode: string;
  toPostcode: string;
  weightKg: number;
  lengthCm?: number;
  widthCm?: number;
  heightCm?: number;
}

export interface CarrierRate {
  courier: string;
  service: string;
  serviceId: string;
  /** RM, total. */
  price: number;
  currency: string;
  /** EasyParcel often leaves it out. */
  duration: string | null;
}

export interface CarrierQuotes {
  rates(parcel: Parcel): Promise<{ kind: "rates"; rates: CarrierRate[] } | ManualStep | Failed>;
}

// --- Geocoding ---------------------------------------------------------------------------------------

export interface Geocoder {
  geocode(address: string): Promise<{ kind: "found"; lat: number; lng: number; formatted: string } | { kind: "not-found" } | ManualStep | Failed>;
}

// --- All of them -------------------------------------------------------------------------------------

export type Service = "telegram" | "whatsapp" | "lalamove" | "billplz" | "hitpay" | "easyparcel" | "geocoder";

/**
 * One line of Manage → Connections. `connected`: live keys; `test`: the service's sandbox keys (works, no
 * real money or deliveries); `not-yet`: no keys, the stand-in runs; `incomplete`: some keys set, `missing`
 * names the rest, and the stand-in runs until they are.
 */
export interface ConnectionStatus {
  service: Service;
  /** "Telegram (Suppliers)". */
  label: string;
  state: "connected" | "test" | "not-yet" | "incomplete";
  /** What the stand-in does, shown while not connected; null when connected. */
  until: string | null;
  /** Environment variable names still to set (never their values). */
  missing: string[];
}

export interface Connections {
  messaging: SupplierMessaging;
  transport: Transport;
  payout: SupplierPayout;
  payment: CustomerPayment;
  carriers: CarrierQuotes;
  geocoder: Geocoder;
  status: ConnectionStatus[];
}

// --- POS sales feed (Loyverse first; design 37–43) -------------------------------------------------------

/** One line of a POS receipt, in the import's terms. Refund lines carry a negative quantity and total. */
export interface PosLine {
  /** Item name, with the variant after it ("Piping bag Large"). */
  product: string;
  sku: string | null;
  quantity: number;
  /** What the customer paid per unit, after discounts: `lineTotal / quantity`. */
  unitPrice: number;
  lineTotal: number;
}

/** One receipt as the POS keeps it. No customer name, phone or id is carried (spec: privacy). */
export interface PosReceipt {
  receiptId: string;
  kind: "sale" | "refund";
  /** For a refund: the sale's receipt id. */
  refundOf: string | null;
  /** Cancelled in the POS: it counts for nothing, also if it was imported before. */
  cancelled: boolean;
  /** When it was sold (the POS's receipt date), ISO with the shop's +08:00 offset. */
  soldAt: string;
  /** When the POS last changed it (UTC); the next check asks from the latest one. */
  updatedAt: string;
  storeId: string | null;
  lines: PosLine[];
  /** Lines with no item (a custom amount typed at the counter): not imported, counted for the preview. */
  customAmounts?: number;
}

/** The POS refused the key or sign-in (401/403): it was removed or expired. Trying again will not help. */
export interface PosRefused {
  kind: "refused";
  reason: string;
}

export type PosReceipts = { kind: "receipts"; receipts: PosReceipt[] } | PosRefused | Failed;

/** One connected POS account, by its own key. Read only, except its one sale notification. */
export interface PosFeed {
  provider: "loyverse";
  /** The account's stores; also how a new key is checked. */
  stores(): Promise<{ kind: "stores"; stores: { id: string; name: string }[] } | PosRefused | Failed>;
  /** Every receipt changed since `updatedSince` (all the POS still keeps when null), oldest page last. */
  receipts(query: { updatedSince: string | null; storeId: string | null }): Promise<PosReceipts>;
  /** The named receipts, fetched again (a notification's body is never trusted). */
  receiptsByNumber(numbers: string[]): Promise<PosReceipts>;
  addSaleNotification(url: string): Promise<{ ok: true; id: string } | { ok: false; reason: string }>;
  removeSaleNotification(id: string): Promise<{ ok: true } | { ok: false; reason: string }>;
}
