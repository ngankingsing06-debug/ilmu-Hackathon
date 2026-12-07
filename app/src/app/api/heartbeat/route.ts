import { shopAnswers } from "../../store";

/**
 * The uptime monitor's check (ticket real-shop/14, spec "Monitoring"): 204 while the shop's store opens and its
 * database answers, 503 otherwise. It says nothing else, so it needs no sign-in.
 */
export async function GET(): Promise<Response> {
  return new Response(null, { status: (await shopAnswers()) ? 204 : 503, headers: { "Cache-Control": "no-store" } });
}
