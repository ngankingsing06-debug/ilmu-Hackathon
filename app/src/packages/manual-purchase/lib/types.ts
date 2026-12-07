import type { MessageLanguage } from "../../agent/index.js";
import type { SupplierChat } from "../../supplier-chat/index.js";

export const TRANSPORT_WAYS = ["supplier_delivers", "self_pickup", "lalamove", "other"] as const;
export const PAYMENT_WAYS = ["bank_transfer", "cash_on_delivery", "credit_terms", "ewallet", "other"] as const;

/**
 * draft: being written. failed: the channel refused the message. unknown: the send got no answer, so the
 * message may or may not have reached the Supplier. placed: the purchase order exists.
 */
export type ManualState = "draft" | "sending" | "failed" | "unknown" | "placed";

/** What was agreed about the delivery; each is null until known ("to be confirmed"). Payment is the agreed way to pay, never that it is paid. */
export interface ManualTerms {
  expectedOn: string | null;
  transport: (typeof TRANSPORT_WAYS)[number] | null;
  payment: (typeof PAYMENT_WAYS)[number] | null;
  note: string | null;
}

export interface ManualLine {
  ingredientId: number;
  item: string;
  /** The stock unit: kg, l or pcs. */
  unit: string;
  /** How the Owner typed it: by stock unit, or by case. */
  enteredAs: "unit" | "case";
  /** Stock units, or cases. */
  quantity: number;
  /** RM for one stock unit, or for one case. */
  price: number;
  /** Stock units in a case (1 when typed by stock unit). */
  caseSize: number;
  /** The quantity in stock units: what the purchase order's line says. */
  units: number;
  /** RM for the line. */
  amount: number;
}

export interface ManualPurchase extends ManualTerms {
  id: number;
  supplierId: number;
  supplier: string;
  /** The Supplier tapped their Telegram link: Stockvia can send to them. */
  telegram: boolean;
  state: ManualState;
  /** Why the last send failed. */
  failure: string | null;
  /** The purchase order, once placed. */
  orderId: number | null;
  placedAs: "telegram" | "recorded" | null;
  lines: ManualLine[];
  total: number;
  updatedAt: string;
}

export interface ManualInput extends Partial<ManualTerms> {
  supplierId: number;
  lines: { ingredientId: number; enteredAs: "unit" | "case"; quantity: number; price: number }[];
}

/** What the form offers: the shop's Suppliers and every item it stocks, suggested tonight or not. */
export interface ManualChoices {
  suppliers: { id: number; name: string; telegram: boolean; leadDays: number }[];
  items: { ingredientId: number; name: string; category: string | null; unit: string; caseSize: number; defaultSupplierId: number | null }[];
  /** The latest price on record, RM per stock unit, by `${supplierId}:${ingredientId}`. */
  prices: Record<string, number>;
}

export type SendOutcome =
  | { status: "sent"; orderId: number }
  | { status: "failed"; reason: string }
  /** No answer came back: the Owner checks the conversation before sending again. */
  | { status: "unknown" };

export interface ManualPurchases {
  choices(): Promise<ManualChoices>;
  /** Not yet placed, newest first. */
  drafts(): Promise<ManualPurchase[]>;
  get(id: unknown): Promise<ManualPurchase>;
  /** A new draft, or (with `id`) the draft rewritten. A placed or sending one is refused. */
  save(input: unknown, id?: unknown): Promise<ManualPurchase>;
  remove(id: unknown): Promise<void>;
  /**
   * A draft filled from the Owner's words (ILMU, grilling-log Q65): the Supplier by name (or the first item's usual
   * Supplier), each item by name, the latest price on record. Nothing is sent. It throws, and makes no draft, when
   * a name matches nothing or several things. `unpriced`: items with no price on record (RM 0 on the draft).
   */
  draft(request: unknown): Promise<{ purchase: ManualPurchase; unpriced: string[] }>;
  /**
   * The Owner's confirmed Send on Telegram: the message goes out once, then the purchase order is made and
   * marked sent. Two taps at once send once. After `unknown`, sending again needs `again: true` (the Owner
   * has checked the conversation).
   */
  send(id: unknown, options?: { again?: boolean }): Promise<SendOutcome>;
  /** Already ordered by phone, WhatsApp or in person: the purchase order is made, no message goes out. */
  record(id: unknown): Promise<{ orderId: number }>;
  /** A placed manual purchase by its order; null for any other order. */
  ofOrder(orderId: unknown): Promise<ManualPurchase | null>;
  /** Fill in or change what was agreed, while the order is on the way. A new arrival day moves the order's. */
  setTerms(orderId: unknown, terms: unknown): Promise<void>;
}

export interface ManualPurchaseOptions {
  chat: SupplierChat;
  /** The store's clock: a time with its zone. */
  now: () => string;
  /** Today in the shop (YYYY-MM-DD). */
  today: () => string;
  shop: string;
  language: () => MessageLanguage;
}
