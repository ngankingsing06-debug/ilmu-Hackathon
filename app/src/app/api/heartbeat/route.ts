import { heartbeat } from "../../demo-store";

/**
 * "This page is open and someone is using it" (ui/heartbeat.tsx, r6 I-1): keeps the visitor's
 * sample bakery from counting as idle while they read a screen without saving anything.
 */
/** "null" or a malformed Origin is another site, not a server error (r7 nit 1). */
function sameSite(origin: string, host: string | null): boolean {
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export async function POST(request: Request): Promise<Response> {
  const origin = request.headers.get("origin");
  if (origin && !sameSite(origin, request.headers.get("host"))) return new Response(null, { status: 403 });
  return new Response(null, { status: (await heartbeat()) ? 204 : 410 });
}
