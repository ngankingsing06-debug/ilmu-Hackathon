/**
 * negotiation-loop: the agent negotiates with Suppliers and the Owner says Yes (ticket real-shop/06,
 * ADR-0007, ADR-0012, pic/stockvia-shop-5-negotiation.png 23–25).
 *
 * The Owner sends the Buy list to quote in one tap. The agent asks each Supplier who sells the items (one
 * message each, through the Supplier chat: Telegram when bound, else prepared for WhatsApp). Each reply is
 * read by the quote reader (the model only reads; the text is untrusted data) into offers, and code decides
 * per item (`negotiation.decideNext` within the Owner's limit, plus the holds): counter once (sent
 * automatically), propose the price for the Owner's Yes, or hold it with the reason. Nothing is ordered
 * without the Owner's Yes; on Yes the purchase order is recorded and the order message goes to that
 * Supplier. Every send goes through `SupplierChat.send`, where the stop switch is checked. Every step is
 * an agent event and a note in the conversation.
 *
 *   const loop = negotiationLoopFor(db.as(OWNER), { chat, reader, now, today, shop, language });
 *   await loop.start({ needBy, lines })    → requests out
 *   await loop.replied(supplierId)          → after the webhook kept their message
 *   await loop.board()                      → Ready to order (screen 25)
 *   await loop.yes(roundSupplierId)         → order recorded and sent
 *
 * Owner only: Postgres refuses Staff every table here (migration 0024).
 */
import type { Session } from "../db/index.js";
import { loopOn, type LoopOptions } from "./lib/loop.js";
import type { NegotiationLoop } from "./lib/types.js";

export type { HoldKind, NegotiationLoop, OfferLine, OfferStatus, ReadyToOrder, RoundInput, RoundNote, RoundPreview, StartResult, SupplierOrder, SupplierOrderStatus } from "./lib/types.js";
export type { LoopOptions } from "./lib/loop.js";
export { BASELINE_BAND, ROUNDS } from "./lib/decide.js";

export function negotiationLoopFor(session: Session, options: LoopOptions): NegotiationLoop {
  return loopOn(session, options);
}
