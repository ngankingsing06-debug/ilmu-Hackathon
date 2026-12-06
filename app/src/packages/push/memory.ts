/**
 * The in-memory push sender for tests (ADR-0012: no test reaches a real push service). It records every
 * call and answers from `script`: by endpoint, else `default` (sent).
 */
import type { PushMessage, PushResult, PushSender, SendOptions, Subscription } from "./lib/types.js";

export function memoryPushSender(script: { byEndpoint?: Record<string, PushResult>; default?: PushResult } = {}) {
  const calls: { endpoint: string; message: PushMessage; options: SendOptions }[] = [];
  const sender: PushSender = {
    configured: true,
    async send(subscription: Subscription, message: PushMessage, options: SendOptions = {}) {
      calls.push({ endpoint: subscription.endpoint, message, options });
      return script.byEndpoint?.[subscription.endpoint] ?? script.default ?? { kind: "sent" };
    },
  };
  return { sender, calls };
}
