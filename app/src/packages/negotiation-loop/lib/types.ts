import type { SentMessage } from "../../supplier-chat/index.js";

/** Which rule handed an item (or a whole Supplier order) to the Owner. */
export type HoldKind =
  | "unread" | "no_price" | "over_limit" | "over_first_offer" | "out_of_rounds" | "late" | "no_arrival" | "first_price" | "baseline" | "order_limit"
  // They wrote again after the order was ready for the Yes, and Stockvia read no new price in it (build review r3).
  | "new_message"
  // Found by the reader in the words (quote reader v2): a tier or two prices, a pack that does not match
  // supplier_items, SST in or out not said, ILMU and the code reader reading different prices.
  | "tiered" | "pack" | "sst" | "disagree"
  // An allowed Supplier's order that would have gone without the Yes (ADR-0014): over the week's total for
  // Stockvia's own orders, or the 5th order since the Owner's last Yes. "Yes, order anyway" places it.
  | "weekly_limit" | "yes_check"
  // Agreed while the stop switch was off: never placed by itself, also once the switch is on again (review r2, 8).
  | "agreed_while_stopped";

export type SupplierOrderStatus = "asked" | "countered" | "proposed" | "held" | "ordered" | "declined";
export type OfferStatus = "asked" | "countered" | "proposed" | "held";

export interface StartResult {
  /** null when nothing could be asked. */
  roundId: number | null;
  /** One request per Supplier: how it went (sent on Telegram, prepared for WhatsApp, paused by the stop switch, failed). */
  /** `waitsFor` link: they have not tapped their Telegram link, so the request goes out when they do. */
  asked: { supplierId: number; supplier: string; items: string[]; status: SentMessage["status"]; link: string | null; waitsFor: "link" | "switch" | null }[];
  /** Items not asked, and why (no limit set, nobody to ask). */
  skipped: { item: string; reason: string }[];
  /** Suppliers left out because an earlier request to them is still waiting for their reply. */
  busy: string[];
}

/** The quote requests `start` would send now, without sending or saving anything (the morning line's count). */
/** What a round asks for. `suppliers`: ask only these Suppliers (ids); without it, every Supplier that sells an item. */
export interface RoundInput {
  needBy: string;
  lines: { ingredientId: number; quantity: number; neededBy?: string }[];
  suppliers?: number[];
}

export interface RoundPreview {
  /** One per Supplier. */
  requests: { supplierId: number; supplier: string; items: string[] }[];
  skipped: { item: string; reason: string }[];
  busy: string[];
}

export interface OfferLine {
  ingredientId: number;
  item: string;
  unit: string;
  quantity: number;
  /** The day it is needed by. */
  needBy: string;
  limit: number;
  firstOffer: number | null;
  counterPrice: number | null;
  /** Their latest price (the agreed one once proposed). */
  unitPrice: number | null;
  /**
   * Where the Owner's form starts for this line: their latest price, or the price the reader read under a hold
   * that keeps it from being an offer (a tier, a pack, SST); null when nothing was read.
   */
  suggested: number | null;
  arrivesOn: string | null;
  status: OfferStatus;
  hold: { kind: HoldKind; reason: string; values: Record<string, string | number> } | null;
  /** The lowest price any Supplier offered for this item in the round. */
  best: boolean;
  /** Another Supplier's order in this round already has it (the Owner said Yes there). */
  orderedFrom: string | null;
}

/** One Supplier's order in a round, as Ready to order shows it (screen 25). */
export interface SupplierOrder {
  id: number;
  roundId: number;
  /** The latest day any of its items is needed by (what the request asked for). */
  needBy: string;
  supplierId: number;
  supplier: string;
  /** How Stockvia reaches them: Telegram (bound chat); otherwise ("whatsapp") they have not tapped their link and messages wait. */
  channel: "telegram" | "whatsapp";
  status: SupplierOrderStatus;
  lines: OfferLine[];
  /** RM for the lines with a price that are not ordered from someone else; null when a price is missing. */
  total: number | null;
  /** RM less than their first offers, for the same lines. */
  saved: number;
  /** The latest arrival day of the lines. */
  arrivesOn: string | null;
  /** Suppliers in the round who replied with a price for any of these items. */
  replies: number;
  /** Why the whole order waits for the Owner (status held). */
  hold: { kind: HoldKind | "items"; reason: string; values: Record<string, string | number> } | null;
  /** Held, but every line has a price and a day: the Owner may order at these prices themselves. */
  canOrderAnyway: boolean;
  /** `placedBy: "agent"`: Stockvia placed it without the Owner's Yes (an allowed Supplier, ADR-0014). */
  order: { id: number; status: string; message: "sent" | "prepared" | "failed" | "paused" | null; link: string | null; placedBy: "owner" | "agent" } | null;
  /**
   * While it waits for their reply: how our last message to them went (a request or counter-offer). `prepared`:
   * the Owner still has to send it from WhatsApp (`link`); `paused`: automatic sending is off.
   */
  lastOut: { status: "sent" | "prepared" | "failed" | "paused"; link: string | null } | null;
  decidedAt: string | null;
}

export interface ReadyToOrder {
  /** Every item within limits: waiting for the Owner's Yes. Best first. */
  ready: SupplierOrder[];
  /** Handed to the Owner with a reason. */
  held: SupplierOrder[];
  /** Waiting for the Supplier's reply. */
  waiting: SupplierOrder[];
  /** Decided in the last 3 days. */
  done: SupplierOrder[];
}

/** One agent note between the messages of a Supplier's conversation (screen 24). */
export interface RoundNote {
  id: number;
  roundSupplierId: number;
  at: string;
  kind: "asked" | "read" | "countered" | "proposed" | "held" | "ordered" | "declined" | "entered" | "chased";
  detail: Record<string, unknown>;
  /** The newest message of the conversation when the note was written (0: none): the note goes right after it. */
  afterMessageId: number;
}

export interface NegotiationLoop {
  /**
   * The Owner sends items to quote (one tap): one request per Supplier who sells them and may be asked
   * (never a contract Supplier, never one the Owner ruled out). Items without the Owner's limit are skipped.
   */
  start(input: RoundInput): Promise<StartResult>;
  /** What `start` would ask for the same list, by the same rules; nothing is saved or sent (the night run, the morning line). */
  preview(input: RoundInput): Promise<RoundPreview>;
  /**
   * Reads a Supplier's new messages (once each) for their waiting order and acts: counter within limits
   * (sent automatically), propose for the Owner's Yes, or hold with the reason. Safe to call again.
   */
  replied(supplierId: number): Promise<void>;
  /** A reply that came on WhatsApp (stand-in), pasted by the Owner, then read like any reply. */
  paste(roundSupplierId: number, text: string): Promise<void>;
  /**
   * The Owner types or checks the prices (and the arrival day) of a reply: one the reader could not read (no ILMU
   * key, a photo), or any held item, whatever held it. Code decides as for a read one.
   */
  enter(roundSupplierId: number, input: { prices: { ingredientId: number; unitPrice: number | null }[]; arrivesOn: string | null }): Promise<void>;
  /** The Owner's Yes: the purchase order is recorded and the order message goes to that Supplier. */
  yes(roundSupplierId: number, options?: { anyway?: boolean }): Promise<{ orderId: number; message: SentMessage }>;
  /**
   * The trust ladder's step (ADR-0014): each agreed order of an allowed Supplier is placed without the Yes when every
   * rule holds (round closed, best of the round, no line held, within the limit for one order and the week's total,
   * not the 5th since a Yes, automatic sending on, shop hours); over a cap or at the 5th it is held with the reason.
   * Safe to run again (after each reply, and hourly).
   */
  autoOrder(): Promise<{ ordered: { roundSupplierId: number; orderId: number; supplierId: number; message: SentMessage["status"] }[]; held: number }>;
  /**
   * "Read wrong" on an order Stockvia placed: the Supplier goes back to 0 (and is no longer allowed). Returns the
   * message to them for the Owner to send.
   */
  readWrong(roundSupplierId: number): Promise<{ supplierId: number; text: string }>;
  /** "Cancel order" on an order: the purchase order is cancelled; returns the message to the Supplier for the Owner to send. */
  cancelOrder(roundSupplierId: number): Promise<{ supplierId: number; text: string }>;
  /** The Owner's No: nothing is ordered, nothing is sent. */
  no(roundSupplierId: number): Promise<void>;
  /** The Owner sent a prepared order message from WhatsApp. */
  markOrderSent(roundSupplierId: number): Promise<void>;
  /** Orders whose waiting message went out since (after automatic sending is on again) are marked sent. */
  settle(): Promise<void>;
  /**
   * The 12-hour reminder (spec holds): each Supplier who has not answered our last message on Telegram (a quote
   * request or counter-offer) for 12 hours gets one polite reminder, in shop hours (9:00–18:59), only while
   * automatic sending is on. Logged as `chased` and noted in the conversation. Safe to run again: one per order.
   */
  chase(): Promise<{ chased: number }>;
  board(): Promise<ReadyToOrder>;
  notes(supplierId: number): Promise<RoundNote[]>;
}
