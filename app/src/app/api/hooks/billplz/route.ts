import { shopHook } from "../../../store";

/**
 * Billplz's Payment Order callback (ADR-0012, ticket real-shop/07): the port checks the X Signature checksum;
 * each callback is kept once, and only a completed order for the amount Stockvia submitted marks the Supplier
 * paid.
 */
const PATH = "/api/hooks/billplz";
const MAX_BODY = 32 * 1024;

export async function POST(request: Request): Promise<Response> {
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY) return new Response(null, { status: 413 });
  const result = await shopHook("billplz", { headers: request.headers, rawBody, path: PATH });
  return new Response(null, { status: result.ok ? 200 : 401 });
}
