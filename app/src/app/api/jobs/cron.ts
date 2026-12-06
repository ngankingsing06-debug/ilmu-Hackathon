import { timingSafeEqual } from "node:crypto";
import { appMode } from "../../mode";

/** CRON_SECRET shorter than this is refused (as for the signing secrets). */
const MIN_CRON_SECRET = 32;

/**
 * The daily jobs' gate (spec "Daily jobs": each job route requires a secret in the `Authorization` header and
 * refuses everything else). Vercel Cron sends `Authorization: Bearer <CRON_SECRET>` when the project has
 * CRON_SECRET set. Without a (long enough) CRON_SECRET on the server every request is refused. Returns the
 * refusal, or null when the request may run the job.
 */
export function refuseUnlessCron(request: Request, env: Record<string, string | undefined> = process.env): Response | null {
  if (appMode(env) !== "shop") return new Response(null, { status: 404, headers: { "Cache-Control": "no-store" } });
  const secret = env.CRON_SECRET?.trim() ?? "";
  const given = request.headers.get("authorization") ?? "";
  const expected = Buffer.from(`Bearer ${secret}`);
  const sent = Buffer.from(given);
  const ok = secret.length >= MIN_CRON_SECRET && sent.length === expected.length && timingSafeEqual(sent, expected);
  return ok ? null : new Response(null, { status: 401, headers: { "Cache-Control": "no-store" } });
}

export const jobAnswer = (body: object) => Response.json(body, { headers: { "Cache-Control": "no-store" } });
