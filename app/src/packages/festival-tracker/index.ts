/**
 * Festivals tracked from the public-holiday list by ILMU (user 2026-12-07: "这些都不要 hard code ... 要用 ilmu 的
 * ai 去追踪日期然后去生成"; research result/research/2026-12-07-festival-date-sources.md). The list gives every
 * date, ILMU picks the festivals and writes the words, code checks and saves (tracked_festivals, migration 0051).
 */
export { CALENDAR_NAME, parseCalendarApi, parseIcs, type EventKind, type HolidayEvent } from "./lib/events.js";
export { ICONS, checkPicks, computedEvents, festivalSlug, windowOf, type Blurb, type FestivalIcon, type Refusal, type TrackedFestival } from "./lib/check.js";
export { holidayFeed, type HolidayFeed } from "./lib/feed.js";
export { DEFAULT_FESTIVAL_MODEL, ilmuFestivalPicker, type FestivalPicker } from "./lib/ilmu.js";
export { confirmTrackedFestival, lastFestivalRun, trackFestivals, trackedFestivals, trackingDue, type FestivalRun, type StoredFestival, type TrackResult } from "./lib/track.js";
