/**
 * Reading a Supplier's reply (grilling-log Q39, ADR-0007): the WhatsApp text a Supplier sent,
 * read by a language model into a quote the Owner checks. The model only reads; prices are
 * compared and negotiation moves are decided by code (`purchasing`, `negotiation`).
 *
 * Every number must come with the words it was read from, and those words must be in the
 * message; a value without them is dropped and listed as missing, so the model cannot invent
 * a price. A reply the model cannot read stays with the Owner.
 *
 * v2 (2026-12-06, after the live run in result/prototypes/quote-eval/): the model copies every price with
 * its words; code decides which item each is for (`supplier_items` names), converts pack prices to the
 * shop's unit, and holds tiers, unmatched packs and replies that do not say SST in or out.
 * `tests/fixtures/ilmu-answers.json` holds real ILMU answers: the parser is tested against them.
 */
import { withSst } from "./lib/checks.js";
import { arrivalIn as arrivalDay } from "./lib/dates.js";
import { interpret } from "./lib/read.js";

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
  /**
   * Why the Owner must look before anything is decided, found by code in the words: a tier or two prices for
   * the item, a pack that does not match `supplier_items`, SST in or out not said, two readers that disagree.
   * Absent when the reader does not check (a test's controlled reader, prices the Owner typed).
   */
  holds?: ReadingHold[];
  /** What the message says about SST; absent when the reader did not check. */
  sst?: "included" | "excluded" | "not_stated";
  /** Who read the price: the model, Stockvia's code reader, or both agreeing (stronger). */
  readBy?: "model" | "code" | "both";
  /** The price as the Supplier wrote it, before code turned it into RM per shop unit. */
  stated?: { price: number; per: "unit" | "pack" | "kg"; unitsPerPack: number | null };
}

export interface ReadingHold {
  kind: "tiered" | "pack" | "sst" | "disagree";
  /** In plain words, with the prices: shown to the Owner. */
  reason: string;
  /** The message's own words it is about. */
  words: string;
  /** The numbers of the reason, for the Owner's words in their language ("disagree": `model` and `code`). */
  values?: Record<string, number>;
}

/** How a Supplier names and packs one of the shop's items (`supplier_items`). */
export interface SupplierItem {
  /** The Supplier's own names for it, as they write them ("tepung kek mawar 1kg", "8寸蛋糕盒"). */
  names: string[];
  /** The Supplier's own code for it, if they use one. */
  code?: string | null;
  /** Shop units in one of their packs (a carton of 12; a 5 kg tub of an item sold per kg = 5). */
  unitsPerPack: number;
  /** "carton 12 × 1 kg": shown to the model only. */
  packLabel?: string | null;
}

/** What the reader needs to know besides the text: which item and order the reply answers. */
export interface ReplyContext {
  supplier: string;
  item: string;
  /** The shop's unit for the item (pcs, kg, l): every price comes out per one of these. */
  unit: string;
  /** The quantity asked for, in `unit`. */
  quantity: number;
  /** YYYY-MM-DD in the shop's time zone: dates such as "Tuesday" or "5/12" are read from it. */
  today: string;
  /** The Supplier's names and pack for this item. Without it, a price must name `item` itself. */
  own?: SupplierItem;
  /** The Supplier's names for their other items: a price next to one of these is not for this item. */
  others?: string[][];
  /** This item was the only one in the request: a reply that names no item at all is about it. Default true. */
  alone?: boolean;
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
 * answer is not a JSON object. Any answer shape ILMU has been seen to give is understood (`lib/answer.ts`).
 * Without the Supplier's names for the item, a price is taken for the item asked (the controlled readers of tests).
 */
export function parseQuoteReading(reply: string, context: { text: string; today: string }): QuoteReading | null {
  return interpret(reply, context.text, { today: context.today });
}

/**
 * Quote reader v2: the answer read against everything the shop knows about the item (`supplier_items` names,
 * pack, the Supplier's other items) — which item each price is for, the pack price turned into RM per shop
 * unit, tiers and unmatched packs held — then SST checked on the whole reply.
 */
export function readQuoteAnswer(reply: string, text: string, context: ReplyContext): QuoteReading | null {
  const reading = interpret(reply, text, context);
  return reading && withSst(reading, text, context.item);
}

/**
 * The arrival day a Supplier's message gives, read by code ("hantar Rabu", "星期三送到", "can deliver 8/12"), with
 * the words it was read from; null when it gives none, or two that disagree.
 */
export function arrivalIn(text: string, today: string): { date: string; words: string } | null {
  return arrivalDay(text, today);
}

/** SST in or out, checked by code on a reply; a price from a reply that does not say is held (`holds`). */
export function checkSst(reading: QuoteReading, text: string, item: string): QuoteReading {
  return withSst(reading, text, item);
}