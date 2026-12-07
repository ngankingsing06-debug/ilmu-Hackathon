import { agentEventsFor } from "../../agent-events/index.js";
import type { Session } from "../../db/index.js";
import type { PushMessage, PushSender, SendOptions } from "./types.js";

export type AlertLocale = "en" | "zh" | "ms";

/** Who an alert goes to: the Owner's devices, also enrolled Staff phones, or one device (the test alert). */
export type Audience = "owner" | "owner-and-staff" | { deviceId: number };

/** What one alert reached. `reasons`: why devices failed (never an endpoint or a key). */
export interface Delivery {
  devices: number;
  delivered: number;
  failed: number;
  /** Subscriptions the push service said are gone: removed. */
  gone: number;
  reasons: string[];
}

export interface Alerts {
  /** False when the server has no VAPID keys (alerts cannot be turned on; nothing is sent). */
  readonly configured: boolean;
  /**
   * Turns alerts on for a signed-in person's device (the session already checked who they are). A Staff
   * member's device must be enrolled for them (or shared). One subscription per device: a new one replaces it.
   */
  subscribe(input: { userId: number; deviceId: number; subscription: unknown; locale: AlertLocale; at: string }): Promise<void>;
  unsubscribe(input: { deviceId: number }): Promise<void>;
  /** Whether this device has alerts on. */
  isOn(input: { deviceId: number }): Promise<boolean>;
  /**
   * Sends to every subscription of `to`, each in its own language. Gone subscriptions are removed; failures
   * are kept on the row; the alert is logged (`pushed`) with its English text.
   */
  send(input: { to: Audience; message: (locale: AlertLocale) => PushMessage; options?: SendOptions; at: string }): Promise<Delivery>;
}

/**
 * Browsers' push services. A subscription is an address the server will POST to, so only these hosts are
 * accepted (an address inside the hosting network would otherwise be reachable from a signed-in phone).
 */
const PUSH_HOSTS = [/^fcm\.googleapis\.com$/, /^updates\.push\.services\.mozilla\.com$/, /^web\.push\.apple\.com$/, /^[a-z0-9-]+\.push\.apple\.com$/, /^[a-z0-9-]+\.notify\.windows\.com$/];

export function subscriptionFrom(value: unknown): { endpoint: string; p256dh: string; auth: string } {
  const v = value as { endpoint?: unknown; keys?: { p256dh?: unknown; auth?: unknown } } | null;
  const endpoint = typeof v?.endpoint === "string" ? v.endpoint : "";
  const p256dh = typeof v?.keys?.p256dh === "string" ? v.keys.p256dh : "";
  const auth = typeof v?.keys?.auth === "string" ? v.keys.auth : "";
  let url: URL | null = null;
  try {
    url = new URL(endpoint);
  } catch {
    url = null;
  }
  // No port and no user name either: a push service's address has neither (review r1: the database caught it, with a vague message).
  if (!url || url.protocol !== "https:" || url.port !== "" || url.username !== "" || url.password !== "" || endpoint.length > 1000 || !PUSH_HOSTS.some((h) => h.test(url.hostname))) {
    throw new Error("This browser's alert address is not a known push service");
  }
  if (!/^[A-Za-z0-9_-]{87}$/.test(p256dh) || !/^[A-Za-z0-9_-]{22}$/.test(auth)) throw new Error("This browser's alert keys are not valid");
  return { endpoint, p256dh, auth };
}

/** `session`: the Owner (push_subscriptions is the Owner's only, migration 0028). */
export function alertsOn(session: Session, sender: PushSender): Alerts {
  const ownerOnly = () => {
    if (session.actor.role !== "owner") throw new Error("Only the Owner's desk keeps phone alerts");
  };

  return {
    configured: sender.configured,

    async subscribe({ userId, deviceId, subscription, locale, at }) {
      ownerOnly();
      if (!sender.configured) throw new Error("Phone alerts are not set up on this server yet");
      const s = subscriptionFrom(subscription);
      const lang: AlertLocale = locale === "zh" || locale === "ms" ? locale : "en";
      const [who] = await session.query<{ role: string; enrolled: boolean }>(
        `select u.role, (d.staff_enrolled_at is not null and (d.staff_user_id is null or d.staff_user_id = u.id)) as enrolled
         from users u cross join devices d where u.id = $1 and d.id = $2`,
        [userId, deviceId],
      );
      if (!who) throw new Error("Sign in again on this phone");
      if (who.role === "staff" && !who.enrolled) throw new Error("This phone is not enrolled for you: ask the Owner to add it");
      await session.transaction(async (tx) => {
        // The same browser address under another device (cookies cleared) moves to this device.
        await tx.query(`delete from push_subscriptions where endpoint = $1 and device_id <> $2`, [s.endpoint, deviceId]);
        await tx.query(
          `insert into push_subscriptions (endpoint, p256dh, auth, user_id, device_id, locale, created_at) values ($1, $2, $3, $4, $5, $6, $7)
           on conflict (device_id) do update set endpoint = excluded.endpoint, p256dh = excluded.p256dh, auth = excluded.auth,
             user_id = excluded.user_id, locale = excluded.locale, created_at = excluded.created_at,
             last_sent_at = null, last_failed_at = null, last_failure = null`,
          [s.endpoint, s.p256dh, s.auth, userId, deviceId, lang, at],
        );
      });
    },

    async unsubscribe({ deviceId }) {
      ownerOnly();
      await session.query(`delete from push_subscriptions where device_id = $1`, [deviceId]);
    },

    async isOn({ deviceId }) {
      ownerOnly();
      const [row] = await session.query(`select 1 from push_subscriptions where device_id = $1`, [deviceId]);
      return row !== undefined;
    },

    async send({ to, message, options, at }) {
      ownerOnly();
      const rows = await session.query<{ id: number; endpoint: string; p256dh: string; auth: string; locale: AlertLocale }>(
        `select p.id, p.endpoint, p.p256dh, p.auth, p.locale
         from push_subscriptions p join users u on u.id = p.user_id join devices d on d.id = p.device_id
         where case when $1 = 'device' then p.device_id = $2
                    when $1 = 'owner' then u.role = 'owner'
                    else u.role = 'owner' or (u.role = 'staff' and d.staff_enrolled_at is not null and (d.staff_user_id is null or d.staff_user_id = u.id)) end
         order by p.id`,
        [typeof to === "object" ? "device" : to, typeof to === "object" ? to.deviceId : null],
      );
      const delivery: Delivery = { devices: rows.length, delivered: 0, failed: 0, gone: 0, reasons: [] };
      // One device at a time: a shop has a handful, and each answer is written before the next.
      for (const row of rows) {
        const result = await sender.send(row, message(row.locale), options);
        if (result.kind === "sent") {
          delivery.delivered++;
          await session.query(`update push_subscriptions set last_sent_at = $2 where id = $1`, [row.id, at]);
        } else if (result.kind === "gone") {
          delivery.gone++;
          await session.query(`delete from push_subscriptions where id = $1`, [row.id]);
        } else {
          delivery.failed++;
          if (!delivery.reasons.includes(result.reason)) delivery.reasons.push(result.reason);
          await session.query(`update push_subscriptions set last_failed_at = $2, last_failure = $3 where id = $1`, [row.id, at, result.reason.slice(0, 300)]);
        }
      }
      const english = message("en");
      await agentEventsFor(session).record({
        kind: "pushed", by: "agent", at,
        counts: { devices: delivery.devices, delivered: delivery.delivered, failed: delivery.failed, gone: delivery.gone },
        reason: `${english.title}: ${english.body}`,
      });
      return delivery;
    },
  };
}
