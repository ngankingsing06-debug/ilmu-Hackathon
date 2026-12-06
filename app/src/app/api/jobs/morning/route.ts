import { shopMorning } from "../../../store";
import { jobAnswer, refuseUnlessCron } from "../cron";

/**
 * The morning push (vercel.json: 07:30 in Malaysia, 23:30 UTC; ticket real-shop/13): the morning line to the
 * Owner's phones, once a day. A push that does not arrive leaves the line first on the home page, which also
 * says why. The answer carries counts only (no line text, no endpoint).
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  const refused = refuseUnlessCron(request);
  if (refused) return refused;
  const result = await (await shopMorning())!.morningPush();
  const d = result.delivery;
  return jobAnswer({ ran: result.ran, counts: result.line.counts, devices: d?.devices ?? 0, delivered: d?.delivered ?? 0, failed: d?.failed ?? 0, gone: d?.gone ?? 0 });
}
