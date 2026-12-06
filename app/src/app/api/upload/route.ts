import { appMode } from "../../mode";
import { shopUpload } from "../../store";

/**
 * The POS computer's upload-only link (spec "Upload-only device link", board 4 screen 16). The token sits after
 * `#` in the link, so the browser never sends it in the address (no proxy or access log has it); the page's
 * script sends it in the `x-upload-token` header. GET: does the link work (204 / 403). POST: one CSV, at most
 * 4 MB; the answer says only how many lines arrived. Nothing here reads anything else.
 */
const MAX_BODY = 4_000_000;
const headers = { "Cache-Control": "no-store", "Content-Type": "application/json" };

const token = (request: Request) => (request.headers.get("x-upload-token") ?? "").trim();

export async function GET(request: Request): Promise<Response> {
  if (appMode(process.env) !== "shop") return new Response(null, { status: 404 });
  const ok = await (await shopUpload()).check(token(request));
  return new Response(null, { status: ok ? 204 : 403, headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request): Promise<Response> {
  if (appMode(process.env) !== "shop") return new Response(null, { status: 404 });
  const declared = Number(request.headers.get("content-length") ?? "0");
  const tooBig = JSON.stringify({ ok: false, reason: "That file is over 4 MB. Export fewer days at a time." });
  if (declared > MAX_BODY) return new Response(tooBig, { status: 413, headers });
  const bytes = new Uint8Array(await request.arrayBuffer());
  if (bytes.length > MAX_BODY) return new Response(tooBig, { status: 413, headers });
  const csv = new TextDecoder("utf-8", { fatal: false }).decode(bytes).replace(/^﻿/, "");
  const answer = await (await shopUpload()).send(token(request), csv);
  const status = answer.ok ? 200 : /does not work/.test(answer.reason) ? 403 : /uploads an hour/.test(answer.reason) ? 429 : 400;
  return new Response(JSON.stringify(answer), { status, headers });
}
