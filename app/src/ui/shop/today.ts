// Home's line under the shop's name (pic/v3-customer/01, screen 1): the opening hours of the day a pickup ordered
// now would be held for. The day itself is the database's (online_pickup_hold, the same as the checkout's), so the
// line never says "today" once today's pickups are over (review 2026-12-07 r1).
const WEEKDAY = new Intl.DateTimeFormat("en-US", { weekday: "short", timeZone: "Asia/Kuala_Lumpur" });
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

/** The opening hours of the day `holdUntil` falls on (Malaysia time; weekday 0 = Sunday), or null without a hold. */
export function pickupHours(hours: { weekday: number; opens: string; closes: string }[], holdUntil: string | null): { opens: string; closes: string } | null {
  if (!holdUntil) return null;
  const day = DAYS.indexOf(WEEKDAY.format(new Date(holdUntil)));
  const row = hours.find((h) => h.weekday === day);
  return row ? { opens: row.opens, closes: row.closes } : null;
}
