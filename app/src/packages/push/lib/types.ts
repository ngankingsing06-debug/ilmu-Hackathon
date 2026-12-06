/** A browser's push keys, as `PushSubscription.toJSON().keys` gives them (base64url). */
export interface PushSubscriptionKeys {
  p256dh: string;
  auth: string;
}

export interface Subscription extends PushSubscriptionKeys {
  endpoint: string;
}

export interface VapidKeys {
  publicKey: string;
  privateKey: string;
}

/**
 * What the service worker shows (public/sw.js): a title, one short line, and the page a tap opens. Never
 * a name, phone number, address or price of a customer (spec "new-order push").
 */
export interface PushMessage {
  title: string;
  body: string;
  /** A path in the app ("/owner/buy"). */
  url: string;
  /** A newer alert with the same tag replaces the older one on the phone. */
  tag?: string;
}

export type PushResult = { kind: "sent" } | { kind: "gone" } | { kind: "failed"; reason: string };

export interface SendOptions {
  /** How long the push service keeps it for a phone that is off. */
  ttlSeconds?: number;
  urgency?: "very-low" | "low" | "normal" | "high";
}

/** The port to the push services (ADR-0012): the real Web Push sender, the stand-in, or the memory one in tests. */
export interface PushSender {
  /** False for the stand-in: alerts cannot be turned on. */
  readonly configured: boolean;
  send(subscription: Subscription, message: PushMessage, options?: SendOptions): Promise<PushResult>;
}
