/**
 * Lalamove API v3 adapter of transport (research 2026-12-01 §4, 2026-12-04 §3; developers.lalamove.com,
 * read 2026-12-04). Requests: `Authorization: hmac <key>:<ms>:<sig>`, sig = lowercase hex HMAC-SHA256 with
 * the secret of "<ms>\r\n<VERB>\r\n<path incl. /v3>\r\n\r\n<body>", plus `Market` and `Request-ID`; bodies
 * are wrapped in {"data": …}. Keys starting `pk_test` use the sandbox host (mock prices).
 *
 * Webhook signing is NOT on Lalamove's API page (it points to a PDF deck not read): the check below follows
 * the request recipe on the `data` field with the webhook's own `timestamp`, plus the body's `apiKey`
 * must be ours. [unverified] Confirm against a real sandbox webhook before going live.
 */
import { amount, call, field, hmacHex, sameSecret, text } from "./http.js";
import type { Place, Transport, TransportEvent, Verified, WebhookRequest } from "./ports.js";

export interface LalamoveKeys {
  apiKey: string;
  secret: string;
}

export function lalamoveTransport(keys: LalamoveKeys, send: typeof fetch, now: () => Date, requestId: () => string): Transport {
  const host = keys.apiKey.startsWith("pk_test") ? "https://rest.sandbox.lalamove.com" : "https://rest.lalamove.com";
  const said = (body: unknown) => {
    const errors = field(body, "errors");
    const first = Array.isArray(errors) ? errors[0] : null;
    return text(first, "message") ?? text(first, "id");
  };
  const request = (verb: "POST" | "PATCH", path: string, data: unknown) => {
    const body = JSON.stringify({ data });
    const ms = now().getTime();
    const signature = hmacHex("sha256", keys.secret, `${ms}\r\n${verb}\r\n${path}\r\n\r\n${body}`);
    return call(send, "Lalamove", `${host}${path}`, {
      method: verb,
      headers: { Authorization: `hmac ${keys.apiKey}:${ms}:${signature}`, Market: "MY", "Request-ID": requestId(), "Content-Type": "application/json" },
      body,
    }, said);
  };
  const stop = (p: Place) => ({ coordinates: { lat: String(p.lat), lng: String(p.lng) }, address: p.address });
  const hasPin = (p: Place) => Number.isFinite(p.lat) && Number.isFinite(p.lng);

  return {
    async quote(trip) {
      const unpinned = [trip.pickup, trip.dropoff].find((p) => !hasPin(p));
      if (unpinned) return { kind: "failed", reason: `Lalamove needs the pin of ${unpinned.address}: look the address up first` };
      const answer = await request("POST", "/v3/quotations", {
        serviceType: trip.serviceType,
        language: "en_MY",
        stops: [stop(trip.pickup), stop(trip.dropoff)],
        ...(trip.scheduleAt ? { scheduleAt: trip.scheduleAt } : {}),
      });
      if (!answer.ok) return answer.failure;
      const data = field(answer.body, "data");
      const price = field(data, "priceBreakdown");
      const stops = field(data, "stops");
      const ids = Array.isArray(stops) ? stops.map((s) => text(s, "stopId")) : [];
      const quotationId = text(data, "quotationId");
      const total = amount(field(price, "total"));
      if (!quotationId || total === null || ids.length < 2 || !ids[0] || !ids[ids.length - 1]) return { kind: "failed", reason: "Lalamove's quotation could not be read" };
      const distance = field(data, "distance");
      const metres = amount(field(distance, "value"));
      return {
        kind: "quoted",
        quotationId,
        price: total,
        currency: text(price, "currency") ?? "MYR",
        expiresAt: text(data, "expiresAt") ?? "",
        distanceM: metres === null ? null : text(distance, "unit") === "km" ? metres * 1000 : metres,
        stopIds: [ids[0], ids[ids.length - 1]!],
      };
    },

    async book({ quote, sender, recipient, remarks }) {
      const answer = await request("POST", "/v3/orders", {
        quotationId: quote.quotationId,
        sender: { stopId: quote.stopIds[0], name: sender.name, phone: sender.phone },
        recipients: [{ stopId: quote.stopIds[1], name: recipient.name, phone: recipient.phone, ...(remarks ? { remarks } : {}) }],
        isPODEnabled: true,
      });
      if (!answer.ok) return answer.failure;
      const data = field(answer.body, "data");
      const orderId = text(data, "orderId");
      return orderId ? { kind: "booked", orderId, shareLink: text(data, "shareLink") } : { kind: "failed", reason: "Lalamove's order could not be read" };
    },

    async setWebhook(url) {
      const answer = await request("PATCH", "/v3/webhook", { url });
      return answer.ok ? { ok: true } : { ok: false, reason: answer.failure.reason };
    },

    verifyWebhook: (request) => verifyLalamove(keys, request),
  };
}

export function verifyLalamove(keys: LalamoveKeys, request: WebhookRequest): Verified<TransportEvent> {
  let body: unknown;
  try {
    body = JSON.parse(request.rawBody);
  } catch {
    return { ok: false, reason: "Lalamove webhook is not JSON" };
  }
  const timestamp = text(body, "timestamp");
  const signature = text(body, "signature") ?? "";
  const data = field(body, "data");
  if (!timestamp || !request.path || !sameSecret(text(body, "apiKey") ?? "", keys.apiKey)) return { ok: false, reason: "Lalamove webhook signature is missing or wrong" };
  const expected = hmacHex("sha256", keys.secret, `${timestamp}\r\nPOST\r\n${request.path}\r\n\r\n${JSON.stringify(data)}`);
  if (!sameSecret(signature.toLowerCase(), expected)) return { ok: false, reason: "Lalamove webhook signature is missing or wrong" };
  const order = field(data, "order");
  return {
    ok: true,
    event: { eventId: text(body, "eventId") ?? "", eventType: text(body, "eventType") ?? "", orderId: text(order, "orderId"), status: text(order, "status"), data },
  };
}
