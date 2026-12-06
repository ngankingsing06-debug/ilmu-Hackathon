import { appStore } from "../../../store";
import { currentRole } from "../../../session";

/**
 * "Minutes with Stockvia" (spec, ticket real-shop/04): an Owner page in the foreground reports its
 * seconds here (ui/foreground-beacon.tsx, sent with navigator.sendBeacon), and they are summed per day
 * and week in the agent's log. Only the signed-in Owner's beacons count; a beacon is small or refused.
 */
const MAX_BODY = 512;

/** "null" or a malformed Origin is another site. */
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
  if ((await currentRole()) !== "owner") return new Response(null, { status: 401 });
  const text = await request.text();
  if (text.length > MAX_BODY) return new Response(null, { status: 400 });
  let body: { seconds?: unknown; page?: unknown };
  try {
    body = JSON.parse(text);
  } catch {
    return new Response(null, { status: 400 });
  }
  try {
    await (await appStore()).owner().recordForeground(body?.seconds as number, body?.page as string);
  } catch (error) {
    // Out of range or not a Stockvia page: nothing was recorded. Anything else is the server's error.
    if (error instanceof Error && /^(Foreground seconds out of range|Not a Stockvia page)$/.test(error.message)) return new Response(null, { status: 400 });
    throw error;
  }
  return new Response(null, { status: 204 });
}
