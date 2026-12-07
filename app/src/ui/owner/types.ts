// Props of the Owner's client components. src/ui may not import the screens package (dependency rule),
// so these mirror the screen types structurally; a mismatch fails the typecheck where the route passes them.

export type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export interface PosImport {
  receipts: number;
  lines: number;
  duplicates: number;
  changedReceipts: string[];
  unknownProducts: string[];
  skipped: { line: number; reason: string }[];
}

export type PosColumn = "receipt_id" | "sold_at" | "time" | "product" | "quantity" | "unit_price" | "line_total" | "customer_type" | "refund_of";
export interface PosFormat {
  columns: Partial<Record<PosColumn, string>>;
  dates: "iso" | "dmy" | "mdy";
}

export interface PlanItem {
  product: string;
  planned: number;
  suggested: number;
  lastWeek: number | null;
  reason: string;
  costPerUnit: number | null;
  /** Shown on its own line above the rest of the name (a sample item's brand). */
  brand?: string | null;
}
export interface Plan {
  date: string;
  items: PlanItem[];
}

export interface BuyLine {
  id: number;
  ingredient: string;
  unit: string;
  quantity: number;
  suggested: number;
  packSize: number;
  unitPrice: number | null;
  explanation: string;
}
export interface Buy {
  deliverOn: string;
  total: number | null;
  unpriced?: string[];
  pricedSoFar?: number;
  orders: { id: number; supplier: string; contract: boolean; total: number | null; discount: number; lines: BuyLine[] }[];
  unassigned: { ingredient: string; unit: string; quantity: number; explanation: string }[];
  short: { ingredient: string; unit: string; short: number; firstShortOn: string }[];
  sentTonight: number;
  rejectedToday: { supplier: string; ingredient: string; quantity: number; unit: string }[];
}

export interface Message {
  id: string;
  kind: "order" | "price" | "return";
  supplier: string;
  on: boolean;
  text: string;
  link: string;
  amount: number | null;
  summary?:
    | { kind: "order"; deliverOn: string; contract: boolean; lines: { ingredient: string; quantity: number; unit: string }[] }
    | { kind: "price"; ingredient: string; currentPrice: number; quotedPrice: number }
    | { kind: "return"; ingredient: string; quantity: number; unit: string; windowEnds: string };
  note: string;
  skipped: boolean;
  order?: { items: number; total: number | null; contract: boolean; freeDeliveryFrom: number | null; onRecord: string[]; deliverOn: string; addOn: boolean };
}
export interface Messages {
  messages: Message[];
  demo: boolean;
  quotesNotApplied: boolean;
}

export type Reply = "agreed" | "changed" | "declined";
export type Outcome = "ok" | "declined" | "credited" | "replaced";
export interface Tracking {
  sentTonight: number;
  skippedTonight: number;
  orders: { id: number; supplier: string; deliverOn: string; total: number | null; status: "confirmed" | "sent" | "received" | "cancelled"; contract: boolean; reply: Reply | null; paid: boolean; monthly: boolean; paymentDueOn: string | null }[];
  returns: {
    id: number;
    supplier: string;
    ingredient: string;
    quantity: number;
    unit: string;
    value: number | null;
    status: "draft" | "requested" | "replied" | "replaced" | "refunded" | "credited" | "refused";
    windowEnds: string;
    onDelivery: boolean;
  }[];
}

// ---- Quotes step and the AI Purchasing Assistant (pic/stockvia-quotes-1…6) ----

export type QuoteSource = "reply" | "price_list" | "sample";

export interface QuoteOption {
  supplier: string;
  supplierId: number;
  source: QuoteSource;
  quotedOn: string;
  validUntil: string;
  unitPrice: number;
  quantity: number;
  total: number;
  deliveryFee: number | null;
  freeDeliveryFrom: number | null;
  arrivesOn: string;
  mustBuyMinimum: boolean;
  freeAlone: boolean;
  excluded: "expired" | "late" | "fee_unknown" | null;
  overLimit: boolean;
  inOrder: boolean;
  orderGoods: number | null;
  aloneFee: number | null;
}

export type NegotiationStatus = "countered" | "ready" | "accepted" | "owner" | "closed";

export interface QuoteItem {
  ingredientId: number;
  item: string;
  unit: string;
  quantity: number;
  neededBy: string;
  options: QuoteOption[];
  onRecord: { unitPrice: number; supplier: string; on: string } | null;
  room: {
    supplier: string;
    supplierId: number;
    offer: number;
    maxUnitPrice: number;
    sellingPrice: number | null;
    target: { unitPrice: number; supplier: string; quotedOn: string; source: QuoteSource; arrivesOn: string | null };
    counter: number;
  } | null;
  overLimit: { offer: number; maxUnitPrice: number } | null;
  thread: { id: number; supplier: string; status: NegotiationStatus; counterOffer: number; proposedPrice: number | null; agreedPrice: number | null; sent: boolean } | null;
  samples: string[];
  chosenByYou: boolean;
  limit: number | null;
}

export interface OrderAsk {
  kind: "free_delivery" | "discount";
  short: number | null;
  state: "none" | "drafted" | "sent" | "agreed" | "owner" | "closed";
  byOwner: boolean;
  offeredTotal: number | null;
  canAccept: boolean;
  belowFloor: boolean;
  text: string | null;
  link: string | null;
  sentAt: string | null;
  reply: string | null;
  askedTotal: number | null;
  total: number | null;
  reason: string | null;
  changed: boolean;
}

export interface Quotes {
  today: string;
  deliverOn: string;
  needs: { ingredientId: number; item: string; unit: string; quantity: number }[];
  sent: { at: string | null; orders: { supplier: string; deliverOn: string; lines: { ingredientId: number; item: string; quantity: number }[] }[] } | null;
  total: number | null;
  orderCount: number;
  arrivesBy: string;
  itemByItemTotal: number;
  savedByCombining: number;
  moved: { item: string; from: string; to: string }[];
  buyList: { total: number | null; pricedOn: string | null };
  priceChanges: { item: string; supplier: string; lastSupplier: string; lastPaid: number; now: number; change: number }[];
  pricedOn: string | null;
  orders: { supplier: string; supplierId: number; total: number; discount: number; goods: number; deliveryFee: number; freeDelivery: boolean; freeDeliveryFrom: number | null; overLimit: boolean; arrivesOn: string; items: { item: string; quantity: number; unitPrice: number; goods: number }[]; ask: OrderAsk | null }[];
  maxOrderTotal: number | null;
  items: QuoteItem[];
  unquoted: { ingredientId: number; item: string; unit: string; quantity: number; supplier: string; unitPrice: number | null; total: number | null; askSuppliers: { supplierId: number; name: string }[]; asked: string[]; dearerQuotes: boolean }[];
  held: { item: string; ingredientId: number; quantity: number; unit: string; reason: string; kind: "no_quote" | "late" | "fee_unknown" | "over_limit" | "on_record"; anyway: { supplierId: number; supplier: string; unitPrice: number; limit: number; total: number } | null }[];
  contract: { item: string; supplier: string; quantity: number; unitPrice: number | null; total: number | null; arrivesOn: string; leadDays: number }[];
  later: { ingredientId: number; item: string; unit: string; supplier: string; supplierId: number; quantity: number; unitPrice: number; neededBy: string; arrivesOn: string; daysLate: number; total: number }[];
  needsYou: number;
  applied: boolean;
}

export type NeedsYouCase = "ready" | "over_first_offer" | "over_limit" | "no_price" | "too_late" | "no_reply" | "yours" | "other";

export interface ReaderBadge {
  using: "ilmu" | "sample";
  model: string | null;
}

export interface NegotiationSupplier {
  id: number;
  name: string;
  contract: boolean;
  sample: boolean;
  mayNegotiate: boolean;
}

export interface Negotiation {
  id: number;
  supplier: string;
  supplierId: number;
  ingredientId: number;
  item: string;
  unit: string;
  quantity: number;
  deliverOn: string;
  status: NegotiationStatus;
  firstOffer: number;
  firstQuote: { source: QuoteSource; quotedOn: string; unitPrice: number; deliveryFee: number | null; freeDeliveryFrom: number | null; minimumQuantity: number; validUntil: string; arrivesOn: string } | null;
  target: { unitPrice: number; supplier: string; quotedOn: string; arrivesOn: string | null } | null;
  maxUnitPrice: number;
  maxOrderTotal: number | null;
  sellingPrice: number | null;
  counterOffer: number;
  proposedPrice: number | null;
  agreedPrice: number | null;
  ownerReason: string | null;
  saved: number;
  case: NeedsYouCase | null;
  reply: { unitPrice: number; arrivesOn: string } | null;
  messages: { direction: "out" | "in"; text: string; sentAt: string | null; entered: boolean }[];
  link: string | null;
  demo: boolean;
  reader: ReaderBadge;
  fallback: Fallback | null;
  choice: Choice | null;
  placed: Placed | null;
  sampleReplies: string[];
  suppliers: NegotiationSupplier[];
}

export interface ReplyValues {
  unitPrice: number | null;
  arrivesOn: string | null;
  validUntil: string | null;
  deliveryFee: number | null;
  freeDeliveryFrom: number | null;
  minimumQuantity: number | null;
}

export type QuoteField = "unitPrice" | "quantity" | "deliveryFee" | "freeDeliveryFrom" | "minimumQuantity" | "arrivesOn" | "validUntil";

export type ReadReply = { reader: ReaderBadge; sampleReplies: string[] } & (
  | {
      ok: true;
      text: string;
      reading: ReplyValues & { quantity: number | null };
      evidence: Partial<Record<QuoteField, string>>;
      missing: QuoteField[];
      kept: { deliveryFee: number | null; freeDeliveryFrom: number | null; minimumQuantity: number; quotedOn: string; source: QuoteSource } | null;
      preview: { quantity: number; unitPrice: number | null; total: number | null; was: number; orderGoods: number | null; freeDeliveryFrom: number | null; staysFree: boolean | null };
    }
  | { ok: false; text: string; reason: string }
);

export interface Fallback {
  supplierId: number;
  supplier: string;
  unitPrice: number;
  source: QuoteSource;
  total: number;
  arrivesOn: string;
}

/** The sent order an item is already on (review r6, F1). */
export interface Placed {
  order: string;
  supplier: string;
  unitPrice: number | null;
  deliverOn: string;
}

export interface Choice {
  primary: "agree" | "fallback";
  difference: number | null;
  late: { arrivesOn: string; days: number; fee: number } | null;
}

export interface HeldOrderAsk {
  supplierId: number;
  supplier: string;
  kind: "free_delivery" | "discount";
  askedTotal: number;
  offeredTotal: number | null;
  reply: string | null;
  reason: string | null;
  sentAt: string | null;
  canAccept: boolean;
  belowFloor: boolean;
}

export interface NeedsYouItem {
  fallback: Fallback | null;
  choice: Choice | null;
  placed: Placed | null;
  quantity: number;
  id: number;
  case: NeedsYouCase;
  supplier: string;
  item: string;
  why: string;
  firstOffer: number;
  counterOffer: number;
  proposedPrice: number | null;
  deliverOn: string;
  reply: { unitPrice: number; arrivesOn: string } | null;
  last: { direction: "out" | "in"; text: string; sentAt: string | null } | null;
  canAgree: boolean;
}

export interface PurchaseSummary {
  orders: number;
  total: number | null;
  maxOrderTotal: number | null;
  largest: number | null;
  savedByCombining: number;
  counterSaved: number;
  counters: { item: string; quantity: number; perUnit: number }[];
  pricedOn: string | null;
  priceChanges: { item: string; change: number; before: number | null }[];
  orderDeals: { supplier: string; saved: number }[];
  laterFees: number;
  laterCost: number;
  notOrdered: { item: string; quantity: number; unit: string; reason: string }[];
}

export interface Limits {
  items: { ingredientId: number; item: string; unit: string; maxUnitPrice: number | null; sellingPrice: number | null; contract: boolean; tonight: boolean; suggested: number | null; lastPrice: number | null }[];
  unpriced: string[];
  maxOrderTotal: number | null;
  suppliers: NegotiationSupplier[];
}

export interface QuoteEntry {
  ingredientId: number;
  item: string;
  unit: string;
  quantity: number;
  neededBy: string;
  usual: string;
  suppliers: { id: number; name: string; sample: boolean; last: Negotiation["firstQuote"] }[];
  asked: string[];
  reader: ReaderBadge;
  sample: { supplier: string; supplierId: number; text: string } | null;
  demo: boolean;
}

export type ReadQuote = { reader: ReaderBadge } & (
  | {
      ok: true;
      text: string;
      reading: ReplyValues & { quantity: number | null };
      evidence: Partial<Record<QuoteField, string>>;
      missing: QuoteField[];
      kept: { deliveryFee: number | null; freeDeliveryFrom: number | null; minimumQuantity: number; quotedOn: string; source: QuoteSource } | null;
    }
  | { ok: false; text: string; reason: string }
);
