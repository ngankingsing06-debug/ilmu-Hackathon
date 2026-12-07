/**
 * The public-holiday list as events: Google's "Holidays in Malaysia" calendar, read from its Calendar API (with a
 * key) or its ICS file (research result/research/2026-12-07-festival-date-sources.md). Pure parsing: no fetch.
 */

export type EventKind = "public" | "regional" | "observance" | "computed";

export interface HolidayEvent {
  /** The list's own id for the event; "computed:<key>:<year>" for a date the code works out. */
  uid: string;
  /** Its name, without the list's " (tentative)" mark. */
  name: string;
  day: string;
  tentative: boolean;
  kind: EventKind;
}

export const CALENDAR_NAME = "Holidays in Malaysia";

const TENTATIVE = /\s*\(tentative\)\s*/i;

function kindOf(description: string, summary: string): EventKind {
  if (/^observance/i.test(description.trim())) return "observance";
  if (/regional holiday/i.test(summary) || /public holiday in /i.test(description)) return "regional";
  return "public";
}

function event(uid: string, summary: string, description: string, day: string): HolidayEvent {
  const tentative = TENTATIVE.test(summary) || /tentative/i.test(description);
  const name = summary.replace(TENTATIVE, " ").replace(/\s*\(regional holiday\)\s*/i, " ").replace(/\s+/g, " ").trim();
  return { uid, name, day, tentative, kind: kindOf(description, summary) };
}

const unescape = (text: string) => text.replace(/\\n/gi, " ").replace(/\\([,;\\])/g, "$1");

/** An ICS file's name and events (folded lines joined, text unescaped); throws when it is not a calendar. */
export function parseIcs(text: string): { calendar: string | null; events: HolidayEvent[] } {
  if (!/^BEGIN:VCALENDAR/m.test(text)) throw new Error("The holiday list is not an ICS calendar");
  const lines = text.replace(/\r\n/g, "\n").replace(/\n[ \t]/g, "").split("\n");
  const calendar = lines.find((l) => l.startsWith("X-WR-CALNAME:"))?.slice("X-WR-CALNAME:".length).trim() ?? null;
  const events: HolidayEvent[] = [];
  let current: Record<string, string> | null = null;
  for (const line of lines) {
    if (line === "BEGIN:VEVENT") current = {};
    else if (line === "END:VEVENT" && current) {
      const day = /^(\d{4})(\d{2})(\d{2})$/.exec(current.DTSTART ?? "");
      if (day && current.SUMMARY) events.push(event(current.UID ?? `${day[0]}:${current.SUMMARY}`, unescape(current.SUMMARY), unescape(current.DESCRIPTION ?? ""), `${day[1]}-${day[2]}-${day[3]}`));
      current = null;
    } else if (current) {
      const colon = line.indexOf(":");
      if (colon > 0) current[line.slice(0, colon).split(";")[0]!] = line.slice(colon + 1);
    }
  }
  return { calendar, events };
}

interface ApiEvent { id?: string; summary?: string; description?: string; start?: { date?: string } }

/** The Calendar API's events list (`calendars/{id}/events`) as events; throws when it is not one. */
export function parseCalendarApi(body: unknown): { calendar: string | null; events: HolidayEvent[] } {
  const b = body as { summary?: unknown; items?: unknown };
  if (!b || typeof b !== "object" || !Array.isArray(b.items)) throw new Error("The holiday list is not a Calendar API events list");
  const events = (b.items as ApiEvent[])
    .filter((i) => typeof i.summary === "string" && /^\d{4}-\d{2}-\d{2}$/.test(i.start?.date ?? ""))
    .map((i) => event(i.id ?? `${i.start!.date}:${i.summary}`, i.summary!, i.description ?? "", i.start!.date!));
  return { calendar: typeof b.summary === "string" ? b.summary : null, events };
}
