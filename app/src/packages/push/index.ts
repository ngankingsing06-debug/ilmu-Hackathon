/**
 * push: phone alerts by Web Push (ticket real-shop/13: the morning line; ticket 11: a new order). Each
 * device that turned alerts on has one subscription (migration 0028, Owner only); the store writes a Staff
 * phone's row as the Owner after the session showed an enrolled device. The push services are reached only
 * through the `PushSender` port (protocol.ts: the real sender and the stand-in; memory.ts for tests).
 *
 *   const alerts = alertsFor(db.as(OWNER), pushSenderFromEnv(process.env));
 *   await alerts.send({ to: "owner-and-staff", message: newOrderAlert({ kind: "pickup", orderNumber: "SV-1041", items: 2 }), at })
 */
import type { Session } from "../db/index.js";
import { alertsOn, subscriptionFrom, type Alerts } from "./lib/alerts.js";
import { customerAlertsOn, type CustomerAlerts } from "./lib/customer.js";
import type { PushSender } from "./lib/types.js";

export type { AlertLocale, Alerts, Audience, Delivery } from "./lib/alerts.js";
export { newOrderAlert, type OrderKind } from "./lib/new-order.js";
export { customerOrderAlert, type CustomerAlertKind, type CustomerAlerts } from "./lib/customer.js";
export type { PushMessage, PushResult, PushSender, SendOptions } from "./lib/types.js";

export function alertsFor(session: Session, sender: PushSender): Alerts {
  return alertsOn(session, sender);
}

/** Customer order alerts (grilling-log Q56, migration 0043): `session` is the Owner's desk. */
export function customerAlertsFor(session: Session, sender: PushSender): CustomerAlerts {
  return customerAlertsOn(session, sender);
}

/** A browser's subscription, checked: a known push service's https address and well-formed keys. Throws otherwise. */
export function parsePushSubscription(value: unknown): { endpoint: string; p256dh: string; auth: string } {
  return subscriptionFrom(value);
}
