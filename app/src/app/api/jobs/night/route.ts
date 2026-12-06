import { shopMorning, shopOnline } from "../../../store";
import { jobAnswer, refuseUnlessCron } from "../cron";

/**
 * The night run (vercel.json: 02:00 in Malaysia, 18:00 UTC; ticket real-shop/13): the Buy list made again on
 * the projected stock, the quote requests one tap would send counted, all logged. It decides and sends
 * nothing. Once a night; the answer carries counts only. It also runs the customer shop's clean-up.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  const refused = refuseUnlessCron(request);
  if (refused) return refused;
  const result = await (await shopMorning())!.night();
  // The customer shop's part (ticket real-shop/11), every night whether or not the Buy list ran again: holds
  // that ended are closed as no-shows, and customer data is deleted 30 days after its order closed.
  const online = await (await shopOnline())!.night();
  return jobAnswer({ ran: result.ran, counts: result.counts, online });
}
