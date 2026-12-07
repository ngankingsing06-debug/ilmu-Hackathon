import { shopPos } from "../../../store";
import { jobAnswer, refuseUnlessCron } from "../cron";

/**
 * The regular POS check (design 40: "Every hour Stockvia also checks Loyverse for anything missed"; vercel.json).
 * Asks the connected POS what changed since the last check and brings it in; trouble is recorded on the
 * connection (Trying again, Access removed) and reaches the Owner's bell (design 43). Counts only in the answer.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  const refused = refuseUnlessCron(request);
  if (refused) return refused;
  const pos = await shopPos();
  if (!pos) return new Response(null, { status: 204, headers: { "Cache-Control": "no-store" } });
  const result = await pos.sync();
  return jobAnswer(result);
}
