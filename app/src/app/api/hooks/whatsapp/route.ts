import { after } from "next/server";
import { whatsappHookChallenge } from "../../../../packages/screens/shop";
import { appMode } from "../../../mode";
import { shopTelegram } from "../../../store";

/**
 * WhatsApp Business's webhook for Supplier messages (ticket real-shop/19). Meta first checks it with a GET that
 * must echo `hub.challenge` for the shop's verify token; then it POSTs each message signed in
 * `X-Hub-Signature-256` with the app secret. A request without a good signature is refused and nothing is kept.
 * The Supplier chat's port tells WhatsApp and Telegram apart by their headers, so both use the same receiver.
 * Only in the real shop.
 */
const PATH = "/api/hooks/whatsapp";
const MAX_BODY = 256 * 1024;

export async function GET(request: Request): Promise<Response> {
  if (appMode(process.env) !== "shop") return new Response(null, { status: 404 });
  const challenge = whatsappHookChallenge(process.env, new URL(request.url).searchParams);
  return challenge ? new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } }) : new Response(null, { status: 403 });
}

export async function POST(request: Request): Promise<Response> {
  if (appMode(process.env) !== "shop") return new Response(null, { status: 404 });
  if (!request.headers.has("x-hub-signature-256")) return new Response(null, { status: 401 });
  // Refused before the body is read (review r1, N-7); checked again after, for a request without the header.
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return new Response(null, { status: 413 });
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY) return new Response(null, { status: 413 });
  const defer = (work: () => Promise<void>) => {
    try {
      after(work);
    } catch {
      return work();
    }
  };
  const received = await shopTelegram({ headers: request.headers, rawBody, path: PATH }, { defer });
  return new Response(null, { status: received.ok ? 200 : 401 });
}
