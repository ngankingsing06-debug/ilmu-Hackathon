/**
 * HitPay adapter of customer payment (research 2026-12-04 §1; ADR-0011). Payment request on HitPay's
 * hosted page: `POST /v1/payment-requests`, form-encoded, `X-BUSINESS-API-KEY`; status by
 * `GET /v1/payment-requests/{id}`. Webhook: `Hitpay-Signature` = hex HMAC-SHA256 of the raw JSON body
 * with that webhook endpoint's salt (not the API-key salt), compared in constant time on the raw bytes.
 * The webhook only proves HitPay sent it; whether the order is paid (amount, currency, request id) is
 * checked by the caller (`mark_paid`, ticket 12). Retry policy is not documented [unverified].
 */
import { amount, call, field, hmacHex, sameSecret, text } from "./http.js";
import type { CustomerPayment, PaymentEvent, Verified, WebhookRequest } from "./ports.js";

export interface HitpayKeys {
  apiKey: string;
  webhookSalt: string;
  sandbox: boolean;
}

export function hitpayPayment(keys: HitpayKeys, send: typeof fetch): CustomerPayment {
  const base = keys.sandbox ? "https://api.sandbox.hit-pay.com/v1" : "https://api.hit-pay.com/v1";
  const headers = { "X-BUSINESS-API-KEY": keys.apiKey, "X-Requested-With": "XMLHttpRequest" };
  const said = (body: unknown) => text(body, "message");

  return {
    async createRequest(r) {
      const form = new URLSearchParams({
        amount: r.amount.toFixed(2),
        currency: r.currency,
        reference_number: r.reference,
        redirect_url: r.redirectUrl,
      });
      if (r.expiresAfterMinutes) form.set("expires_after", `${r.expiresAfterMinutes} minutes`);
      for (const method of r.paymentMethods ?? []) form.append("payment_methods[]", method);
      if (r.name) form.set("name", r.name);
      if (r.email) form.set("email", r.email);
      if (r.phone) form.set("phone", r.phone);
      const answer = await call(send, "HitPay", `${base}/payment-requests`, {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      }, said);
      if (!answer.ok) return answer.failure;
      const id = text(answer.body, "id");
      const url = text(answer.body, "url");
      return id && url ? { kind: "checkout", id, url, status: text(answer.body, "status") ?? "pending" } : { kind: "failed", reason: "HitPay's answer had no payment request id or link" };
    },

    async status(requestId) {
      const answer = await call(send, "HitPay", `${base}/payment-requests/${encodeURIComponent(requestId)}`, { method: "GET", headers }, said);
      if (!answer.ok) return answer.failure;
      const b = answer.body;
      const id = text(b, "id");
      if (!id) return { kind: "failed", reason: "HitPay's answer had no payment request id" };
      const paid = payment(b);
      return {
        kind: "status", id, status: text(b, "status") ?? "", amount: amount(field(b, "amount")), currency: text(b, "currency")?.toUpperCase() ?? null,
        reference: text(b, "reference_number"), paymentId: paid.id, method: paid.method,
      };
    },

    verifyWebhook: (request) => verifyHitpay(keys.webhookSalt, request),
  };
}

/**
 * The payment inside a payment request: its id and how the customer paid. Read from the top level
 * (`payment_id`, `payment_type`) or the first of `payments[]` [unverified: HitPay's docs show both shapes in
 * different places; read defensively].
 */
function payment(b: unknown): { id: string | null; method: string | null } {
  const payments = field(b, "payments");
  const first = Array.isArray(payments) ? payments[0] : null;
  return {
    id: text(b, "payment_id") ?? text(first, "id"),
    method: (text(b, "payment_type") ?? text(first, "payment_type") ?? text(b, "payment_method") ?? text(first, "payment_method"))?.toLowerCase() ?? null,
  };
}

export function verifyHitpay(salt: string, request: WebhookRequest): Verified<PaymentEvent> {
  const refused = { ok: false as const, reason: "HitPay signature is missing or wrong" };
  const given = (request.headers.get("hitpay-signature") ?? "").toLowerCase();
  if (!sameSecret(given, hmacHex("sha256", salt, request.rawBody))) return refused;
  let b: unknown;
  try {
    b = JSON.parse(request.rawBody);
  } catch {
    return refused;
  }
  const requestId = text(b, "payment_request_id") ?? text(b, "id");
  if (!requestId) return { ok: false, reason: "HitPay webhook has no payment request id" };
  return {
    ok: true,
    event: {
      requestId,
      status: text(b, "status") ?? "",
      amount: amount(field(b, "amount")),
      currency: text(b, "currency")?.toUpperCase() ?? null,
      reference: text(b, "reference_number"),
      eventType: request.headers.get("hitpay-event-type"),
      paymentId: payment(b).id,
      method: payment(b).method,
    },
  };
}
