/**
 * Where the holiday list comes from (user 2026-12-07: "走 API，没 key 时先用 ICS"): Google's Calendar API when
 * GOOGLE_CALENDAR_API_KEY is set, else the same calendar's public ICS file. Either way the calendar must say it is
 * "Holidays in Malaysia"; anything else is refused, never half-read.
 */
import { CALENDAR_NAME, parseCalendarApi, parseIcs, type HolidayEvent } from "./events.js";

export interface HolidayFeed {
  source: "google-api" | "google-ics";
  /** Events from `from` to `to` (inclusive); throws with a plain reason when the list cannot be read. */
  events(from: string, to: string): Promise<HolidayEvent[]>;
}

type Env = Record<string, string | undefined>;

const CALENDAR_ID = "en.malaysia#holiday@group.v.calendar.google.com";

function checked(parsed: { calendar: string | null; events: HolidayEvent[] }, from: string, to: string): HolidayEvent[] {
  if (parsed.calendar !== CALENDAR_NAME) throw new Error(`The list is "${parsed.calendar ?? "unnamed"}", not "${CALENDAR_NAME}"`);
  return parsed.events.filter((e) => e.day >= from && e.day <= to).sort((a, b) => a.day.localeCompare(b.day) || a.name.localeCompare(b.name));
}

export function holidayFeed(env: Env, send: typeof fetch = fetch): HolidayFeed {
  const key = env.GOOGLE_CALENDAR_API_KEY?.trim();
  const get = async (url: string) => {
    try {
      const response = await send(url, { signal: AbortSignal.timeout(20_000) });
      if (!response.ok) throw new Error(`the holiday list answered ${response.status}`);
      return response;
    } catch (error) {
      throw new Error((error as Error).message.startsWith("the holiday list") ? (error as Error).message : "the holiday list could not be reached");
    }
  };
  if (key) {
    return {
      source: "google-api",
      async events(from, to) {
        const query = new URLSearchParams({ key, timeMin: `${from}T00:00:00Z`, timeMax: `${to}T23:59:59Z`, singleEvents: "true", orderBy: "startTime", maxResults: "250" });
        const response = await get(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(CALENDAR_ID)}/events?${query}`);
        return checked(parseCalendarApi(await response.json()), from, to);
      },
    };
  }
  return {
    source: "google-ics",
    async events(from, to) {
      const response = await get(`https://calendar.google.com/calendar/ical/${encodeURIComponent(CALENDAR_ID)}/public/basic.ics`);
      return checked(parseIcs(await response.text()), from, to);
    },
  };
}
