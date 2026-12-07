import { shopNegotiation } from "../../../store";
import { jobAnswer, refuseUnlessCron } from "../cron";

/**
 * The 12-hour reminder (vercel.json: hourly from 9:00 to 18:00 in Malaysia, 01:00–10:00 UTC; spec holds "no reply
 * after 12 hours"): each Supplier who has not answered our last message for 12 hours gets one polite reminder from
 * the agent, only while automatic sending is on. Safe to call again. The answer carries the count only.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  const refused = refuseUnlessCron(request);
  if (refused) return refused;
  const { chased } = await (await shopNegotiation())!.chase();
  return jobAnswer({ chased });
}
