/**
 * Failed sign-in tries, counted in Postgres (spec "Security and privacy → Accounts"): every try is
 * recorded *before* its secret is checked and counted with itself, so tries made at the same moment
 * cannot all read a count below the limit (review round 5, I-4). A try refused by a lock is removed
 * again (it checked nothing); a wrong one stays; a right one removes the failures of its own key.
 *
 * - From a device the person has signed in on before: 5 tries in 15 minutes per person and device.
 *   Nothing from anywhere else can lock it.
 * - From anywhere else: 20 failures an hour per IP (all accounts and unknown numbers together), 5 in
 *   15 minutes per account and IP, and 30 a day per account; the 31st blocks new devices until the
 *   team resets the account.
 */
import { BAKERY_TIME_ZONE, type Session } from "../../db/index.js";

export const MAX_TRIES = 5;
export const LOCK_MINUTES = 15;
export const IP_TRIES_PER_HOUR = 20;
export const DAILY_FAILURES = 30;
/** Failures older than this are deleted: no lock looks further back. */
const KEEP_HOURS = 48;

export class SignInRefused extends Error {}

const clock = (at: Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: BAKERY_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);

/** Midnight in Malaysia (UTC+8 all year) on the day of `at`. */
const dayStart = (at: string) => {
  const local = new Date(Date.parse(at) + 8 * 3_600_000).toISOString().slice(0, 10);
  return `${local}T00:00:00+08:00`;
};

export interface Try {
  userId: number | null;
  ip: string;
  /** The device's row when this person has signed in on it before. */
  knownDevice: number | null;
  /** Set when the account reached its daily cap and waits for a team reset. */
  blocked: boolean;
  at: string;
}

/**
 * Record a try and apply the locks. Returns `wrong` (call when the secret was wrong: keeps the
 * failure) and `right` (call when it was right: clears this key's failures).
 */
export async function startTry(desk: Session, t: Try, messages: { blocked: string }) {
  await desk.query(`delete from sign_in_failures where at < $1::timestamptz - make_interval(hours => $2)`, [t.at, KEEP_HOURS]);
  const [mine] = await desk.query<{ id: number }>(
    `insert into sign_in_failures (user_id, ip, device_id, at) values ($1, $2, $3, $4::timestamptz) returning id`,
    [t.userId, t.ip, t.knownDevice, t.at],
  );
  const id = mine!.id;
  const refuse = async (message: string): Promise<never> => {
    await desk.query(`delete from sign_in_failures where id = $1`, [id]);
    throw new SignInRefused(message);
  };
  /** The other failures matching `where` in the last `minutes`, newest first. */
  const recent = (where: string, params: unknown[], minutes: number) =>
    desk.query<{ at: Date }>(
      `select at from sign_in_failures where id <> $1 and at > $2::timestamptz - make_interval(mins => $3) and ${where} order by at desc, id desc`,
      [id, t.at, minutes, ...params],
    );
  const locked = async (rows: { at: Date }[]) => {
    if (rows.length < MAX_TRIES) return;
    // Open again once the 5th newest failure is older than 15 minutes.
    await refuse(`Too many wrong tries: try again after ${clock(new Date(rows[MAX_TRIES - 1]!.at.getTime() + LOCK_MINUTES * 60_000))}`);
  };

  if (t.knownDevice !== null) {
    await locked(await recent(`user_id = $4 and device_id = $5`, [t.userId, t.knownDevice], LOCK_MINUTES));
  } else {
    if ((await recent(`ip = $4`, [t.ip], 60)).length >= IP_TRIES_PER_HOUR) await refuse("Too many tries from this network: try again in an hour");
    if (t.userId !== null) {
      if (t.blocked) await refuse(messages.blocked);
      await locked(await recent(`user_id = $4 and ip = $5 and device_id is null`, [t.userId, t.ip], LOCK_MINUTES));
      const [today] = await desk.query<{ n: number }>(
        `select count(*)::int as n from sign_in_failures where id <> $1 and user_id = $2 and at >= $3::timestamptz`,
        [id, t.userId, dayStart(t.at)],
      );
      if (today!.n >= DAILY_FAILURES) {
        await desk.query(`update users set new_devices_blocked_at = coalesce(new_devices_blocked_at, $2::timestamptz) where id = $1`, [t.userId, t.at]);
        await refuse(messages.blocked);
      }
    }
  }

  return {
    wrong: async () => {},
    right: async () => {
      if (t.knownDevice !== null) {
        await desk.query(`delete from sign_in_failures where id = $1 or (user_id = $2 and device_id = $3)`, [id, t.userId, t.knownDevice]);
      } else {
        await desk.query(`delete from sign_in_failures where id = $1 or (user_id = $2 and ip = $3 and device_id is null)`, [id, t.userId, t.ip]);
      }
    },
  };
}
