"use server";
/**
 * Phone alerts from the app (ticket real-shop/13): "Turn on morning alerts" on the Owner's phone, "Turn on
 * order alerts" on an enrolled Staff phone. The person and the device come from the merchant session (a
 * Staff session is only valid on a still-enrolled device); the browser sends only its push subscription.
 */
import { currentLanguage } from "./language";
import { asResult, sessionActor } from "./session";
import { shopAlerts } from "./store";

async function who() {
  const [alerts, actor] = await Promise.all([shopAlerts(), sessionActor()]);
  if (!alerts) throw new Error("Phone alerts are only in the real shop.");
  if (!actor || actor.mustChangePassword) throw new Error("Sign in on this phone first.");
  return { alerts, actor: { userId: actor.userId, deviceId: actor.deviceId } };
}

/** Whether this phone has alerts on, and the key the browser subscribes with (null: not set up on the server). */
export async function pushState(): Promise<{ configured: boolean; on: boolean; publicKey: string | null }> {
  const alerts = await shopAlerts();
  const actor = await sessionActor();
  if (!alerts || !actor) return { configured: false, on: false, publicKey: null };
  return { configured: alerts.publicKey !== null, on: await alerts.isOn({ userId: actor.userId, deviceId: actor.deviceId }), publicKey: alerts.publicKey };
}

/** `subscription`: the browser's `PushSubscription.toJSON()`. */
export async function subscribePush(subscription: unknown) {
  return asResult(async () => {
    const { alerts, actor } = await who();
    await alerts.subscribe(actor, subscription, await currentLanguage());
    return { on: true as const };
  });
}

export async function unsubscribePush() {
  return asResult(async () => {
    const { alerts, actor } = await who();
    await alerts.unsubscribe(actor);
    return { on: false as const };
  });
}

export async function testPush() {
  return asResult(async () => {
    const { alerts, actor } = await who();
    const delivery = await alerts.test(actor);
    if (delivery.delivered === 0) throw new Error(delivery.reasons[0] ?? (delivery.gone ? "This phone's alerts were switched off: turn them on again" : "No alert was sent"));
    return { delivered: delivery.delivered };
  });
}
