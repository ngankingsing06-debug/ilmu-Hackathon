import type { AgentEvent, ShiftReport } from "./types.js";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
/** Malaysia is UTC+8 all year (no daylight saving). */
const MYT = 8 * 60 * MINUTE;
/** Two looks less than this apart are one visit: refreshing the page never empties the report. */
export const VISIT_GAP = 30 * MINUTE;
/** The first look (or one after a long time away) shows at most this much. */
export const LONGEST_WINDOW = 7 * DAY;
/** The hard cap (spec "Burden account"): under 15 minutes a week and under half the stated baseline. */
const CAP_MINUTES = 15;

/** What the Owner does in Stockvia, not what Stockvia does: never counted as the clerk's work or a tap. */
const ACTIVITY = new Set(["seen", "foreground"]);
const NOT_TAPS = new Set(["seen", "foreground", "baseline"]);

/** Monday 00:00 in Malaysia of the week `at` is in, as a time and as "2026-11-30". */
export function weekStart(at: number): { at: number; date: string } {
  const local = new Date(at + MYT);
  const sinceMonday = (local.getUTCDay() + 6) % 7;
  const monday = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - sinceMonday);
  return { at: monday - MYT, date: new Date(monday).toISOString().slice(0, 10) };
}

/** How many things one event stands for: its count of `key`, else 1. */
const howMany = (e: AgentEvent, key: string) => e.counts[key] ?? 1;
const sum = (events: AgentEvent[], kind: string, key: string) => events.filter((e) => e.kind === kind).reduce((n, e) => n + howMany(e, key), 0);
const byOwner = (e: AgentEvent) => e.actor === "owner";

/**
 * The end of the Owner's previous visit: walk back from now through the Owner's looks and foreground
 * time while they are less than VISIT_GAP apart (this visit); the next one back ended the last visit.
 */
function lastVisitEnd(events: AgentEvent[], now: number): number | null {
  const looks = events.filter((e) => ACTIVITY.has(e.kind) && byOwner(e)).map((e) => Date.parse(e.at)).filter((t) => t <= now).sort((a, b) => b - a);
  let cursor = now;
  for (const t of looks) {
    if (cursor - t >= VISIT_GAP) return t;
    cursor = t;
  }
  return null;
}

/**
 * `events`: everything from the start of the window (or of the week, if earlier) to now; `baseline`:
 * the Owner's latest stated baseline, whenever it was stated.
 */
export function shiftReport(events: AgentEvent[], now: number, baseline: AgentEvent | null): ShiftReport {
  const end = lastVisitEnd(events, now);
  const since = end !== null && now - end <= LONGEST_WINDOW ? end : null;
  const from = since ?? now - LONGEST_WINDOW;
  const window = events.filter((e) => {
    const t = Date.parse(e.at);
    return t > from && t <= now && !ACTIVITY.has(e.kind);
  });
  const held = window.filter((e) => e.kind === "held");
  const imports = window.filter((e) => e.kind === "imported");
  const alone = window.filter((e) => e.kind === "auto_ordered");

  const week = weekStart(now);
  const thisWeek = events.filter((e) => {
    const t = Date.parse(e.at);
    return t >= week.at && t <= now;
  });
  const seconds = thisWeek.filter((e) => e.kind === "foreground" && byOwner(e)).reduce((n, e) => n + (e.counts.seconds ?? 0), 0);
  const stated = baseline?.counts.minutesPerWeek ?? null;
  // Steps outside Stockvia (exporting from the POS, copying a reply) at the allowance timed with the Owner.
  const perImport = baseline?.counts.outsideImport;
  const perPaste = baseline?.counts.outsidePaste;
  const estimated = perImport === undefined && perPaste === undefined
    ? null
    : (perImport ?? 0) * thisWeek.filter((e) => e.kind === "imported").length + (perPaste ?? 0) * sum(thisWeek, "read", "replies");
  const measured = seconds / 60;
  // Rounded up: the burden account never shows less time than was spent.
  const minutes = Math.ceil(measured + (estimated ?? 0));
  const cap = stated === null ? CAP_MINUTES : Math.min(CAP_MINUTES, stated / 2);

  return {
    since: since === null ? null : new Date(since).toISOString(),
    read: sum(window, "read", "replies"),
    drafted: sum(window, "drafted", "requests"),
    countered: window.filter((e) => e.kind === "countered").length,
    chased: window.filter((e) => e.kind === "chased").length,
    sent: window.filter((e) => e.kind === "sent").length,
    imported: { files: imports.length, lines: imports.reduce((n, e) => n + (e.counts.lines ?? 0), 0) },
    orderedAlone: {
      count: alone.length,
      total: Math.round(alone.reduce((n, e) => n + (e.counts.amount ?? 0), 0) * 100) / 100,
      items: alone.slice().reverse().slice(0, 3).map((e) => ({ supplier: e.supplier, amount: e.counts.amount ?? 0, reason: e.reason, at: e.at })),
    },
    held: {
      count: held.length,
      items: held.slice().reverse().slice(0, 3).map((e) => ({ supplier: e.supplier, item: e.item, reason: e.reason, at: e.at })),
    },
    week: {
      from: week.date,
      measuredMinutes: Math.ceil(measured),
      estimatedMinutes: estimated === null ? null : Math.round(estimated * 10) / 10,
      minutes,
      taps: thisWeek.filter((e) => byOwner(e) && !NOT_TAPS.has(e.kind)).length,
      yesTapsSaved: thisWeek.filter((e) => e.kind === "auto_ordered").length,
      baseline: stated,
      cap,
      saved: stated === null ? null : stated - minutes,
      over: minutes > cap,
    },
  };
}
