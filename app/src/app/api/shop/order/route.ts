import { wordsFor } from "../../../errors";
import { shopOnline } from "../../../store";

/**
 * My order (ticket real-shop/11; spec "My order"). The order's private token sits after `#` in the customer's
 * link, so it is never in an address a proxy or access log keeps; the page's script sends it in the
 * `x-order-token` header. GET: the order's status and items (never the address or phone), 404 for a token
 * that names no order. POST {"action":"cancel"}: the customer's own cancel. POST {"action":"alerts", "set": "state" |
 * "on" | "off", "subscription", "locale"}: this browser's alerts for the order (grilling-log Q56), answered {"on"}.
 * Only in the real shop.
 */
const headers = { "Cache-Control": "no-store", "Content-Type": "application/json" };
const token = (request: Request) => (request.headers.get("x-order-token") ?? "").trim();

export async function GET(request: Request): Promise<Response> {
  const online = await shopOnline();
  if (!online) return new Response(null, { status: 404 });
  const order = await online.front.order(token(request));
  return order ? new Response(JSON.stringify(order), { status: 200, headers }) : new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request): Promise<Response> {
  const online = await shopOnline();
  if (!online) return new Response(null, { status: 404 });
  // Only this site's own page may ask (a form on another site cannot set the header anyway).
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return new Response(null, { status: 403 });
  let body: { action?: unknown; set?: unknown; subscription?: unknown; locale?: unknown } = {};
  try {
    body = ((await request.json()) as typeof body) ?? {};
  } catch {
    body = {};
  }
  const action = body.action;
  if (action === "alerts") {
    const set = body.set === "on" || body.set === "off" ? body.set : "state";
    try {
      const locale = body.locale === "zh" || body.locale === "ms" ? body.locale : "en";
      const on = await online.front.alerts(token(request), set, body.subscription, locale);
      return new Response(JSON.stringify({ on }), { status: 200, headers });
    } catch (e) {
      return new Response(JSON.stringify({ reason: wordsFor(e) }), { status: 400, headers });
    }
  }
  if (action !== "cancel") return new Response(JSON.stringify({ reason: "That cannot be done from here." }), { status: 400, headers });
  try {
    return new Response(JSON.stringify(await online.front.cancel(token(request))), { status: 200, headers });
  } catch (e) {
    return new Response(JSON.stringify({ reason: wordsFor(e) }), { status: 400, headers });
  }
}
