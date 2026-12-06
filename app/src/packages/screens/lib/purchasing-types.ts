/**
 * What the Owner's Quotes step and the AI Purchasing Assistant's screens show (pic/stockvia-quotes-1…6),
 * and what they need from index.ts: the shapes only. The screens themselves are in purchasing.ts; the
 * checks on what a form sends and the pure rules of display are in purchasing-checks.ts.
 */
import type { QuoteField, QuoteReader } from "../../quote-reader/index.js";
import type { OwnerMemory } from "./owner.js";
import type { OwnerBuy, OwnerFirstQuote } from "./types.js";

export type Source = "reply" | "price_list" | "sample";

export interface OwnerQuoteOption {
  supplier: string;
  supplierId: number;
  source: Source;
  quotedOn: string;
  validUntil: string;
  unitPrice: number;
  /** What would be bought: the need, or the minimum order when that is more. */
  quantity: number;
  /** Bought alone from this Supplier: goods plus its delivery fee (unknown fee left out). */
  total: number;
  deliveryFee: number | null;
  freeDeliveryFrom: number | null;
  arrivesOn: string;
  mustBuyMinimum: boolean;
  /** Delivery is free when this item alone is bought. */
  freeAlone: boolean;
  /** Why it cannot be used: expired, arrives after it is needed, an unknown delivery fee. */
  excluded: "expired" | "late" | "fee_unknown" | null;
  /** Over the Owner's most per unit for the item: never chosen. */
  overLimit: boolean;
  /** In the recommended whole order. */
  inOrder: boolean;
  /** RM for this item in the recommended order (its delivery shared with the order); null when not in it. */
  orderGoods: number | null;
  /** The fee it would carry alone (null: free alone or unknown). */
  aloneFee: number | null;
}

/** A thread already started for the item (Quotes page shows it instead of the button). */
export interface OwnerThreadSummary {
  id: number;
  supplier: string;
  status: "countered" | "ready" | "accepted" | "owner" | "closed";
  counterOffer: number;
  proposedPrice: number | null;
  agreedPrice: number | null;
  sent: boolean;
}

export interface OwnerQuoteItem {
  ingredientId: number;
  item: string;
  unit: string;
  quantity: number;
  neededBy: string;
  /** Recommended order first, then the other usable quotes, then the ones that cannot be used. */
  options: OwnerQuoteOption[];
  /** The usual Supplier's price on record, for "up from". */
  onRecord: { unitPrice: number; supplier: string; on: string } | null;
  /** The assistant may counter once (decided by code, `decideNext`); null when there is nothing to ask. */
  room: {
    supplier: string;
    supplierId: number;
    offer: number;
    maxUnitPrice: number;
    sellingPrice: number | null;
    target: { unitPrice: number; supplier: string; quotedOn: string; source: Source; arrivesOn: string | null };
    counter: number;
  } | null;
  /** The offer in the recommended order is over the Owner's limit: the Owner decides. */
  overLimit: { offer: number; maxUnitPrice: number } | null;
  thread: OwnerThreadSummary | null;
  /** Sample Suppliers among the options (never negotiated). */
  samples: string[];
  /** The Owner chose the Supplier for this item (not the recommendation). */
  chosenByYou: boolean;
  /** The Owner's most per unit; null: the assistant never negotiates it. */
  limit: number | null;
}

export interface OwnerLimits {
  items: {
    ingredientId: number; item: string; unit: string; maxUnitPrice: number | null; sellingPrice: number | null; contract: boolean; tonight: boolean;
    /** The last known price + 10% (spec story 23), for an item with no limit yet; null: no price on record, or a limit is set. */
    suggested: number | null;
    /** RM, the last known price the suggestion comes from. */
    lastPrice: number | null;
  }[];
  /** Items with no limit and no price on record: Confirm all cannot set them (set by hand, or import a price). */
  unpriced: string[];
  maxOrderTotal: number | null;
  suppliers: OwnerNegotiationSupplier[];
}

export interface OwnerOrderAsk {
  kind: "free_delivery" | "discount";
  /** RM short of free delivery, when that is why. */
  short: number | null;
  state: "none" | "drafted" | "sent" | "agreed" | "owner" | "closed";
  /** The Owner agreed it themselves after code handed it over (review r4, B3). */
  byOwner: boolean;
  /** The total their answer gave, when it was handed to the Owner. */
  offeredTotal: number | null;
  /** Held for the Owner, and the Owner may agree that total themselves (lower, within the order limit). */
  canAccept: boolean;
  /** Far below the order (over the 15% floor): accepting needs an explicit yes (review r5, R5-3). */
  belowFloor: boolean;
  text: string | null;
  link: string | null;
  sentAt: string | null;
  reply: string | null;
  /** The order total asked about, and the one agreed. */
  askedTotal: number | null;
  total: number | null;
  reason: string | null;
  /** A deal with this Supplier no longer holds: its order changed after it. Ask again. */
  changed: boolean;
}

export interface OwnerQuotes {
  today: string;
  deliverOn: string;
  /** What tonight needs: every item is ordered in full or shown in `held` (review r3, I2). */
  /** What is still to order tonight (after sending: only what the sent orders do not cover, review r5 R5-2). */
  needs: { ingredientId: number; item: string; unit: string; quantity: number }[];
  /** Tonight's orders already placed (sent), with when they went out; null before any (review r5, R5-2). */
  sent: { at: string | null; orders: { supplier: string; deliverOn: string; lines: { ingredientId: number; item: string; quantity: number }[] }[] } | null;
  /** Every order tonight: the compared ones, contract items and unquoted items at the price on record. */
  total: number | null;
  orderCount: number;
  /** The latest day any of it arrives. */
  arrivesBy: string;
  itemByItemTotal: number;
  savedByCombining: number;
  moved: { item: string; from: string; to: string }[];
  /** The Buy step's list, priced at each usual Supplier's price on record. */
  buyList: { total: number | null; pricedOn: string | null };
  /** Unit prices against the price on record, for the whole quantity (positive: more). Not savings. */
  priceChanges: { item: string; supplier: string; lastSupplier: string; lastPaid: number; now: number; change: number }[];
  pricedOn: string | null;
  orders: {
    supplier: string; supplierId: number;
    /** What the order comes to: its lines and delivery, less any whole-order `discount`. */
    total: number; discount: number; goods: number; deliveryFee: number; freeDelivery: boolean; freeDeliveryFrom: number | null;
    overLimit: boolean; arrivesOn: string; items: { item: string; quantity: number; unitPrice: number; goods: number }[];
    /** Asking about the whole order (free delivery or a discount), decided by code; null when there is nothing to ask. */
    ask: OwnerOrderAsk | null;
  }[];
  maxOrderTotal: number | null;
  items: OwnerQuoteItem[];
  unquoted: { ingredientId: number; item: string; unit: string; quantity: number; supplier: string; unitPrice: number | null; total: number | null; askSuppliers: { supplierId: number; name: string }[]; asked: string[]; dearerQuotes: boolean }[];
  /** Items with quotes, none usable (over the limit, too late, an unknown fee): not ordered; the Owner decides. */
  held: {
    item: string;
    ingredientId: number;
    quantity: number;
    unit: string;
    reason: string;
    /** Why, as a kind from the backend (review r5): the page words it from this, never from `reason`. */
    kind: "no_quote" | "late" | "fee_unknown" | "over_limit" | "on_record";
    /** Every usable quote is over the limit: the cheapest that arrives in time, to order anyway (r2, n4). */
    anyway: { supplierId: number; supplier: string; unitPrice: number; limit: number; total: number } | null;
  }[];
  contract: { item: string; supplier: string; quantity: number; unitPrice: number | null; total: number | null; arrivesOn: string; leadDays: number }[];
  /**
   * Items the Owner agreed to receive after they are needed (review r5, R5-1): ordered from that Supplier
   * at the agreed price for the agreed day, on an order of its own.
   */
  later: { ingredientId: number; item: string; unit: string; supplier: string; supplierId: number; quantity: number; unitPrice: number; neededBy: string; arrivesOn: string; daysLate: number; total: number; lastPaid: { unitPrice: number; supplier: string; paidOn: string } | null }[];
  needsYou: number;
  /** Tonight's drafts already come from this comparison. */
  applied: boolean;
}

export type NeedsYouCase = "ready" | "over_first_offer" | "over_limit" | "no_price" | "too_late" | "no_reply" | "yours" | "other";

export interface OwnerNegotiation {
  id: number;
  supplier: string;
  supplierId: number;
  ingredientId: number;
  item: string;
  unit: string;
  quantity: number;
  deliverOn: string;
  status: OwnerThreadSummary["status"];
  firstOffer: number;
  firstQuote: OwnerFirstQuote | null;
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
  /** The reply the assistant held for the Owner (price and arrival), when it gave both. */
  reply: { unitPrice: number; arrivesOn: string } | null;
  /** `entered`: the Owner typed or changed this reply's values (no reader read them). */
  messages: { direction: "out" | "in"; text: string; sentAt: string | null; entered: boolean }[];
  /** The counter-offer's WhatsApp link (the Owner sends it). */
  link: string | null;
  demo: boolean;
  reader: OwnerReader;
  /** When the Owner decides: what to order instead of agreeing (r2, N5). */
  fallback: OwnerNeedsYouItem["fallback"];
  /** Which action comes first (review r4, B2). */
  choice: OwnerChoice | null;
  /** The item is already on an order that went out (review r6, F1): agreeing records the price, orders nothing. */
  placed: OwnerPlaced | null;
  /** The replies the sample reader knows (demo without an ILMU key). */
  sampleReplies: string[];
  suppliers: OwnerNegotiationSupplier[];
}

export interface OwnerNegotiationSupplier {
  id: number;
  name: string;
  contract: boolean;
  /** Every quote from it is a sample. */
  sample: boolean;
  mayNegotiate: boolean;
}

export interface OwnerReader {
  using: "ilmu" | "sample";
  model: string | null;
}

export interface OwnerReplyValues {
  unitPrice: number | null;
  arrivesOn: string | null;
  validUntil: string | null;
  deliveryFee: number | null;
  freeDeliveryFrom: number | null;
  minimumQuantity: number | null;
}

export type OwnerReadReply = {
  reader: OwnerReader;
  /** The replies the sample reader knows (demo without an ILMU key); empty with ILMU. */
  sampleReplies: string[];
} & (
  | {
      ok: true;
      text: string;
      reading: OwnerReplyValues & { quantity: number | null };
      evidence: Partial<Record<QuoteField, string>>;
      missing: QuoteField[];
      /** Kept from the Supplier's last quote for the item when the reply does not say. */
      kept: { deliveryFee: number | null; freeDeliveryFrom: number | null; minimumQuantity: number; quotedOn: string; source: Source } | null;
      preview: { quantity: number; unitPrice: number | null; total: number | null; was: number; orderGoods: number | null; freeDeliveryFrom: number | null; staysFree: boolean | null };
    }
  | { ok: false; text: string; reason: string }
);

export interface OwnerQuoteEntry {
  ingredientId: number;
  item: string;
  unit: string;
  quantity: number;
  neededBy: string;
  /** The item's usual Supplier (the Buy step's). */
  usual: string;
  suppliers: { id: number; name: string; sample: boolean; last: OwnerFirstQuote | null }[];
  asked: string[];
  reader: OwnerReader;
  /** The demo's quote for this item (sample reader only). */
  sample: { supplier: string; supplierId: number; text: string } | null;
  demo: boolean;
}

export type OwnerReadQuote = { reader: OwnerReader } & (
  | {
      ok: true;
      text: string;
      reading: OwnerReplyValues & { quantity: number | null };
      evidence: Partial<Record<QuoteField, string>>;
      missing: QuoteField[];
      kept: { deliveryFee: number | null; freeDeliveryFrom: number | null; minimumQuantity: number; quotedOn: string; source: Source } | null;
    }
  | { ok: false; text: string; reason: string }
);

/**
 * Agreeing to their reply or ordering the fallback (their price list, or the best on-time quote):
 * the cheaper comes first (review r4, B2). `difference`: RM the reply costs more (+) or less (−) than
 * the fallback for the whole quantity; null when there is no reply price.
 */
/** The sent order an item is already on (review r6, F1). */
export interface OwnerPlaced {
  order: string;
  supplier: string;
  unitPrice: number | null;
  deliverOn: string;
}

export interface OwnerChoice {
  primary: "agree" | "fallback";
  difference: number | null;
  /** Their reply arrives after the item is needed (review r5, R5-1): the on-time fallback comes first. */
  late: { arrivesOn: string; days: number; fee: number } | null;
}

/** A whole-order answer code handed to the Owner (review r4, B3). */
export interface OwnerHeldOrderAsk {
  supplierId: number;
  supplier: string;
  kind: "free_delivery" | "discount";
  askedTotal: number;
  offeredTotal: number | null;
  reply: string | null;
  reason: string | null;
  sentAt: string | null;
  /** Within the order limit and lower than the order: the Owner may agree it themselves. */
  canAccept: boolean;
  /** Far below the order (over the 15% floor): accepting needs an explicit yes. */
  belowFloor: boolean;
}

export interface OwnerNeedsYouItem {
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
  /** The last message in the thread. */
  last: { direction: "out" | "in"; text: string; sentAt: string | null } | null;
  /**
   * What to order instead of agreeing (r2, N5): the same Supplier's quote still valid and on time (their
   * price list), else the cheapest on-time quote from anyone. Null when there is none.
   */
  fallback: { supplierId: number; supplier: string; unitPrice: number; source: Source; total: number; arrivesOn: string } | null;
  /** Which action comes first (review r4, B2). */
  choice: OwnerChoice | null;
  /** The item is already on an order that went out (review r6, F1): agreeing records the price, orders nothing. */
  placed: OwnerPlaced | null;
  /** The Owner may agree to the held reply's price. */
  canAgree: boolean;
  quantity: number;
}

export interface OwnerPurchaseSummary {
  orders: number;
  total: number | null;
  maxOrderTotal: number | null;
  largest: number | null;
  savedByCombining: number;
  counterSaved: number;
  counters: { item: string; quantity: number; perUnit: number }[];
  pricedOn: string | null;
  /** Against the price on record (positive: more), and what it was before an agreed counter-offer. */
  priceChanges: { item: string; change: number; before: number | null }[];
  /** Whole-order asks the Supplier agreed to: RM less than the order was when asked. */
  orderDeals: { supplier: string; saved: number }[];
  /** The delivery fees of later deliveries agreed apart (review r5, R5-1): a cost, taken off what was saved. */
  laterFees: number;
  /**
   * What agreeing late costs against ordering on time (review r6, F2): the separate order's fee less what
   * the price saved; a cost, never counted as a saving.
   */
  laterCost: number;
  /** Needed but not ordered tonight, with why (over the limit, too late, …): never dropped silently (r3, I2). */
  notOrdered: { item: string; quantity: number; unit: string; reason: string }[];
}

export interface OwnerPurchasing {
  compare(): Promise<OwnerQuotes>;
  /** Buy this item from that Supplier (null: back to the recommendation); the whole order is compared again. */
  chooseSupplier(ingredientId: number, supplierId: number | null): Promise<OwnerQuotes>;
  askForQuote(ingredientId: number, supplierId: number): Promise<{ supplier: string; text: string; link: string; demo: boolean }>;
  markQuoteRequestSent(ingredientId: number, supplierId: number): Promise<void>;
  /** Draft the whole-order ask (free delivery or a discount) the rule offers for this Supplier's order. */
  draftOrderAsk(supplierId: number): Promise<{ supplier: string; text: string; link: string; demo: boolean }>;
  markOrderAskSent(supplierId: number): Promise<OwnerQuotes>;
  /**
   * Their answer, as the Owner read it: the delivery fee they give (0 = free) or the new total for the
   * whole order. Code decides; a deal is saved as their quotes for the order's items.
   */
  answerOrderAsk(supplierId: number, input: { text: string; deliveryFee: number | null; total: number | null }): Promise<OwnerQuotes>;
  /** "Add a quote" / "Paste their quote": the item, the Suppliers that may quote it, the reader. */
  quoteEntry(ingredientId: number): Promise<OwnerQuoteEntry>;
  /** A Supplier's reply or price list read with the same reader and checks as a negotiation reply. */
  readQuote(ingredientId: number, supplierId: number, input: { text?: string; screenshot?: string }): Promise<OwnerReadQuote>;
  /** Save a quote (their reply, or a price list) as the Owner checked or typed it; the comparison runs again. */
  addQuote(ingredientId: number, supplierId: number, input: { source: "reply" | "price_list"; text: string | null; values: OwnerReplyValues; confirmed?: boolean }): Promise<OwnerQuotes>;
  draftCounterOffer(ingredientId: number, supplierId: number): Promise<{ id: number }>;
  negotiation(id: number): Promise<OwnerNegotiation>;
  markCounterSent(id: number): Promise<OwnerNegotiation>;
  readReply(id: number, input: { text?: string; screenshot?: string }): Promise<OwnerReadReply>;
  /** `entered`: the Owner typed or changed the values, so the thread says "entered by you" (review r4). */
  saveReply(id: number, input: { text: string; values: OwnerReplyValues; confirmed?: boolean; entered?: boolean }): Promise<OwnerNegotiation>;
  accept(id: number): Promise<OwnerNegotiation>;
  decideMyself(id: number): Promise<OwnerNegotiation>;
  agreeAsOwner(id: number): Promise<OwnerNegotiation>;
  close(id: number, reason?: string): Promise<OwnerNegotiation>;
  needsYou(): Promise<OwnerNeedsYouItem[]>;
  /** Whole-order answers code handed to the Owner (Needs you, review r4 B3). */
  heldOrderAsks(): Promise<OwnerHeldOrderAsk[]>;
  /** "I misread it": the answer waits for its total again. */
  reenterOrderAsk(supplierId: number): Promise<OwnerQuotes>;
  /** The Owner agrees the held total themselves (still within the order limit). */
  /** `confirmed`: the Owner said yes to a total far below the order (below the 15% floor, review r5 R5-3). */
  acceptOrderAskAsOwner(supplierId: number, options?: { confirmed?: boolean }): Promise<OwnerQuotes>;
  /** No discount: the order stays at the comparison's prices. */
  declineOrderAsk(supplierId: number): Promise<OwnerQuotes>;
  /** "Order at their price list": close the negotiation (no deal) and order the fallback instead. */
  orderAtFallback(id: number): Promise<OwnerQuotes>;
  negotiationSuppliers(): Promise<OwnerNegotiationSupplier[]>;
  /** Your limits (reachable from Quotes): every item's most per unit, the order limit, who may be negotiated. */
  limits(): Promise<OwnerLimits>;
  setItemLimit(ingredientId: number, maxUnitPrice: number | null): Promise<void>;
  /** "Confirm all": every item without a limit gets its suggested one (last price + 10%). A limit already set stays. */
  confirmSuggestedLimits(): Promise<{ set: number; unpriced: string[] }>;
  setOrderLimit(maxOrderTotal: number | null): Promise<void>;
  setMayNegotiate(supplierId: number, may: boolean): Promise<void>;
  /** "Use this comparison": tonight's drafts become the comparison's orders, with agreed prices. */
  useComparison(): Promise<void>;
  /** The Messages step's summary once the comparison is used; null before. */
  summary(): Promise<OwnerPurchaseSummary | null>;
}

/** What the screens need that the backend has no API for (read as the Owner in index.ts). */
export interface PurchasingReads {
  suppliers(): Promise<{ id: number; name: string; whatsapp: string; contract: boolean; rule: boolean | null; sample: boolean }[]>;
  maxOrderTotal(): Promise<number | null>;
  /** Every item's limit and whether its usual Supplier holds a contract. */
  items(): Promise<{ id: number; limit: number | null; contract: boolean }[]>;
  /** Tonight's negotiations (kept in the database). */
  negotiationIds(): Promise<number[]>;
  /** The usual Supplier's latest price on record for an item. */
  recordPrice(ingredientId: number): Promise<number | null>;
  replyQuote(negotiationId: number): Promise<{ unitPrice: number; arrivesOn: string } | null>;
  /** The delivery terms of the reply a negotiation saved (its fee and free-delivery threshold). */
  replyFee(negotiationId: number): Promise<{ deliveryFee: number | null; freeDeliveryFrom: number | null } | null>;
  /** When the last of these orders went out (bakery time, ISO with +08:00); null when none did. */
  sentAt(orderIds: number[]): Promise<string | null>;
}

export interface PurchasingContext {
  today: string;
  tomorrow: string;
  now: () => string;
  /**
   * The demo's evening timeline (review r3 nit): when a message counts as sent and a reply as come in.
   * A real shop leaves it out and uses `now`.
   */
  clock?: { sent: string; reply: string };
  shop: string;
  demo: boolean;
  memory: OwnerMemory;
  ingredientId: (name: string) => number | undefined;
  whatToBuy: () => Promise<OwnerBuy>;
  reader: { reader: QuoteReader; using: "ilmu" | "sample"; model: string | null };
  sampleReplies: string[];
  /** Quotes the demo's Suppliers send when asked (sample reader only). */
  sampleQuotes: { item: string; supplier: string; text: string }[];
  /** The shop's lead-time reorder (ticket real-shop/08): each item is needed by its draft's own delivery day. */
  leadTimeReorder?: boolean;
  reads: PurchasingReads;
}
