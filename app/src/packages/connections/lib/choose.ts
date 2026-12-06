/**
 * Which adapter runs for each port: the real one when all of its keys are set, the stand-in otherwise
 * (ADR-0012). A service with only some keys set runs its stand-in and lists the missing names, so a
 * half-configured service never half-works.
 */
import { randomUUID } from "node:crypto";
import type { ConnectionStatus, Connections, Env, Service } from "./ports.js";
import { standInCarriers, standInGeocoder, standInMessaging, standInPayment, standInPayout, standInTransport, UNTIL } from "./stand-ins.js";
import { billplzPayout } from "./billplz.js";
import { easyparcelCarriers } from "./easyparcel.js";
import { googleGeocoder } from "./google-geocoder.js";
import { hitpayPayment } from "./hitpay.js";
import { lalamoveTransport } from "./lalamove.js";
import { telegramMessaging } from "./telegram.js";

export interface Deps {
  /** The HTTP client; tests pass a recording stub. */
  fetch?: typeof fetch;
  /** The clock; Lalamove signs the time. */
  now?: () => Date;
  /** Request ids for Lalamove. */
  requestId?: () => string;
}

interface ServiceKeys {
  service: Service;
  label: string;
  /** Every one must be set for the real adapter. */
  keys: string[];
  /** Optional: "1" or "true" means the service's sandbox (test money, mock deliveries). */
  sandbox?: string;
}

export const SERVICES: ServiceKeys[] = [
  { service: "telegram", label: "Telegram (Suppliers)", keys: ["TELEGRAM_BOT_TOKEN", "TELEGRAM_BOT_USERNAME", "TELEGRAM_WEBHOOK_SECRET"] },
  { service: "lalamove", label: "Lalamove (transport)", keys: ["LALAMOVE_API_KEY", "LALAMOVE_API_SECRET"] },
  { service: "billplz", label: "Billplz (paying Suppliers)", keys: ["BILLPLZ_API_KEY", "BILLPLZ_X_SIGNATURE_KEY", "BILLPLZ_PAYMENT_ORDER_COLLECTION_ID"], sandbox: "BILLPLZ_SANDBOX" },
  { service: "hitpay", label: "HitPay (customers paying)", keys: ["HITPAY_API_KEY", "HITPAY_WEBHOOK_SALT"], sandbox: "HITPAY_SANDBOX" },
  { service: "easyparcel", label: "EasyParcel (couriers)", keys: ["EASYPARCEL_CLIENT_ID", "EASYPARCEL_CLIENT_SECRET", "EASYPARCEL_REFRESH_TOKEN"] },
  { service: "geocoder", label: "Google Maps (address lookup)", keys: ["GOOGLE_MAPS_API_KEY"] },
];

const value = (env: Env, name: string) => env[name]?.trim() || "";
const yes = (env: Env, name: string | undefined) => !!name && ["1", "true", "yes"].includes(value(env, name).toLowerCase());

/** Lalamove's sandbox keys start `pk_test`; production keys `pk_prod`. */
const isSandbox = (env: Env, s: ServiceKeys) => (s.service === "lalamove" ? value(env, "LALAMOVE_API_KEY").startsWith("pk_test") : yes(env, s.sandbox));

export function connectionsFromEnv(env: Env, deps: Deps = {}): Connections {
  const send = deps.fetch ?? fetch;
  const now = deps.now ?? (() => new Date());
  const ready = (service: Service) => SERVICES.find((s) => s.service === service)!.keys.every((k) => value(env, k));

  const status: ConnectionStatus[] = SERVICES.map((s) => {
    const missing = s.keys.filter((k) => !value(env, k));
    if (!missing.length) return { service: s.service, label: s.label, state: isSandbox(env, s) ? "test" : "connected", until: null, missing: [] };
    const state = missing.length === s.keys.length ? "not-yet" : "incomplete";
    return { service: s.service, label: s.label, state, until: UNTIL[s.service], missing: state === "not-yet" ? [] : missing };
  });

  return {
    messaging: ready("telegram")
      ? telegramMessaging({ token: value(env, "TELEGRAM_BOT_TOKEN"), username: value(env, "TELEGRAM_BOT_USERNAME"), webhookSecret: value(env, "TELEGRAM_WEBHOOK_SECRET") }, send)
      : standInMessaging(),
    transport: ready("lalamove")
      ? lalamoveTransport({ apiKey: value(env, "LALAMOVE_API_KEY"), secret: value(env, "LALAMOVE_API_SECRET") }, send, now, deps.requestId ?? (() => randomUUID()))
      : standInTransport(),
    payout: ready("billplz")
      ? billplzPayout({
          apiKey: value(env, "BILLPLZ_API_KEY"), signatureKey: value(env, "BILLPLZ_X_SIGNATURE_KEY"),
          collectionId: value(env, "BILLPLZ_PAYMENT_ORDER_COLLECTION_ID"), sandbox: yes(env, "BILLPLZ_SANDBOX"),
        }, send, now)
      : standInPayout(),
    payment: ready("hitpay")
      ? hitpayPayment({ apiKey: value(env, "HITPAY_API_KEY"), webhookSalt: value(env, "HITPAY_WEBHOOK_SALT"), sandbox: yes(env, "HITPAY_SANDBOX") }, send)
      : standInPayment(),
    carriers: ready("easyparcel")
      ? easyparcelCarriers({ clientId: value(env, "EASYPARCEL_CLIENT_ID"), clientSecret: value(env, "EASYPARCEL_CLIENT_SECRET"), refreshToken: value(env, "EASYPARCEL_REFRESH_TOKEN") }, send, now)
      : standInCarriers(),
    geocoder: ready("geocoder") ? googleGeocoder(value(env, "GOOGLE_MAPS_API_KEY"), send) : standInGeocoder(),
    status,
  };
}
