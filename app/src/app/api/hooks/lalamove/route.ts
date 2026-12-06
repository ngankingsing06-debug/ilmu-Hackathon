import { appMode } from "../../../mode";
import { shopHook } from "../../../store";

/**
 * Lalamove's status webhook for booked trips (ADR-0012, ticket real-shop/07): the port checks the signature
 * over the body and this path; each event is kept once by its event id, so Lalamove's retries change nothing,
 * and a trip never moves backwards. Only in the real shop.
 */
const PATH = "/api/hooks/lalamove";
/** Status events are small; a larger body is not Lalamove. */
const MAX_BODY = 64 * 1024;

export async function POST(request: Request): Promise<Response> {
  if (appMode(process.env) !== "shop") return new Response(null, { status: 404 });
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY) return new Response(null, { status: 413 });
  const result = await shopHook("lalamove", { headers: request.headers, rawBody, path: PATH });
  return new Response(null, { status: result.ok ? 200 : 401 });
}
