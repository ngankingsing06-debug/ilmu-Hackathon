import type { WebhookRequest } from "../../connections/index.js";

/** One Supplier as the Suppliers list shows them, with how Stockvia reaches them. */
export interface ChatSupplier {
  id: number;
  name: string;
  /** Digits, country code first; null when none is kept. */
  whatsapp: string | null;
  /** The items they supply, by name (their default items and the ones they quoted). */
  items: string[];
  /** Days ahead an order must be placed. */
  leadDays: number;
  /**
   * connected: their chat is bound. link-made: a link is waiting for their tap. not-tapped: no link out.
   * off: the shop has no bot yet, so every message waits until it has one and they tap.
   */
  telegram: "connected" | "link-made" | "not-tapped" | "off";
  /** Who tapped, as Telegram named them. */
  tappedBy: string | null;
  boundAt: string | null;
  linkMadeAt: string | null;
  /** The newest message in or out (ISO), or null. */
  lastMessageAt: string | null;
  /** Messages waiting for them to tap their Telegram link. */
  waiting: number;
}

export interface SupplierLink {
  /** `https://t.me/<bot>?start=<code>`: shown once, only its code's hash is kept. */
  link: string;
  /** The invitation the Owner shares, any way they like (the phone's share sheet). */
  invite: string;
}

export interface SentMessage {
  /** The kept message; for `paused`, the waiting message's own id (paused_messages). */
  id: number;
  /**
   * paused: it reached no port and waits (`waitsFor`). `prepared` is only in old history: a wa.me draft from
   * before Suppliers moved to Telegram only.
   */
  status: "sent" | "prepared" | "failed" | "paused";
  channel: "telegram" | "whatsapp";
  /** For `prepared`: the wa.me link the Owner taps to send it. */
  link: string | null;
  failure: string | null;
  /** For `paused`: link, they have not tapped their Telegram link yet; switch, automatic sending is off. */
  waitsFor?: WaitsFor;
}

/** What a waiting message waits for: the Supplier's tap on their link, or the Owner's Send (the stop switch). */
export type WaitsFor = "link" | "switch";

/** One of the agent's messages waiting since automatic sending was off. */
export interface WaitingMessage {
  /** The paused message's id. */
  id: number;
  supplierId: number;
  supplier: string;
  text: string;
  /** ISO, UTC. */
  at: string;
}

export interface ChatFile {
  id: number;
  kind: "photo" | "document";
  fileName: string | null;
  mimeType: string | null;
  size: number | null;
  /** The file is kept here and can be opened; otherwise `note` says why and where to find it. */
  kept: boolean;
  note: string | null;
}

export interface ChatMessage {
  /** Negative for a message waiting while automatic sending is off (minus its paused_messages id). */
  id: number;
  direction: "in" | "out";
  channel: "telegram" | "whatsapp";
  /** paused: our message waiting (`waitsFor`): nothing reached the port yet. */
  status: "sent" | "prepared" | "failed" | "received" | "paused";
  waitsFor?: WaitsFor;
  text: string | null;
  /** ISO, UTC. */
  at: string;
  by: "agent" | "owner" | "supplier";
  link: string | null;
  failure: string | null;
  files: ChatFile[];
}

export interface Conversation {
  supplier: ChatSupplier;
  /** Oldest first. */
  messages: ChatMessage[];
}

export interface KeptFile {
  fileName: string | null;
  mimeType: string | null;
  bytes: Uint8Array;
}

/**
 * What a webhook did. `repeat`: Telegram sent this update before and it changed nothing now.
 * `ignored`: not a message (an edit, a join). Refused requests (`ok: false`) keep nothing.
 */
export type Received =
  | {
      ok: true; outcome: "bound" | "refused" | "message" | "stranger" | "repeat" | "ignored"; supplierId: number | null;
      /** Only for a request that carried several messages (WhatsApp batches): every Supplier whose message was kept. */
      supplierIds?: number[];
    }
  | { ok: false; reason: string };

export interface SupplierChat {
  /** A bot is connected: links can be made and bound chats get messages on Telegram. */
  readonly telegram: boolean;
  suppliers(): Promise<ChatSupplier[]>;
  /** A new one-time link for a Supplier (any older link stops working). Throws without a bot. */
  makeLink(supplierId: number): Promise<SupplierLink>;
  /** The Supplier's waiting link stops working. */
  cancelLink(supplierId: number): Promise<void>;
  /**
   * Sends on Telegram, keeps and logs it. A Supplier who has not tapped their link gets nothing yet: the
   * message waits (`paused`, waitsFor `link`) and goes out on Telegram when they tap. The agent's messages
   * (`by: "agent"`) are also the stop switch's: while automatic sending is off they wait (waitsFor `switch`)
   * until `releasePaused`. The Owner's own (`person`) to a bound chat always go.
   */
  send(supplierId: number, text: string, by: "agent" | "person"): Promise<SentMessage>;
  /**
   * The messages that wait for the Owner's Send (automatic sending was off), oldest first. Messages waiting
   * for a Supplier's tap are not here: they go by themselves. Turning the switch on again
   * sends none of them by itself (ADR-0014): the Owner chooses Send or Cancel for each.
   */
  waiting(): Promise<WaitingMessage[]>;
  /** The Owner's Send on one waiting message: it goes now, once. Refused while automatic sending is off. */
  releasePaused(pausedId: number): Promise<SentMessage>;
  /** The Owner's Cancel on one waiting message: it never goes. */
  cancelPaused(pausedId: number): Promise<void>;
  /**
   * A Supplier's reply that came on WhatsApp (they are on the stand-in), pasted in by the Owner: kept as
   * their message and logged as received. Returns its id.
   */
  paste(supplierId: number, text: string): Promise<number>;
  conversation(supplierId: number): Promise<Conversation>;
  /** A kept photo or document; null when it was kept as a reference only (or does not exist). */
  file(fileId: number): Promise<KeptFile | null>;
  /** One Telegram webhook request, verified, kept once and acted on. */
  receive(request: WebhookRequest): Promise<Received>;
}
