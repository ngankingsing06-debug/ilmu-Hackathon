/**
 * EasyParcel adapter of carrier quotes (research 2026-12-04 §2; easyparcel.github.io/OpenAPI).
 * OAuth 2.0 against the shop's own EasyParcel account: the shop authorises the app once (Authorization
 * Code), and the refresh token from that is kept in the environment. Each process trades it for an access
 * token (`POST /oauth/token`, Basic client_id:secret) and keeps that in memory until it expires.
 * Rates: `POST /open_api/2026-09/shipment/quotations` with postcodes, country and weight.
 * [unverified] whether EasyParcel rotates the refresh token on use (a rotated token is kept in memory only;
 * if they rotate, a durable place is needed, see ticket 03 comments); the exact top-level shape of the
 * quotations answer (read defensively: every object with `courier` and `pricing`). No webhook.
 */
import { amount, call, field, text } from "./http.js";
import type { CarrierQuotes, CarrierRate } from "./ports.js";

export interface EasyparcelKeys {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}

const HOST = "https://api.easyparcel.com";

/** Every quotation object anywhere in the answer. */
function quotationsIn(body: unknown, found: unknown[] = []): unknown[] {
  if (Array.isArray(body)) for (const item of body) quotationsIn(item, found);
  else if (body && typeof body === "object") {
    if (field(body, "courier") && field(body, "pricing")) found.push(body);
    else for (const v of Object.values(body)) quotationsIn(v, found);
  }
  return found;
}

export function easyparcelCarriers(keys: EasyparcelKeys, send: typeof fetch, now: () => Date): CarrierQuotes {
  let refreshToken = keys.refreshToken;
  let access: { token: string; until: number } | null = null;
  const said = (body: unknown) => text(body, "message") ?? text(body, "error_description") ?? text(body, "error");

  async function token(): Promise<{ ok: true; token: string } | { ok: false; reason: string }> {
    if (access && access.until > now().getTime()) return { ok: true, token: access.token };
    const answer = await call(send, "EasyParcel", `${HOST}/oauth/token`, {
      method: "POST",
      headers: { Authorization: `Basic ${Buffer.from(`${keys.clientId}:${keys.clientSecret}`).toString("base64")}`, "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken }).toString(),
    }, said);
    if (!answer.ok) return { ok: false, reason: answer.failure.reason };
    const value = text(answer.body, "access_token");
    if (!value) return { ok: false, reason: "EasyParcel gave no access token" };
    const seconds = amount(field(answer.body, "expires_in")) ?? 3600;
    // A minute early, so a token never expires on the way.
    access = { token: value, until: now().getTime() + Math.max(0, seconds - 60) * 1000 };
    refreshToken = text(answer.body, "refresh_token") ?? refreshToken;
    return { ok: true, token: value };
  }

  return {
    async rates(p) {
      const auth = await token();
      if (!auth.ok) return { kind: "failed", reason: auth.reason };
      const answer = await call(send, "EasyParcel", `${HOST}/open_api/2026-09/shipment/quotations`, {
        method: "POST",
        headers: { Authorization: `Bearer ${auth.token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          shipment: [{
            sender: { postcode: p.fromPostcode, country: "MY" },
            receiver: { postcode: p.toPostcode, country: "MY" },
            weight: p.weightKg,
            ...(p.lengthCm ? { length: p.lengthCm } : {}),
            ...(p.widthCm ? { width: p.widthCm } : {}),
            ...(p.heightCm ? { height: p.heightCm } : {}),
          }],
        }),
      }, said);
      if (!answer.ok) {
        if (answer.status === 401) access = null;
        return answer.failure;
      }
      const rates: CarrierRate[] = [];
      for (const q of quotationsIn(answer.body)) {
        const courier = field(q, "courier");
        const pricing = field(q, "pricing");
        const price = amount(field(pricing, "total_amount"));
        const serviceId = text(courier, "service_id");
        if (price === null || !serviceId) continue;
        rates.push({
          courier: text(courier, "courier_name") ?? "",
          service: text(courier, "service_name") ?? "",
          serviceId,
          price,
          currency: text(pricing, "currency") ?? "MYR",
          duration: text(q, "delivery_duration"),
        });
      }
      return { kind: "rates", rates };
    },
  };
}
