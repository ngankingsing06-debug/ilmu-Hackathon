import { readCart, shopperId, shopperIp } from "../../../shop/cart";
import { shopOnline } from "../../../store";

/**
 * Delivery options for the cart in this browser (ticket real-shop/12; spec "Delivery options" and "Quote abuse").
 * POST {"postcode": "47400", "address": "12, Jalan SS 21/1"}. The cart is the shop cookie's (no cart: no quote); the
 * postcode is checked against Malaysia's ranges and the device and IP against 10 quotes per 10 minutes before any
 * carrier is asked. While `online_payment_live` is off this route does not answer at all (404, no outside call).
 */
const headers = { "Cache-Control": "no-store", "Content-Type": "application/json" };
const closed = () => new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });

export async function POST(request: Request): Promise<Response> {
  const online = await shopOnline();
  if (!online || !(await online.front.info()).onlinePaymentLive) return closed();
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return new Response(null, { status: 403 });
  let body: { postcode?: unknown; address?: unknown } = {};
  try {
    const text = await request.text();
    if (text.length > 2048) return new Response(null, { status: 413 });
    body = JSON.parse(text) as typeof body;
  } catch {
    body = {};
  }
  const answer = await online.checkout.quotes({
    cart: await readCart(),
    postcode: typeof body.postcode === "string" ? body.postcode.slice(0, 10) : "",
    address: typeof body.address === "string" ? body.address.slice(0, 300) : null,
    device: await shopperId(),
    ip: await shopperIp(),
  });
  const status = answer.kind === "refused" ? (answer.reason === "too_many" ? 429 : answer.reason === "closed" ? 404 : 400) : 200;
  return new Response(JSON.stringify(answer), { status, headers });
}

export const GET = closed;
