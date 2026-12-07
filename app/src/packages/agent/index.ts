/**
 * agent: the messages the AI agent PREPARES for the Owner to send from their own WhatsApp.
 *
 * ADR-0003: the agent prepares, a human sends. Every function here is pure and returns text
 * plus a wa.me link with that text filled in. Nothing in this package sends anything, and
 * nothing may be added that does.
 */
export type { PreparedMessage } from "./lib/whatsapp.js";
export { whatsappLink } from "./lib/whatsapp.js";
export type { MessageLanguage } from "./lib/words.js";
export { orderMessage } from "./lib/order.js";
export { chaseMessage, combinedOrderMessage, counterOfferMessage, counterOffersMessage, misreadMessage, orderCancelMessage, priceConfirmationMessage, quoteRequestMessage } from "./lib/drafts.js";
export type { NegotiationMessage } from "./lib/negotiation.js";
export { negotiationMessage } from "./lib/negotiation.js";
export { returnMessage } from "./lib/return.js";
