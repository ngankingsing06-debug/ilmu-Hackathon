
export const dynamic = "force-dynamic";

/**
 * The counter QR's fixed address (grilling-log Q59, pic/v3-customer/04): every printed code holds /qr, and this
 * sends the customer on to the shop. Temporary (307) and never cached, so a phone that scanned it before follows
 * wherever it leads now; changing where it leads never means reprinting.
 */
export function GET(): Response {
  return new Response(null, { status: 307, headers: { Location: "/shop", "Cache-Control": "no-store" } });
}
