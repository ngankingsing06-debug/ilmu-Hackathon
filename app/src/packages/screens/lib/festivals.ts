/**
 * The festivals ILMU tracks from the holiday list (festival-tracker; user 2026-12-07): the weekly run the night
 * job calls, and the Owner's tick on a new or moved date. Owner only. Without ILMU_API_KEY the run is skipped and
 * says why: the built-in calendar keeps the Buy page's festivals until then.
 */
import { OWNER, type Db } from "../../db/index.js";
import {
  DEFAULT_FESTIVAL_MODEL, confirmTrackedFestival, holidayFeed, ilmuFestivalPicker, lastFestivalRun, trackFestivals, trackingDue,
  type FestivalPicker, type FestivalRun, type HolidayFeed, type TrackResult,
} from "../../festival-tracker/index.js";

type Env = Record<string, string | undefined>;

export interface ShopFestivals {
  /** The weekly run when it is due (or always, with `force`). */
  track(options?: { force?: boolean }): Promise<{ ran: false; reason: string } | { ran: true; result: TrackResult }>;
  /** The Owner's tick that a new or moved date is right. */
  confirm(key: string, year: number): Promise<void>;
  lastRun(): Promise<FestivalRun | null>;
}

export function festivalScreens(db: Db, { env, now, feed, picker }: { env: Env; now: () => string; feed?: HolidayFeed; picker?: FestivalPicker }): ShopFestivals {
  const owner = db.as(OWNER);
  const apiKey = env.ILMU_API_KEY?.trim();
  return {
    async track({ force = false } = {}) {
      const usePicker = picker ?? (apiKey ? ilmuFestivalPicker({ apiKey, model: env.ILMU_TEXT_MODEL?.trim() || DEFAULT_FESTIVAL_MODEL }) : null);
      if (!usePicker) return { ran: false, reason: "ILMU_API_KEY is not set" };
      if (!force && !(await trackingDue(owner, now()))) return { ran: false, reason: "checked in the last week" };
      return { ran: true, result: await trackFestivals(owner, { feed: feed ?? holidayFeed(env), picker: usePicker, now: now() }) };
    },
    async confirm(key, year) {
      if (!/^[a-z][a-z0-9-]{1,39}$/.test(key) || !Number.isInteger(year)) throw new Error("Pick a festival");
      await confirmTrackedFestival(owner, { key, year, at: now() });
    },
    lastRun: () => lastFestivalRun(owner),
  };
}
