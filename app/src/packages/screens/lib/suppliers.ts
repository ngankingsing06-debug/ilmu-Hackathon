/**
 * Manage → Suppliers and a Supplier's conversation (pic/stockvia-shop-5-negotiation.png, screens 23 and 24;
 * ticket real-shop/05; Telegram only since 2026-12-07, pic/suppliers-telegram/): how Stockvia reaches each Supplier
 * (Telegram ✓ or link not tapped), the one-time link the Owner shares once (QR or any app), and every message in and
 * out. Read and written as the Owner.
 */
import type { Bakery } from "../../day/index.js";
import { OWNER } from "../../db/index.js";
import type { ChatSupplier, Conversation, KeptFile, SentMessage, SupplierLink } from "../../supplier-chat/index.js";

export type { ChatFile as OwnerChatFile, ChatMessage as OwnerChatMessage } from "../../supplier-chat/index.js";
export type OwnerSupplier = ChatSupplier;
export type OwnerConversation = Conversation;
export type OwnerSupplierLink = SupplierLink;
export type OwnerSentMessage = SentMessage;
export type OwnerKeptFile = KeptFile;

export interface OwnerSuppliers {
  /** Every Supplier, and whether the shop has a bot at all (`telegram`). */
  list(): Promise<{ telegram: boolean; suppliers: OwnerSupplier[] }>;
  conversation(supplierId: number): Promise<OwnerConversation>;
  /** A new one-time link (the older one stops working); shown once. */
  makeLink(supplierId: number): Promise<OwnerSupplierLink>;
  cancelLink(supplierId: number): Promise<void>;
  /** The Owner's own message: on Telegram when bound, else it waits for their tap. */
  send(supplierId: number, text: string): Promise<OwnerSentMessage>;
  file(fileId: number): Promise<OwnerKeptFile | null>;
}

export function supplierScreens(bakery: Bakery, now: () => string): OwnerSuppliers {
  const chat = () => bakery.supplierChat(OWNER, now);
  return {
    async list() {
      const c = chat();
      return { telegram: c.telegram, suppliers: await c.suppliers() };
    },
    conversation: (id) => chat().conversation(id),
    makeLink: (id) => chat().makeLink(id),
    cancelLink: (id) => chat().cancelLink(id),
    send: (id, text) => chat().send(id, text, "person"),
    file: (id) => chat().file(id),
  };
}
