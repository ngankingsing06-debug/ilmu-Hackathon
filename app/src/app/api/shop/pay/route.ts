import { shopperIp } from "../../../shop/cart";
import { shopOnline } from "../../../store";

/**
 * Online payment for My order (ticket real-shop/12). POST {"action": "pay"} with the order's token in
 * `x-order-token`: HitPay's page again while the order waits for payment. POST {"action": "check"} with the token,
 * or with the return address's nonce in `x-return-nonce`: "Checking payment…" asks HitPay's API (once every 10 s per
 * payment, 30 times in 10 minutes per IP) and marks the order paid only through mark_paid. Nothing here reads the
 * status HitPay put in the return address. While `online_payment_live` is off: 404 to every request.
 */
const headers = { "Cache-Control": "no-store", "Content-Type": "application/json" };
const closed = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request): Promise<Response> {
  const online = await shopOnline();
  if (!online || !(await online.front.info()).onlinePaymentLive) return closed();
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return new Response(null, { status: 403 });
  let action: unknown;
  try {
    action = ((await request.json()) as { action?: unknown }).action;
  } catch {
    action = null;
  }
  const token = (request.headers.get("x-order-token") ?? "").trim();
  const nonce = (request.headers.get("x-return-nonce") ?? "").trim();
  if (action === "pay") {
    const link = await online.checkout.payLink(token);
    return link ? new Response(JSON.stringify(link), { status: 200, headers }) : new Response(JSON.stringify({ reason: "This order is not waiting for payment." }), { status: 409, headers });
  }
  if (action === "check") {
    const result = await online.checkout.check({ token: token || undefined, nonce: nonce || undefined, ip: await shopperIp() });
    return new Response(JSON.stringify({ state: result.state }), { status: result.state === "wait" ? 429 : 200, headers });
  }
  return new Response(JSON.stringify({ reason: "That cannot be done from here." }), { status: 400, headers });
}

export const GET = closed;
