/**
 * The stand-ins (ADR-0012): what runs while a service has no keys. Each does the honest manual version
 * of the step and says so; none pretends a step happened, none calls the network, none accepts a webhook.
 */
import { whatsappLink } from "../../agent/index.js";
import type { CarrierQuotes, CustomerPayment, Geocoder, ManualStep, SendResult, SupplierContact, SupplierMessaging, SupplierPayout, Transport, WebhookRequest } from "./ports.js";

const MONEY = new Intl.NumberFormat("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** "RM 5,340.00": with thousands separators, as the screens write money (review r2 nit). */
export const rm = (amount: number) => `RM ${MONEY.format(amount)}`;

const refuse = (service: string) => (_request: WebhookRequest) => ({ ok: false as const, reason: `${service} is not connected: no webhook is accepted` });

/** The prepared WhatsApp message the Owner sends themselves (today's behaviour). */
export function prepareOnWhatsapp(to: SupplierContact, text: string, why: string): SendResult {
  if (!to.whatsapp) return { kind: "failed", reason: `${to.name} has no WhatsApp number` };
  return { kind: "prepared", channel: "whatsapp", text, link: whatsappLink(to.whatsapp, text), why };
}

export const UNTIL = {
  telegram: "Until then: Stockvia prepares each message and you send it on WhatsApp.",
  whatsapp: "Until then: Stockvia cannot send on WhatsApp itself; you send the prepared message.",
  lalamove: "Until then: you book Lalamove in its app and tap Booked.",
  billplz: "Until then: you pay in your bank app and tap Paid.",
  hitpay: "Until then: pickup and door delivery, paid in person.",
  easyparcel: "Until then: no courier option on the shop page.",
  geocoder: "Until then: no Lalamove option on the shop page.",
} as const;

export function standInMessaging(): SupplierMessaging {
  return {
    async send(to, text) {
      return prepareOnWhatsapp(to, text, "Telegram is not connected: send it from your WhatsApp.");
    },
    startLink: () => null,
    async setWebhook() {
      return { ok: false, reason: "Telegram is not connected" };
    },
    verifyWebhook: refuse("Telegram"),
  };
}

export function standInTransport(): Transport {
  return {
    async quote(trip) {
      return { kind: "manual", instructions: `Book a Lalamove in your app: pickup ${trip.pickup.address}, drop ${trip.dropoff.address}, then tap Booked.` };
    },
    async book() {
      return { kind: "manual", instructions: "Book the Lalamove in your app, then tap Booked." };
    },
    async setWebhook() {
      return { ok: false, reason: "Lalamove is not connected" };
    },
    verifyWebhook: refuse("Lalamove"),
  };
}

export function standInPayout(): SupplierPayout {
  return {
    async pay(p) {
      return { kind: "manual", instructions: `Pay ${rm(p.amount)} to ${p.supplier} in your bank app (reference ${p.reference}), then tap Paid.` };
    },
    verifyWebhook: refuse("Billplz"),
  };
}

const PAY_IN_PERSON: ManualStep = {
  kind: "manual",
  instructions: "Online payment is not connected: the customer pays at pickup or at the door, and you mark the order paid.",
};

export function standInPayment(): CustomerPayment {
  return {
    createRequest: async () => PAY_IN_PERSON,
    status: async () => PAY_IN_PERSON,
    verifyWebhook: refuse("HitPay"),
  };
}

export function standInCarriers(): CarrierQuotes {
  return { rates: async () => ({ kind: "manual", instructions: "Courier prices are not connected: offer pickup or your own delivery." }) };
}

export function standInGeocoder(): Geocoder {
  return { geocode: async () => ({ kind: "manual", instructions: "Address lookup is not connected: Lalamove prices need the pin from Google Maps." }) };
}
