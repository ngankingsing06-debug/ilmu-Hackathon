/**
 * Signing in (grilling-log Q18; spec "Security and privacy → Accounts", ticket real-shop/02): the Owner
 * with a phone number and a password, Staff by picking their name and typing a 4-digit PIN on a device
 * the Owner enrolled. Secrets are stored as scrypt hashes. Failed tries are counted in Postgres
 * (lib/locks.ts): per account and IP, per IP, and 30 a day per account; a device someone has signed in
 * on before is never locked out by failures from elsewhere.
 *
 * A signed session token carries the Actor between requests and names the device it was made on, so a
 * cookie someone typed by hand, or copied to another browser, is not a session. Nothing here sets
 * cookies: the web layer keeps the token and the device secret in httpOnly cookies and calls
 * `currentActor` on every request.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Actor, Db, Session } from "../db/index.js";
import { checkSecret, hashSecret, randomCode, randomToken, sha256 } from "./lib/secrets.js";
import { startTry } from "./lib/locks.js";

export { SignInRefused } from "./lib/locks.js";

/** The Owner stays signed in on their phone for 30 days. */
export const OWNER_SESSION_HOURS = 30 * 24;
/** A Staff session lasts a working day. */
export const STAFF_SESSION_HOURS = 12;
/** The Owner's own password, chosen at the first sign-in. */
export const MIN_OWNER_PASSWORD = 10;

/** Who signed in, with what a session token needs, and the device secret the browser keeps. */
export type SignedIn = Actor & {
  userId: number;
  sessionVersion: number;
  deviceId: number;
  /** The device secret for the device cookie: the one sent in, or a new one when there was none. */
  device: string;
  /** The team set this password: the Owner must choose their own before anything else. */
  mustChangePassword: boolean;
};

/** The person behind a valid session. */
export type SessionActor = Actor & { role: "owner" | "staff"; userId: number; deviceId: number; mustChangePassword: boolean };

/** Where a try comes from: the IP address and the device cookie (null when the browser has none). */
export interface From {
  ip: string;
  device: string | null;
}

export interface Auth {
  /** Owner only: the Owner's phone number and password (at least 8 characters). */
  setOwnerLogin(by: Actor, input: { userId: number; phone: string; password: string }): Promise<void>;
  /** Owner only: a Staff member's 4-digit PIN. Also lifts that person's daily block. */
  setStaffPin(by: Actor, input: { userId: number; pin: string }): Promise<void>;
  /** The Owner, or "Wrong phone number or password" (never which of the two). */
  signInOwner(input: { phone: string; password: string; at: string } & From): Promise<SignedIn>;
  /** That Staff member, or "Wrong PIN". */
  signInStaff(input: { userId: number; pin: string; at: string } & From): Promise<SignedIn>;
  /** The Owner replaces the team's starting password (at least 10 characters); every other session ends. */
  choosePassword(input: { userId: number; password: string; at: string; device: string }): Promise<SignedIn>;
  /** Ends every session of this person, on every device. */
  signOutEverywhere(input: { userId: number }): Promise<void>;
  /**
   * The person of a session token on this device, or null. Besides the signature and the clock, the
   * person must still exist with the same PIN or password, and the token must be this device's.
   */
  currentActor(token: string, input: { secret: string; at: string; device: string | null }): Promise<SessionActor | null>;
  /** Staff who can sign in on this device, for the name picker on the PIN pad: none on a device the Owner did not enrol. */
  staffToPick(input: { device: string | null }): Promise<{ id: number; name: string }[]>;

  /** Owner only: a new Staff member with their 4-digit PIN. Returns their id. */
  addStaff(by: Actor, input: { name: string; pin: string }): Promise<number>;
  /** Owner only: the Staff, by name, and whether a PIN is set. */
  staff(by: Actor): Promise<{ id: number; name: string; hasPin: boolean }[]>;
  /**
   * Owner only: a one-time link (`token`, for the URL) and a 6-digit `code` that enrol one device, valid
   * 15 minutes. For one Staff member's phone (`staffUserId`), or a shared device such as the POS
   * computer (`staffUserId: null`, with a `name`). Shown once: only their hashes are kept.
   */
  startEnrolment(by: Actor, input: { staffUserId: number | null; name?: string; at: string }): Promise<{ token: string; code: string; label: string; expiresAt: string }>;
  /** What an unused, unexpired link enrols, for the page it opens; opening it uses nothing. */
  enrolmentFor(input: { token: string; at: string }): Promise<{ label: string } | null>;
  /**
   * Uses a link or code: this browser becomes an enrolled device. `kind` is what the browser says it
   * is ("Android", "iPhone", "Computer"). Returns the device secret to keep in the device cookie.
   */
  enrolDevice(input: ({ token: string; code?: undefined } | { code: string; token?: undefined }) & { at: string; kind: string } & From): Promise<{ device: string; deviceId: number }>;
  /** Owner only: the devices enrolled for Staff. */
  devices(by: Actor): Promise<{ id: number; label: string; staffName: string | null }[]>;
  /** Owner only: the device can no longer sign Staff in; its sessions end. */
  removeDevice(by: Actor, deviceId: number): Promise<void>;
}

// ---- session tokens ------------------------------------------------------------------------
const MIN_SECRET = 32;
/**
 * Every session MAC starts with this purpose, so a value the app signed for another use (a demo cookie,
 * signed.ts) is never a session, even under the same key.
 */
const PURPOSE = "stockvia/merchant-session/v2\n";
const mac = (body: string, secret: string) => createHmac("sha256", secret).update(PURPOSE + body).digest("base64url");

function checkSecretLength(secret: string) {
  if (secret.length < MIN_SECRET) throw new Error(`The session secret must be at least ${MIN_SECRET} characters (set SESSION_SECRET in .env)`);
}

type TokenFor = Actor & Partial<Pick<SignedIn, "userId" | "sessionVersion" | "deviceId">>;

/** A token for `actor`, valid for `hours` from `at`. */
export function signSession(actor: TokenFor, { secret, at, hours }: { secret: string; at: string; hours: number }): string {
  checkSecretLength(secret);
  const claims = { role: actor.role, name: actor.name, exp: Date.parse(at) + hours * 3_600_000, uid: actor.userId, ver: actor.sessionVersion, dev: actor.deviceId };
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
    const claims = JSON.parse(Buffer.from(body, "base64url").toString()) as Record<string, unknown>;
    if ((claims.role !== "owner" && claims.role !== "staff") || typeof claims.name !== "string" || typeof claims.exp !== "number") return null;
    if (Date.parse(at) >= claims.exp) return null;
    const number = (v: unknown) => (typeof v === "number" ? v : null);
    return { role: claims.role as Actor["role"], name: claims.name, userId: number(claims.uid), version: number(claims.ver), deviceId: number(claims.dev) };
  } catch {
    return null;
  }
}

// ---- signing in ----------------------------------------------------------------------------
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
  mustChange: boolean;
  blocked: boolean;
}

const BLOCKED = "Too many wrong tries today. The team can reset it after calling you.";
const NOT_ENROLLED = "This phone is not enrolled for Staff sign-in. Ask the Owner for a link or a code.";
/** An enrolment link or code works this long. */
export const ENROL_MINUTES = 15;

/** "Android", "iPhone", "Computer": what the device list says, from what the browser reported. */
const cleanKind = (kind: string) => kind.replace(/[^\p{L}\p{N} .-]/gu, "").trim().slice(0, 16) || "Device";

/** The enrolled device behind a device cookie: `staffUserId` null means shared by every Staff member. */
async function enrolledDevice(session: Session, secret: string | null) {
  if (!secret) return null;
  const [row] = await session.query<{ id: number; staffUserId: number | null }>(
    `select id::int as id, staff_user_id::int as "staffUserId" from devices where secret_hash = $1 and staff_enrolled_at is not null`,
    [sha256(secret)],
  );
  return row ?? null;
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
        `select id::int as id, name, role, secret_hash as secret, session_version as version,
                must_change_password as "mustChange", new_devices_blocked_at is not null as blocked
         from users where ${where}`,
        [param],
      )
    )[0];
  const deviceBySecret = async (session: Session, secret: string | null) =>
    secret ? (await session.query<{ id: number }>(`select id::int as id from devices where secret_hash = $1`, [sha256(secret)]))[0]?.id ?? null : null;

  /** The device this browser keeps, made now when it has none (or an unknown one). */
  async function ensureDevice(secret: string | null, at: string): Promise<{ id: number; secret: string }> {
    const known = await deviceBySecret(desk, secret);
    if (known !== null && secret) return { id: known, secret };
    const fresh = randomToken();
    const [row] = await desk.query<{ id: number }>(`insert into devices (secret_hash, created_at) values ($1, $2::timestamptz) returning id::int as id`, [sha256(fresh), at]);
    return { id: row!.id, secret: fresh };
  }

  async function attempt(row: UserRow | undefined, secret: string, input: { at: string } & From, wrong: string): Promise<SignedIn> {
    const deviceId = await deviceBySecret(desk, input.device);
    const knownDevice =
      row && deviceId !== null && (await desk.query(`select 1 from known_devices where user_id = $1 and device_id = $2`, [row.id, deviceId])).length ? deviceId : null;
    const run = await startTry(desk, { userId: row?.id ?? null, ip: input.ip, knownDevice, blocked: row?.blocked ?? false, at: input.at }, { blocked: BLOCKED });
    if (!row || !(await checkSecret(secret, row.secret))) {
      await run.wrong();
      throw new Error(wrong);
    }
    await run.right();
    const device = await ensureDevice(input.device, input.at);
    await desk.query(`insert into known_devices (user_id, device_id) values ($1, $2) on conflict do nothing`, [row.id, device.id]);
    return { role: row.role, name: row.name, userId: row.id, sessionVersion: row.version, deviceId: device.id, device: device.secret, mustChangePassword: row.mustChange };
  }

  return {
    async setOwnerLogin(by, { userId, phone, password }) {
      ownerOnly(by);
      if (password.length < 8) throw new Error("The password must be at least 8 characters");
      if (!isOwnerPhone(phone)) throw new Error("The phone number is 8 to 15 digits, like 60123456789");
      const updated = await desk.query(
        `update users set phone = $2, secret_hash = $3, session_version = session_version + 1 where id = $1 and role = 'owner' returning id`,
        [userId, normalizeOwnerPhone(phone), await hashSecret(password)],
      );
      if (!updated.length) throw new Error(`User ${userId} is not an Owner`);
    },

    async setStaffPin(by, { userId, pin }) {
      ownerOnly(by);
      if (!isStaffPin(pin)) throw new Error("A PIN is 4 digits");
      const updated = await desk.query(
        `update users set secret_hash = $2, new_devices_blocked_at = null, session_version = session_version + 1
         where id = $1 and role = 'staff' returning id`,
        [userId, await hashSecret(pin)],
      );
      if (!updated.length) throw new Error(`User ${userId} is not Staff`);
      await desk.query(`delete from sign_in_failures where user_id = $1`, [userId]);
    },

    async signInOwner({ phone, password, ...from }) {
      return attempt(await user(`phone = $1 and role = 'owner'`, normalizeOwnerPhone(phone)), password, from, "Wrong phone number or password");
    },

    async signInStaff({ userId, pin, ...from }) {
      // Before any account lookup or PIN check: a device the Owner did not enrol learns nothing.
      const enrolled = await enrolledDevice(desk, from.device);
      if (!enrolled || (enrolled.staffUserId !== null && enrolled.staffUserId !== userId)) throw new Error(NOT_ENROLLED);
      return attempt(await user(`id = $1 and role = 'staff'`, userId), pin, from, "Wrong PIN");
    },

    async choosePassword({ userId, password, device }) {
      const row = await user(`id = $1 and role = 'owner'`, userId);
      if (!row) throw new Error("Only the Owner has a password");
      if (password.length < MIN_OWNER_PASSWORD) throw new Error(`The password must be at least ${MIN_OWNER_PASSWORD} characters`);
      if (password.length > 1024) throw new Error("The password is too long");
      if (await checkSecret(password, row.secret)) throw new Error("Choose a password different from the starting password");
      const deviceId = await deviceBySecret(desk, device);
      if (deviceId === null) throw new Error("Sign in again on this phone first");
      const [updated] = await desk.query<{ version: number }>(
        `update users set secret_hash = $2, must_change_password = false, session_version = session_version + 1 where id = $1 returning session_version as version`,
        [userId, await hashSecret(password)],
      );
      return { role: "owner", name: row.name, userId, sessionVersion: updated!.version, deviceId, device, mustChangePassword: false };
    },

    async signOutEverywhere({ userId }) {
      await desk.transaction(async (tx) => {
        await tx.query(`update users set session_version = session_version + 1 where id = $1`, [userId]);
        // A stolen phone must not stay "known" either: known devices skip the locks.
        await tx.query(`delete from known_devices where user_id = $1`, [userId]);
        // Nor keep getting the shop's phone alerts (ticket real-shop/13).
        await tx.query(`delete from push_subscriptions where user_id = $1`, [userId]);
      });
    },

    async currentActor(token, { secret, at, device }) {
      const claims = readClaims(token, { secret, at });
      if (!claims || claims.userId === null || claims.version === null || claims.deviceId === null) return null;
      if ((await deviceBySecret(desk, device)) !== claims.deviceId) return null;
      const row = await user(`id = $1`, claims.userId);
      if (!row || row.version !== claims.version || row.role !== claims.role || row.name !== claims.name) return null;
      if (row.role === "staff") {
        // A Staff session lives only while its device stays enrolled for them.
        const enrolled = await enrolledDevice(desk, device);
        if (!enrolled || (enrolled.staffUserId !== null && enrolled.staffUserId !== row.id)) return null;
      }
      return { role: row.role, name: row.name, userId: row.id, deviceId: claims.deviceId, mustChangePassword: row.mustChange };
    },

    async staffToPick({ device }) {
      const enrolled = await enrolledDevice(desk, device);
      if (!enrolled) return [];
      return desk.query<{ id: number; name: string }>(
        `select id::int as id, name from users where role = 'staff' and secret_hash is not null and ($1::bigint is null or id = $1) order by name, id`,
        [enrolled.staffUserId],
      );
    },

    async addStaff(by, { name, pin }) {
      ownerOnly(by);
      const clean = name.trim();
      if (!clean) throw new Error("A Staff member needs a name");
      if (clean.length > 40) throw new Error("A name is at most 40 characters");
      if (!isStaffPin(pin)) throw new Error("A PIN is 4 digits");
      const [row] = await desk.query<{ id: number }>(`insert into users (name, role, secret_hash) values ($1, 'staff', $2) returning id::int as id`, [clean, await hashSecret(pin)]);
      return row!.id;
    },

    async staff(by) {
      ownerOnly(by);
      return desk.query<{ id: number; name: string; hasPin: boolean }>(
        `select id::int as id, name, secret_hash is not null as "hasPin" from users where role = 'staff' order by name, id`,
      );
    },

    async startEnrolment(by, { staffUserId, name, at }) {
      ownerOnly(by);
      let label: string;
      if (staffUserId === null) {
        label = name?.trim() || "Shared device";
        if (label.length > 40) throw new Error("A device name is at most 40 characters");
      } else {
        const person = await user(`id = $1 and role = 'staff'`, staffUserId);
        if (!person) throw new Error(`User ${staffUserId} is not Staff`);
        label = person.name;
      }
      const token = randomToken();
      const expiresAt = new Date(Date.parse(at) + ENROL_MINUTES * 60_000).toISOString();
      // Two open enrolments never share a code, so a code names exactly one.
      for (;;) {
        const code = randomCode();
        const [made] = await desk.query(
          `insert into device_enrolments (token_hash, code_hash, staff_user_id, label, created_at, expires_at)
           select $1, $2, $3, $4, $5::timestamptz, $6::timestamptz
           where not exists (select 1 from device_enrolments where code_hash = $2 and used_at is null and expires_at > $5::timestamptz)
           returning id`,
          [sha256(token), sha256(code), staffUserId, label, at, expiresAt],
        );
        if (made) return { token, code, label, expiresAt };
      }
    },

    async enrolmentFor({ token, at }) {
      const [row] = await desk.query<{ label: string }>(
        `select label from device_enrolments where token_hash = $1 and used_at is null and expires_at > $2::timestamptz`,
        [sha256(token), at],
      );
      return row ? { label: row.label } : null;
    },

    async enrolDevice(input) {
      const { at, ip, kind } = input;
      const byCode = input.token === undefined;
      const code = byCode ? input.code.replace(/\s/g, "") : "";
      // A code is short: wrong codes count against the network like wrong passwords (20 an hour).
      const run = byCode ? await startTry(desk, { userId: null, ip, knownDevice: null, blocked: false, at }, { blocked: BLOCKED }) : null;
      const done = await desk.transaction(async (tx) => {
        const [enrolment] = await tx.query<{ id: number; staffUserId: number | null; label: string }>(
          `update device_enrolments set used_at = $2::timestamptz
           where id = (select id from device_enrolments where ${byCode ? "code_hash" : "token_hash"} = $1 and used_at is null and expires_at > $2::timestamptz
                       order by id limit 1 for update)
           returning id::int as id, staff_user_id::int as "staffUserId", label`,
          [sha256(byCode ? code : input.token!), at],
        );
        if (!enrolment) return null;
        const label = `${enrolment.label} · ${cleanKind(kind)}`;
        let deviceId = await deviceBySecret(tx, input.device);
        let secret = input.device;
        if (deviceId === null || !secret) {
          secret = randomToken();
          const [made] = await tx.query<{ id: number }>(`insert into devices (secret_hash, created_at) values ($1, $2::timestamptz) returning id::int as id`, [sha256(secret), at]);
          deviceId = made!.id;
        }
        await tx.query(`update devices set staff_enrolled_at = $2::timestamptz, staff_user_id = $3, label = $4 where id = $1`, [deviceId, at, enrolment.staffUserId, label]);
        await tx.query(`update device_enrolments set device_id = $2 where id = $1`, [enrolment.id, deviceId]);
        return { device: secret, deviceId };
      });
      // After the transaction: on PGlite the desk and the transaction share one connection.
      if (!done) {
        await run?.wrong();
        throw new Error(byCode ? "That code is not right, or it has expired. Ask the Owner for a new one." : "This link has expired or was already used. Ask the Owner for a new one.");
      }
      await run?.right();
      return done;
    },

    async devices(by) {
      ownerOnly(by);
      return desk.query<{ id: number; label: string; staffName: string | null }>(
        `select d.id::int as id, d.label, u.name as "staffName"
         from devices d left join users u on u.id = d.staff_user_id
         where d.staff_enrolled_at is not null order by d.staff_enrolled_at, d.id`,
      );
    },

    async removeDevice(by, deviceId) {
      ownerOnly(by);
      // Its sessions name a device that no longer exists, so they end; its device cookie is unknown from now on.
      await desk.query(`delete from devices where id = $1 and staff_enrolled_at is not null`, [deviceId]);
    },
  };
}
