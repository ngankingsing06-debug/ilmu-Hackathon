import { shopFestivals } from "../../../store";
import { jobAnswer, refuseUnlessCron } from "../cron";

/**
 * Festivals from the holiday list (festival-tracker, user 2026-12-07: "要用 ilmu 的 ai 去追踪日期然后去生成"):
 * called every night (vercel.json, 03:00 in Malaysia), it runs once a week. Google's "Holidays in Malaysia" list
 * gives the dates, ILMU picks the festivals and writes the card lines, code checks every date before it is saved.
 * The answer carries counts and reasons only, never a key.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

export async function GET(request: Request): Promise<Response> {
  const refused = refuseUnlessCron(request);
  if (refused) return refused;
  const force = new URL(request.url).searchParams.get("force") === "1";
  const run = await (await shopFestivals()).track({ force });
  if (!run.ran) return jobAnswer({ ran: false, reason: run.reason });
  const { outcome, reason, saved, refused: notSaved, moved } = run.result;
  return jobAnswer({ ran: true, outcome, reason, saved, refused: notSaved, moved });
}
