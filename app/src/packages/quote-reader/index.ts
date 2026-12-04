/**
 * Reading a Supplier's reply (grilling-log Q39, ADR-0007): the WhatsApp text a Supplier sent,
 * read by a language model into a quote the Owner checks. The model only reads; prices are
 * compared and negotiation moves are decided by code (`purchasing`, `negotiation`).
 *
 * Every number must come with the words it was read from, and those words must be in the
 * message; a value without them is dropped and listed as missing, so the model cannot invent
 * a price. A reply the model cannot read stays with the Owner.
 */
import { parse } from "./lib/parse.js";

export type QuoteField = "unitPrice" | "quantity" | "deliveryFee" | "freeDeliveryFrom" | "minimumQuantity" | "arrivesOn" | "validUntil";

export interface QuoteReading {
  /** RM per unit. */
  unitPrice: number | null;
  /** The quantity the price was given for. */
  quantity: number | null;
  /** RM for the delivery; null when the message does not say (or only says when it is free). */
  deliveryFee: number | null;
  /** Delivery is free when the order is at least this many RM. */
  freeDeliveryFrom: number | null;
  /** The least the Supplier sells, in units. */
  minimumQuantity: number | null;
  /** YYYY-MM-DD. */
  arrivesOn: string | null;
  /** YYYY-MM-DD, inclusive. */
  validUntil: string | null;
  /** The words in the message each kept value was read from. */
  evidence: Partial<Record<QuoteField, string>>;
  /** What a quote needs that the message does not say: ask the Supplier, never guess. */
  missing: QuoteField[];
}

/** What the reader needs to know besides the text: which item and order the reply answers. */
export interface ReplyContext {
  supplier: string;
  item: string;
  unit: string;
  /** The quantity asked for. */
  quantity: number;
  /** YYYY-MM-DD in the shop's time zone: dates such as "Tuesday" or "5/12" are read from it. */
  today: string;
}

export type ReadReply = { ok: true; reading: QuoteReading } | { ok: false; reason: string };

export interface QuoteReader {
  read(text: string, context: ReplyContext): Promise<ReadReply>;
  /**
   * A screenshot of the WhatsApp chat (an image data URI): the message text is copied out first,
   * then read like pasted text; `text` is returned so the Owner sees the words each value came from.
   */
  readScreenshot(dataUri: string, context: ReplyContext): Promise<{ ok: true; text: string; reading: QuoteReading } | { ok: false; reason: string }>;
}

/**
 * The model's JSON answer → a reading, keeping only values backed by words in `text` and possible
 * for the shop (prices above 0, dates that exist, from today to 60 days ahead); null when the
 * answer is not a JSON object.
 */
export function parseQuoteReading(reply: string, context: { text: string; today: string }): QuoteReading | null {
  return parse(reply, context);
}
