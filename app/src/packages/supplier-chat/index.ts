/**
 * supplier-chat: talking to Suppliers on the shop's own channel (ADR-0012, ticket real-shop/05).
 *
 * Telegram only (user 2026-12-07). A shop bot cannot start a chat, so the Owner gives each Supplier a one-time
 * link (`t.me/<bot>?start=<code>`) once: a QR code face to face, or shared any way; the Supplier's tap binds their
 * chat. After that every message in and out goes through the Supplier messaging port, is kept with the Supplier,
 * and is logged in the agent's events. A message to a Supplier who has not tapped (or a shop without a bot) waits,
 * never a WhatsApp draft, and goes out on Telegram when they tap (while automatic sending is on).
 *
 *   const chat = supplierChatFor(db.as(OWNER), { messaging: connections.messaging, now, shop });
 *   await chat.makeLink(supplierId)      → { link, invite }   (only the code's hash is kept)
 *   await chat.receive(webhookRequest)   → bound | refused | message | stranger | repeat | ignored
 *   await chat.send(supplierId, text, "agent")
 *
 * Owner only: Postgres refuses Staff every table here (migration 0023).
 */
import type { Session } from "../db/index.js";
import type { SupplierMessaging } from "../connections/index.js";
import { chatOn } from "./lib/chat.js";
import type { SupplierChat } from "./lib/types.js";

export type { ChatFile, ChatMessage, ChatSupplier, Conversation, KeptFile, Received, SentMessage, SupplierChat, SupplierLink, WaitingMessage, WaitsFor } from "./lib/types.js";
export { MAX_KEPT_FILE_BYTES } from "./lib/chat.js";

export interface SupplierChatOptions {
  messaging: SupplierMessaging;
  /** The store's clock: a time with its zone ("2026-12-05T09:00:00+08:00"). */
  now: () => string;
  /** How the shop signs its messages ("Kedai Ah Hock"). */
  shop: string;
}

export function supplierChatFor(session: Session, options: SupplierChatOptions): SupplierChat {
  return chatOn(session, options);
}
