import { after } from "next/server";
import { posHookToken } from "../../../../packages/screens/shop";
import { appMode } from "../../../mode";
import { shopPos } from "../../../store";
import { timingSafeEqual } from "node:crypto";

/**
 * Loyverse's sale notification (`receipts.update`, design 39–40). The address carries the server's token
 * (`?t=`, posHookToken); anything else is refused. The body is only a hint: its receipt numbers are fetched
 * again from Loyverse with the shop's key, after Loyverse has its 200. Only in the real shop.
 */
/** A notification carries a few receipts; a larger body is not Loyverse's. */
const MAX_BODY = 1024 * 1024;

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};

export async function POST(request: Request): Promise<Response> {
  if (appMode(process.env) !== "shop") return new Response(null, { status: 404 });
  const token = posHookToken(process.env);
  const given = new URL(request.url).searchParams.get("t") ?? "";
  if (!token || !same(given, token)) return new Response(null, { status: 401 });
  // Refused by its stated length before it is read (review r2 #8); the read is checked too, for a body without one.
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return new Response(null, { status: 413 });
  const rawBody = await request.text();
  if (rawBody.length > MAX_BODY) return new Response(null, { status: 413 });
  const pos = await shopPos();
  if (!pos) return new Response(null, { status: 404 });
  const work = async () => {
    await pos.notified(rawBody).catch(() => undefined);
  };
  try {
    after(work);
  } catch {
    // Outside a request (tests): read it before answering.
    await work();
  }
  return new Response(null, { status: 200 });
}
