/**
 * Signing in (grilling-log Q18): the Owner with a phone number and a password, Staff by picking
 * their name and typing a 4-digit PIN. Secrets are stored as scrypt hashes; 5 wrong tries lock that
 * person for 15 minutes. A signed session token carries the Actor between requests, so a cookie
 * someone typed by hand is not a session (review round 4, I8). Nothing here sets cookies: the web
 * layer stores the token in an httpOnly cookie and calls `verifySession` on every request.
 */
import { createHmac, randomBytes, scrypt, timingSafeEqual } from "node:crypto";
import { BAKERY_TIME_ZONE, type Actor, type Db } from "../db/index.js";

/** Who signed in, with what a session token needs to be ended later (review round 6, N-11). */
export type SignedIn = Actor & { userId: number; sessionVersion: number };

export interface Auth {
  /** Owner only: the Owner's phone number and password (at least 8 characters). */
  setOwnerLogin(by: Actor, input: { userId: number; phone: string; password: string }): Promise<void>;
  /** Owner only: a Staff member's 4-digit PIN. */
  setStaffPin(by: Actor, input: { userId: number; pin: string }): Promise<void>;
  /** The Owner, or "Wrong phone number or password" (never which of the two). */
  signInOwner(input: { phone: string; password: string; at: string }): Promise<SignedIn>;
  /** That Staff member, or "Wrong PIN". */
  signInStaff(input: { userId: number; pin: string; at: string }): Promise<SignedIn>;
  /**
   * The Actor of a session token, or null. Besides the signature and the clock (`verifySession`),
   * the person must still exist with the same PIN or password: changing it ends their sessions.
   */
  currentActor(token: string, input: { secret: string; at: string }): Promise<Actor | null>;
  /** Staff who can sign in, for the name picker on the PIN pad. */
  staffToPick(): Promise<{ id: number; name: string }[]>;
}

const MAX_TRIES = 5;
const LOCK_MINUTES = 15;
const MIN_SECRET = 32;

// ---- hashing -------------------------------------------------------------------------------
const SCRYPT = { N: 16_384, r: 8, p: 1, keylen: 32 };
const derive = (secret: string, salt: Buffer) =>
  new Promise<Buffer>((resolve, reject) =>
    scrypt(secret, salt, SCRYPT.keylen, { N: SCRYPT.N, r: SCRYPT.r, p: SCRYPT.p }, (error, key) => (error ? reject(error) : resolve(key))),
  );

async function hashSecret(secret: string): Promise<string> {
  const salt = randomBytes(16);
  return `scrypt$${SCRYPT.N}$${salt.toString("base64url")}$${(await derive(secret, salt)).toString("base64url")}`;
}

async function checkSecret(secret: string, stored: string | null): Promise<boolean> {
  // Without a stored hash the work is done anyway, so a wrong phone number takes as long as a wrong password.
  const [, , salt, hash] = (stored ?? `scrypt$0$${randomBytes(16).toString("base64url")}$${randomBytes(32).toString("base64url")}`).split("$");
  const key = await derive(secret, Buffer.from(salt ?? "", "base64url"));
  const expected = Buffer.from(hash ?? "", "base64url");
  return stored !== null && expected.length === key.length && timingSafeEqual(expected, key);
}

// ---- session tokens ------------------------------------------------------------------------
const mac = (body: string, secret: string) => createHmac("sha256", secret).update(body).digest("base64url");

function checkSecretLength(secret: string) {
  if (secret.length < MIN_SECRET) throw new Error(`The session secret must be at least ${MIN_SECRET} characters (set SESSION_SECRET in .env)`);
}

/** A token for `actor`, valid for `hours` from `at`. */
export function signSession(actor: Actor & Partial<Pick<SignedIn, "userId" | "sessionVersion">>, { secret, at, hours }: { secret: string; at: string; hours: number }): string {
  checkSecretLength(secret);
  const claims = { role: actor.role, name: actor.name, exp: Date.parse(at) + hours * 3_600_000, uid: actor.userId, ver: actor.sessionVersion };
  const body = Buffer.from(JSON.stringify(claims)).toString("base64url");
  return `${body}.${mac(body, secret)}`;
}

/** The Actor a token was made for, or null when it is changed, made by hand, or expired at `at`. */
export function verifySession(token: string, { secret, at }: { secret: string; at: string }): Actor | null {
  const claims = readClaims(token, { secret, at });
  return claims ? { role: claims.role, name: claims.name } : null;
}

function readClaims(token: string, { secret, at }: { secret: string; at: string }) {
  checkSecretLength(secret);
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined) return null;
  const expected = Buffer.from(mac(body, secret));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  try {
    const claims = JSON.parse(Buffer.from(body, "base64url").toString()) as { role?: unknown; name?: unknown; exp?: unknown; uid?: unknown; ver?: unknown };
    if ((claims.role !== "owner" && claims.role !== "staff") || typeof claims.name !== "string" || typeof claims.exp !== "number") return null;
    if (Date.parse(at) >= claims.exp) return null;
    return {
      role: claims.role as Actor["role"],
      name: claims.name,
      userId: typeof claims.uid === "number" ? claims.uid : null,
      version: typeof claims.ver === "number" ? claims.ver : null,
    };
  } catch {
    return null;
  }
}

// ---- signing in ----------------------------------------------------------------------------
const clock = (at: Date) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: BAKERY_TIME_ZONE, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(at);

/** "+60 12-345 6789" or "012-345 6789" → "60123456789": the number however the Owner types it (a leading 0 is Malaysia, 60). */
export const normalizeOwnerPhone = (phone: string) => phone.replace(/[\s+()-]/g, "").replace(/^0/, "60");
export const isOwnerPhone = (phone: string) => /^[0-9]{8,15}$/.test(normalizeOwnerPhone(phone));
export const isStaffPin = (pin: string) => /^[0-9]{4}$/.test(pin);

interface UserRow {
  version: number;
  id: number;
  name: string;
  role: "owner" | "staff";
  secret: string | null;
  failed: number;
  lockedUntil: Date | null;
}

/** `db` is read as a sign-in desk with the Owner's rights: whoever signs in has no Actor yet. */
export function authFor(db: Db): Auth {
  const desk = db.as({ role: "owner", name: "sign-in" });
  const ownerOnly = (by: Actor) => {
    if (by.role !== "owner") throw new Error("Only the Owner can set sign-ins");
  };
  const user = async (where: string, param: unknown) =>
    (
      await desk.query<UserRow>(
        `select id, name, role, secret_hash as secret, failed_attempts as failed, locked_until as "lockedUntil", session_version as version
         from users where ${where}`,
        [param],
      )
    )[0];

  async function attempt(row: UserRow | undefined, secret: string, at: string, wrong: string): Promise<SignedIn> {
    const now = new Date(at);
    if (!row) {
      await checkSecret(secret, null); // as slow as a real check
      throw new Error(wrong);
    }
    // Count this try before checking it, in one statement: tries made at the same moment cannot
    // all read the same count (review round 5, I-4). The 5th try sets the lock.
    const [counted] = await desk.query<{ id: number }>(
      `update users
       set failed_attempts = case when failed_attempts + 1 >= $3 then 0 else failed_attempts + 1 end,
           locked_until = case when failed_attempts + 1 >= $3 then $2::timestamptz + make_interval(mins => $4) else null end
       where id = $1 and (locked_until is null or locked_until <= $2::timestamptz)
       returning id`,
      [row.id, now.toISOString(), MAX_TRIES, LOCK_MINUTES],
    );
    if (!counted) {
      const [locked] = await desk.query<{ until: Date }>(`select locked_until as until from users where id = $1`, [row.id]);
      throw new Error(`Too many wrong tries: try again after ${clock(locked!.until)}`);
    }
    if (!(await checkSecret(secret, row.secret))) throw new Error(wrong);
    await desk.query(`update users set failed_attempts = 0, locked_until = null where id = $1`, [row.id]);
    return { role: row.role, name: row.name, userId: row.id, sessionVersion: row.version };
  }

  return {
    async setOwnerLogin(by, { userId, phone, password }) {
      ownerOnly(by);
      if (password.length < 8) throw new Error("The password must be at least 8 characters");
      if (!isOwnerPhone(phone)) throw new Error("The phone number is 8 to 15 digits, like 60123456789");
      const updated = await desk.query(
        `update users set phone = $2, secret_hash = $3, session_version = session_version + 1 where id = $1 and role = 'owner' returning id`,
        [
        userId,
          normalizeOwnerPhone(phone),
        await hashSecret(password),
      ]);
      if (!updated.length) throw new Error(`User ${userId} is not an Owner`);
    },

    async setStaffPin(by, { userId, pin }) {
      ownerOnly(by);
      if (!isStaffPin(pin)) throw new Error("A PIN is 4 digits");
      const updated = await desk.query(
        `update users set secret_hash = $2, failed_attempts = 0, locked_until = null, session_version = session_version + 1
         where id = $1 and role = 'staff' returning id`,
        [userId, await hashSecret(pin)],
      );
      if (!updated.length) throw new Error(`User ${userId} is not Staff`);
    },

    async signInOwner({ phone, password, at }) {
      return attempt(await user(`phone = $1 and role = 'owner'`, normalizeOwnerPhone(phone)), password, at, "Wrong phone number or password");
    },

    async currentActor(token, { secret, at }) {
      const claims = readClaims(token, { secret, at });
      if (!claims || claims.userId === null || claims.version === null) return null;
      const row = await user(`id = $1`, claims.userId);
      if (!row || row.version !== claims.version || row.role !== claims.role || row.name !== claims.name) return null;
      return { role: row.role, name: row.name };
    },

    async signInStaff({ userId, pin, at }) {
      return attempt(await user(`id = $1 and role = 'staff'`, userId), pin, at, "Wrong PIN");
    },

    staffToPick: () => desk.query<{ id: number; name: string }>(`select id, name from users where role = 'staff' and secret_hash is not null order by name`),
  };
}
