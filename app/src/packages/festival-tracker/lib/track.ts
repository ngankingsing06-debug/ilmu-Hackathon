/**
 * The weekly run and what the screens read (Owner only, ADR-0006). A run reads the holiday list for the next 18
 * months, asks ILMU to pick the festivals, checks every pick and saves the good ones. Nothing is deleted: a festival
 * missing from a later list keeps its saved date, and a run that fails keeps everything as it was. A date that moves
 * is saved with the date it moved from and waits for the Owner's tick again.
 */
import type { Session } from "../../db/index.js";
import { checkPicks, computedEvents, windowOf, type Blurb, type FestivalIcon, type Refusal } from "./check.js";
import type { HolidayFeed } from "./feed.js";
import type { FestivalPicker } from "./ilmu.js";

export interface StoredFestival {
  key: string;
  year: number;
  name: string;
  names: Blurb;
  day1: string;
  sellingWeeks: number;
  from: string;
  to: string;
  icon: FestivalIcon;
  blurb: Blurb;
  tentative: boolean;
  sourceEvent: string;
  movedFrom: string | null;
  confirmed: boolean;
}

export interface TrackResult {
  outcome: "saved" | "refused";
  reason: string | null;
  saved: number;
  refused: Refusal[];
  moved: { key: string; year: number; from: string; to: string }[];
}

export interface FestivalRun { ranAt: string; source: string; outcome: "saved" | "refused"; reason: string | null; saved: number }

const LOOK_AHEAD_MONTHS = 18;
/** Years back read from the list: festival stock compares with last year's selling weeks (and the years before). */
const PAST_YEARS = 3;
const WEEK_MS = 7 * 86_400_000;
/** Fewer events than this in the next 18 months means the list was cut short: nothing is saved. */
const MIN_EVENTS = 10;

const day = (value: unknown) => (value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10));
const iso = (value: unknown) => (value instanceof Date ? value.toISOString() : String(value));
const malaysiaDay = (at: string) => new Date(Date.parse(at) + 8 * 3_600_000).toISOString().slice(0, 10);
const plusMonths = (date: string, months: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
};

function ownerOnly(session: Session) {
  if (session.actor.role !== "owner") throw new Error("Only the Owner's jobs track festivals");
}

async function saveRun(session: Session, run: { at: string; source: string; model: string | null; outcome: "saved" | "refused"; reason: string | null; saved: number }) {
  const [row] = await session.query<{ id: number }>(
    `insert into festival_runs (ran_at, source, model, outcome, reason, saved) values ($1, $2, $3, $4, $5, $6) returning id::int as id`,
    [run.at, run.source, run.model, run.outcome, run.reason?.slice(0, 500) ?? null, run.saved],
  );
  return row!.id;
}

/** One run: read the list, let ILMU pick, check, save. `now` is an ISO time; the shop's day is Malaysia's. */
export async function trackFestivals(session: Session, { feed, picker, now }: { feed: HolidayFeed; picker: FestivalPicker; now: string }): Promise<TrackResult> {
  ownerOnly(session);
  const today = malaysiaDay(now);
  const to = plusMonths(today, LOOK_AHEAD_MONTHS);
  const refuse = async (reason: string, refused: Refusal[] = []): Promise<TrackResult> => {
    await saveRun(session, { at: now, source: feed.source, model: picker.model, outcome: "refused", reason, saved: 0 });
    return { outcome: "refused", reason, saved: 0, refused, moved: [] };
  };
  // The past years too, so a festival tracked for the first time has last year's dates to compare sales with.
  const pastFrom = `${Number(today.slice(0, 4)) - PAST_YEARS}-01-01`;
  let events;
  try {
    events = await feed.events(pastFrom, to);
  } catch (error) {
    return refuse((error as Error).message);
  }
  const all = [...events, ...computedEvents(Number(pastFrom.slice(0, 4)), Number(to.slice(0, 4))).filter((e) => e.day <= to)];
  const coming = all.filter((e) => e.day >= today);
  const listed = coming.filter((e) => e.kind !== "computed").length;
  if (listed < MIN_EVENTS) return refuse(`the list has only ${listed} events in the next ${LOOK_AHEAD_MONTHS} months`);
  const picked = await picker.pick(coming, today);
  if ("failure" in picked) return refuse(picked.failure);
  let checked;
  try {
    checked = checkPicks(picked.answer, coming);
  } catch (error) {
    return refuse((error as Error).message);
  }
  if (!checked.festivals.length) return refuse("ILMU picked no festival that passed the checks", checked.refused);
  // Its other years (the past ones too, never shown to ILMU): the same event name in the list, or the lunar
  // calendar's Mid-Autumn, through the same checks.
  const back = checked.festivals.flatMap((f) => all
    .filter((e) => (f.sourceEvent === "computed" ? e.uid.startsWith(`computed:${f.key}:`) : e.name === f.sourceEvent))
    .map((e) => ({ event_uid: e.uid, name: f.name, name_zh: f.names.zh, name_ms: f.names.ms, selling_weeks: f.sellingWeeks, icon: f.icon, blurb_en: f.blurb.en, blurb_zh: f.blurb.zh, blurb_ms: f.blurb.ms })));
  const others = checkPicks({ festivals: back }, all).festivals;
  const past = others.filter((p, i) => !checked.festivals.some((f) => f.key === p.key && f.year === p.year) && others.findIndex((o) => o.key === p.key && o.year === p.year) === i);

  return session.transaction(async (tx) => {
    const runId = await saveRun(tx, { at: now, source: feed.source, model: picker.model, outcome: "saved", reason: null, saved: checked.festivals.length });
    const moved: TrackResult["moved"] = [];
    for (const f of [...past, ...checked.festivals]) {
      const [old] = await tx.query<{ day1: unknown; moved_from: unknown; confirmed_at: unknown }>(`select day1, moved_from, confirmed_at from tracked_festivals where key = $1 and year = $2`, [f.key, f.year]);
      const oldDay = old ? day(old.day1) : null;
      const movedNow = oldDay !== null && oldDay !== f.day1;
      if (movedNow && f.day1 >= today) moved.push({ key: f.key, year: f.year, from: oldDay, to: f.day1 });
      await tx.query(
        `insert into tracked_festivals (key, year, name, name_zh, name_ms, day1, selling_weeks, icon, blurb_en, blurb_zh, blurb_ms, tentative, source_event, moved_from, confirmed_at, run_id, updated_at)
         values ($1, $2, $3, $4, $5, $6::date, $7, $8, $9, $10, $11, $12, $13, $14::date, $15, $16, $17)
         on conflict (key, year) do update set name = excluded.name, name_zh = excluded.name_zh, name_ms = excluded.name_ms, day1 = excluded.day1, selling_weeks = excluded.selling_weeks, icon = excluded.icon,
           blurb_en = excluded.blurb_en, blurb_zh = excluded.blurb_zh, blurb_ms = excluded.blurb_ms, tentative = excluded.tentative,
           source_event = excluded.source_event, moved_from = excluded.moved_from, confirmed_at = excluded.confirmed_at, run_id = excluded.run_id, updated_at = excluded.updated_at`,
        [f.key, f.year, f.name, f.names.zh, f.names.ms, f.day1, f.sellingWeeks, f.icon, f.blurb.en, f.blurb.zh, f.blurb.ms, f.tentative, f.sourceEvent,
          movedNow ? oldDay : old ? (old.moved_from === null ? null : day(old.moved_from)) : null,
          movedNow || !old || old.confirmed_at === null ? null : iso(old.confirmed_at), runId, now],
      );
    }
    return { outcome: "saved" as const, reason: null, saved: checked.festivals.length, refused: checked.refused, moved };
  });
}

/** Due once a week: no saved run in the last 7 days, and no run at all (a refused one either) in the last 20 hours. */
export async function trackingDue(session: Session, now: string): Promise<boolean> {
  ownerOnly(session);
  const [row] = await session.query<{ saved: unknown; any: unknown }>(
    `select max(ran_at) filter (where outcome = 'saved') as saved, max(ran_at) as any from festival_runs`,
  );
  const t = Date.parse(now);
  const saved = row?.saved ? Date.parse(iso(row.saved)) : null;
  const any = row?.any ? Date.parse(iso(row.any)) : null;
  return (saved === null || t - saved >= WEEK_MS) && (any === null || t - any >= 20 * 3_600_000);
}

/** Festivals whose selling window or day 1 touches [from, to], by day 1. */
export async function trackedFestivals(session: Session, { from, to }: { from: string; to: string }): Promise<StoredFestival[]> {
  ownerOnly(session);
  const rows = await session.query<Record<string, unknown>>(
    `select * from tracked_festivals where day1 >= $1::date and day1 - 7 * selling_weeks <= $2::date order by day1, key`,
    [from, to],
  );
  return rows.map((r) => {
    const f = { day1: day(r.day1), sellingWeeks: Number(r.selling_weeks) };
    return {
      key: String(r.key), year: Number(r.year), name: String(r.name), names: { en: String(r.name), zh: String(r.name_zh), ms: String(r.name_ms) }, ...f, ...windowOf(f), icon: r.icon as FestivalIcon,
      blurb: { en: String(r.blurb_en), zh: String(r.blurb_zh), ms: String(r.blurb_ms) },
      tentative: Boolean(r.tentative), sourceEvent: String(r.source_event),
      movedFrom: r.moved_from === null ? null : day(r.moved_from), confirmed: r.confirmed_at !== null,
    };
  });
}

/** The Owner's tick that a new or moved date is right. */
export async function confirmTrackedFestival(session: Session, { key, year, at }: { key: string; year: number; at: string }): Promise<void> {
  ownerOnly(session);
  await session.query(`update tracked_festivals set confirmed_at = $3, moved_from = null where key = $1 and year = $2`, [key, year, at]);
}

/** The newest run, for "last checked" on the screens. */
export async function lastFestivalRun(session: Session): Promise<FestivalRun | null> {
  ownerOnly(session);
  const [r] = await session.query<Record<string, unknown>>(`select * from festival_runs order by ran_at desc, id desc limit 1`);
  return r ? { ranAt: iso(r.ran_at), source: String(r.source), outcome: r.outcome as FestivalRun["outcome"], reason: r.reason === null ? null : String(r.reason), saved: Number(r.saved) } : null;
}
