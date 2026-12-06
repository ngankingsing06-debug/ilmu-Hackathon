import { after } from "next/server";
import { appMode } from "../../../mode";
import { shopTelegram } from "../../../store";

/**
 * Telegram's webhook for the shop's bot (ADR-0012, ticket real-shop/05). Telegram POSTs each update with
 * the secret given to setWebhook in `X-Telegram-Bot-Api-Secret-Token`; a request without it is refused
 * and nothing is kept. Each update is kept once by its update id, so Telegram's retries change nothing.
 * Only in the real shop: the demo has no bot.
 */
const PATH = "/api/hooks/telegram";
/** Telegram updates are small (text, file ids); a larger body is not Telegram. */
const MAX_BODY = 256 * 1024;

export async function POST(request: Request): Promise<Response> {
  if (appMode(process.env) !== "shop") return new Response(null, { status: 404 });
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY) return new Response(null, { status: 413 });
  // The agent reads a Supplier's reply after Telegram has its 200 (reading may take seconds per item, and a
  // slow answer makes Telegram send the update again). Outside a request (tests) it runs before answering.
  const defer = (work: () => Promise<void>) => {
    try {
      after(work);
    } catch {
      return work();
    }
  };
  const received = await shopTelegram({ headers: request.headers, rawBody, path: PATH }, { defer });
  // Telegram retries anything but 2xx: a refused request is answered 401 and dropped.
  return new Response(null, { status: received.ok ? 200 : 401 });
}
