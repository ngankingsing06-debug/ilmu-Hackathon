import { heartbeat } from "../../demo-store";
import { appMode } from "../../mode";
import { shopAnswers } from "../../store";

/**
 * Demo: "this page is open and someone is using it" (ui/heartbeat.tsx, r6 I-1), which keeps the
 * visitor's sample bakery from counting as idle while they read a screen without saving anything.
 *
 * Real shop (ticket real-shop/14): there are no sandboxes to keep, so this is the uptime monitor's check
 * (spec "Monitoring"): 204 while the shop's store opens and its database answers, 503 otherwise. It says
 * nothing else, so it needs no sign-in.
 */
/** "null" or a malformed Origin is another site, not a server error (r7 nit 1). */
function sameSite(origin: string, host: string | null): boolean {
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

const status = (code: number) => new Response(null, { status: code, headers: { "Cache-Control": "no-store" } });

/** The uptime monitor polls this (both addresses); the demo is up when its server answers. */
export async function GET(): Promise<Response> {
  if (appMode(process.env) === "shop") return status((await shopAnswers()) ? 204 : 503);
  return status(204);
}

export async function POST(request: Request): Promise<Response> {
  const origin = request.headers.get("origin");
  if (origin && !sameSite(origin, request.headers.get("host"))) return new Response(null, { status: 403 });
  if (appMode(process.env) === "shop") return GET();
  return new Response(null, { status: (await heartbeat()) ? 204 : 410 });
}
