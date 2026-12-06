/**
 * Billplz Payment Order V5 adapter of Supplier payout (research 2026-12-01 §1.1, 2026-12-04 §3;
 * support.billplz.com/api, read 2026-12-04). HTTP Basic with the API secret key as the username;
 * `total` in cents; `checksum` = hex HMAC-SHA512 with the X Signature key of
 * payment_order_collection_id + bank_account_number + total + epoch (no separator).
 * The callback (sent when the order is completed or refunded, to the collection's callback_url) carries
 * `checksum` over id + bank_account_number + status + total + reference_id + epoch.
 * Orders cannot be reversed: callers check approval, signed receipt and the amount in code first.
 * [unverified] whether the callback body is JSON or form-encoded: both are read. The error body shape
 * ({"error": {"message": [...]}}) is from memory, used only for the reason text.
 */
import { amount, call, field, hmacHex, sameSecret, text } from "./http.js";
import type { PayoutEvent, SupplierPayout, Verified, WebhookRequest } from "./ports.js";

export interface BillplzKeys {
  apiKey: string;
  signatureKey: string;
  collectionId: string;
  sandbox: boolean;
}

export function billplzPayout(keys: BillplzKeys, send: typeof fetch, now: () => Date): SupplierPayout {
  const base = keys.sandbox ? "https://www.billplz-sandbox.com/api" : "https://www.billplz.com/api";
  const said = (body: unknown) => {
    const message = field(field(body, "error"), "message");
    return Array.isArray(message) ? message.map(String).join("; ") : typeof message === "string" ? message : null;
  };

  return {
    async pay(p) {
      const total = String(Math.round(p.amount * 100));
      const epoch = String(Math.floor(now().getTime() / 1000));
      const form = new URLSearchParams({
        payment_order_collection_id: keys.collectionId,
        bank_code: p.bankCode,
        bank_account_number: p.accountNumber,
        name: p.accountName,
        description: p.description,
        total,
        reference_id: p.reference,
        epoch,
        checksum: hmacHex("sha512", keys.signatureKey, `${keys.collectionId}${p.accountNumber}${total}${epoch}`),
      });
      const answer = await call(send, "Billplz", `${base}/v5/payment_orders`, {
        method: "POST",
        headers: { Authorization: `Basic ${Buffer.from(`${keys.apiKey}:`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
        body: form.toString(),
      }, said);
      if (!answer.ok) return answer.failure;
      const id = text(answer.body, "id");
      return id ? { kind: "submitted", id, status: text(answer.body, "status") ?? "processing" } : { kind: "failed", reason: "Billplz's answer had no payment order id" };
    },
    verifyWebhook: (request) => verifyBillplz(keys.signatureKey, request),
  };
}

function fieldsOf(request: WebhookRequest): Record<string, string> | null {
  try {
    const parsed: unknown = JSON.parse(request.rawBody);
    if (!parsed || typeof parsed !== "object") return null;
    return Object.fromEntries(Object.entries(parsed).map(([k, v]) => [k, v === null || v === undefined ? "" : String(v)]));
  } catch {
    return Object.fromEntries(new URLSearchParams(request.rawBody));
  }
}

export function verifyBillplz(signatureKey: string, request: WebhookRequest): Verified<PayoutEvent> {
  const refused = { ok: false as const, reason: "Billplz checksum is missing or wrong" };
  const f = fieldsOf(request);
  if (!f?.id || !f.checksum) return refused;
  const source = `${f.id}${f.bank_account_number ?? ""}${f.status ?? ""}${f.total ?? ""}${f.reference_id ?? ""}${f.epoch ?? ""}`;
  if (!sameSecret(f.checksum.toLowerCase(), hmacHex("sha512", signatureKey, source))) return refused;
  const cents = amount(f.total);
  if (cents === null) return refused;
  return { ok: true, event: { id: f.id, status: f.status ?? "", amount: cents / 100, reference: f.reference_id || null } };
}
