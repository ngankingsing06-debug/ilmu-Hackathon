import { appMode } from "../../../mode";
import { shopOnline } from "../../../store";

/**
 * HitPay's payment notification (ADR-0011; ticket real-shop/12). The endpoint is registered once in HitPay's
 * dashboard; its salt is HITPAY_WEBHOOK_SALT. The port checks `Hitpay-Signature` over the raw body (a bad one only
 * raises the hourly counter and gets 401), then mark_paid() checks the request id, amount and currency, as the
 * only role allowed to. A repeat changes nothing. Only in the real shop.
 */
/** A payment request notification is small; a larger body is not HitPay. */
const MAX_BODY = 64 * 1024;

export async function POST(request: Request): Promise<Response> {
  if (appMode(process.env) !== "shop") return new Response(null, { status: 404 });
  const online = await shopOnline();
  if (!online) return new Response(null, { status: 404 });
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY) return new Response(null, { status: 413 });
  const result = await online.hitpayHook({ headers: request.headers, rawBody, path: "/api/hooks/hitpay" });
  return new Response(null, { status: result.ok ? 200 : 401 });
}
