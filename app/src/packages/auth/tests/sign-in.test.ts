// Signing in for the real shop (ticket real-shop/02; spec "Security and privacy → Accounts"): the Owner by
// phone and password with a 30-day session on the device and a team-set first password they must change;
// Staff with a PIN only on a device the Owner enrolled; failures locked per account and IP, per IP, and
// 30 a day per account, with counters in Postgres; a device someone signed in on is never locked out.
import { describe, expect, test } from "vitest";
import { authFor, OWNER_SESSION_HOURS, signSession, type Auth } from "../index.js";
import { setUpOwner } from "../team.js";
import { openDb, OWNER, STAFF, type Db } from "../../db/index.js";

const AT = "2026-12-05T09:00:00+08:00";
const SECRET = "a-test-session-secret-of-32-chars!!";
const PHONE = "012-888 4321";
const HOME = { ip: "203.0.113.7", device: null };

const hoursAfter = (at: string, hours: number) => new Date(Date.parse(at) + hours * 3_600_000).toISOString();

async function shop(): Promise<{ db: Db; auth: Auth; team: string }> {
  const db = await openDb();
  const { password } = await setUpOwner(db, { phone: PHONE, name: "Aisyah", at: AT });
  return { db, auth: authFor(db), team: password };
}

/** Sign in and come back with the token and device cookie the web layer would keep. */
async function owner(auth: Auth, password: string, where: { ip: string; device: string | null } = HOME, at = AT) {
  const signed = await auth.signInOwner({ phone: PHONE, password, at, ...where });
  const token = signSession(signed, { secret: SECRET, at, hours: OWNER_SESSION_HOURS });
  return { signed, token, device: signed.device };
}

describe("the Owner's first sign-in", () => {
  test("the team's starting password works once and must be changed before anything else", async () => {
    const { auth, team } = await shop();
    const first = await owner(auth, team);
    expect(first.signed).toMatchObject({ role: "owner", name: "Aisyah", mustChangePassword: true });
    expect(await auth.currentActor(first.token, { secret: SECRET, at: AT, device: first.device })).toMatchObject({ role: "owner", mustChangePassword: true });

    await expect(auth.choosePassword({ userId: first.signed.userId, password: "short", at: AT, device: first.device })).rejects.toThrow("at least 10 characters");
    await expect(auth.choosePassword({ userId: first.signed.userId, password: team, at: AT, device: first.device })).rejects.toThrow("different from the starting password");
    const mine = await auth.choosePassword({ userId: first.signed.userId, password: "pandan-kaya-2026", at: AT, device: first.device });
    expect(mine.mustChangePassword).toBe(false);

    // The token made before the change is signed out; a new one is not asked to change again.
    expect(await auth.currentActor(first.token, { secret: SECRET, at: AT, device: first.device })).toBeNull();
    const token = signSession(mine, { secret: SECRET, at: AT, hours: OWNER_SESSION_HOURS });
    expect(await auth.currentActor(token, { secret: SECRET, at: AT, device: first.device })).toMatchObject({ role: "owner", name: "Aisyah", mustChangePassword: false });
    await expect(owner(auth, team, { ip: "198.51.100.1", device: null })).rejects.toThrow("Wrong phone number or password");
  });

  test("stays signed in on that phone for 30 days, and only on that phone", async () => {
    const { auth, team } = await shop();
    const { token, device } = await owner(auth, team);
    expect(await auth.currentActor(token, { secret: SECRET, at: hoursAfter(AT, 29 * 24), device })).toMatchObject({ name: "Aisyah" });
    expect(await auth.currentActor(token, { secret: SECRET, at: hoursAfter(AT, 30 * 24 + 1), device })).toBeNull();
    // The session cookie copied to another browser, without this phone's device cookie, is no session.
    expect(await auth.currentActor(token, { secret: SECRET, at: AT, device: null })).toBeNull();
    expect(await auth.currentActor(token, { secret: SECRET, at: AT, device: "f".repeat(43) })).toBeNull();
  });

  test("the team's reset sets a new starting password and signs out every device", async () => {
    const { db, auth, team } = await shop();
    const first = await owner(auth, team);
    const mine = await auth.choosePassword({ userId: first.signed.userId, password: "pandan-kaya-2026", at: AT, device: first.device });
    const token = signSession(mine, { secret: SECRET, at: AT, hours: OWNER_SESSION_HOURS });

    const reset = await setUpOwner(db, { phone: "+60 12-888 4321", at: AT });
    expect(reset.created).toBe(false);
    expect(await auth.currentActor(token, { secret: SECRET, at: AT, device: first.device })).toBeNull();
    await expect(owner(auth, "pandan-kaya-2026", { ip: HOME.ip, device: first.device })).rejects.toThrow("Wrong phone number or password");
    expect((await owner(auth, reset.password)).signed.mustChangePassword).toBe(true);
  });

  test("one action signs out every device", async () => {
    const { auth, team } = await shop();
    const phone = await owner(auth, team);
    const mine = await auth.choosePassword({ userId: phone.signed.userId, password: "pandan-kaya-2026", at: AT, device: phone.device });
    const phoneToken = signSession(mine, { secret: SECRET, at: AT, hours: OWNER_SESSION_HOURS });
    const laptop = await owner(auth, "pandan-kaya-2026", { ip: "198.51.100.9", device: null });

    await auth.signOutEverywhere({ userId: mine.userId });
    expect(await auth.currentActor(phoneToken, { secret: SECRET, at: AT, device: phone.device })).toBeNull();
    expect(await auth.currentActor(laptop.token, { secret: SECRET, at: AT, device: laptop.device })).toBeNull();
  });

  test("the setup script creates the Owner only once, and a starting password is never stored as written", async () => {
    const { db, team } = await shop();
    await expect(setUpOwner(db, { phone: "019-555 0000", name: "Someone", at: AT })).rejects.toThrow("already has an Owner");
    const rows = await db.as(OWNER).query<{ secret: string }>(`select secret_hash as secret from users where role = 'owner'`);
    expect(rows).toHaveLength(1);
    expect(rows[0]!.secret).not.toContain(team);
    expect(team).toMatch(/^[a-z2-9]{4}-[a-z2-9]{4}-[a-z2-9]{4}$/);
    await expect(db.as(STAFF).query(`select must_change_password from users`)).rejects.toThrow(/permission denied/);
  });
});

describe("Staff sign in only on a device the Owner enrolled", () => {
  async function withStaff() {
    const s = await shop();
    const farid = await s.auth.addStaff(OWNER, { name: "Farid", pin: "4821" });
    const aina = await s.auth.addStaff(OWNER, { name: "Aina", pin: "1357" });
    return { ...s, farid, aina };
  }
  const SHOP_WIFI = "203.0.113.50";

  test("an unenrolled device sees no Staff names and cannot submit a PIN; an enrolled one can", async () => {
    const { auth, farid, team } = await withStaff();
    expect(await auth.staffToPick({ device: null })).toEqual([]);
    await expect(auth.signInStaff({ userId: farid, pin: "4821", at: AT, ip: SHOP_WIFI, device: null })).rejects.toThrow("This phone is not enrolled");
    // A browser that only has a device cookie (the Owner signed in on it once) is not enrolled either.
    const ownerBrowser = (await auth.signInOwner({ phone: PHONE, password: team, at: AT, ip: SHOP_WIFI, device: null })).device;
    expect(await auth.staffToPick({ device: ownerBrowser })).toEqual([]);
    await expect(auth.signInStaff({ userId: farid, pin: "4821", at: AT, ip: SHOP_WIFI, device: ownerBrowser })).rejects.toThrow("This phone is not enrolled");

    const link = await auth.startEnrolment(OWNER, { staffUserId: farid, at: AT });
    expect(link.label).toBe("Farid");
    expect(link.code).toMatch(/^[0-9]{6}$/);
    expect(await auth.enrolmentFor({ token: link.token, at: AT })).toEqual({ label: "Farid" }); // opening the page uses nothing
    const phone = await auth.enrolDevice({ token: link.token, at: AT, ip: SHOP_WIFI, device: null, kind: "Android" });

    expect(await auth.staffToPick({ device: phone.device })).toEqual([{ id: farid, name: "Farid" }]); // his phone: only him
    await expect(auth.signInStaff({ userId: farid, pin: "0000", at: AT, ip: SHOP_WIFI, device: phone.device })).rejects.toThrow("Wrong PIN");
    const signed = await auth.signInStaff({ userId: farid, pin: "4821", at: AT, ip: SHOP_WIFI, device: phone.device });
    expect(signed).toMatchObject({ role: "staff", name: "Farid", device: phone.device });
    const token = signSession(signed, { secret: SECRET, at: AT, hours: 12 });
    expect(await auth.currentActor(token, { secret: SECRET, at: AT, device: phone.device })).toMatchObject({ role: "staff", name: "Farid" });
  });

  test("the link works once and for 15 minutes; a link preview that only opens it uses nothing", async () => {
    const { auth, farid } = await withStaff();
    const link = await auth.startEnrolment(OWNER, { staffUserId: farid, at: AT });
    expect(await auth.enrolmentFor({ token: link.token, at: hoursAfter(AT, 0.24) })).toEqual({ label: "Farid" });
    expect(await auth.enrolmentFor({ token: link.token, at: hoursAfter(AT, 0.26) })).toBeNull();
    await expect(auth.enrolDevice({ token: link.token, at: hoursAfter(AT, 0.26), ip: SHOP_WIFI, device: null, kind: "Android" })).rejects.toThrow("This link has expired or was already used");

    const again = await auth.startEnrolment(OWNER, { staffUserId: farid, at: AT });
    await auth.enrolDevice({ token: again.token, at: AT, ip: SHOP_WIFI, device: null, kind: "Android" });
    await expect(auth.enrolDevice({ token: again.token, at: AT, ip: "198.51.100.3", device: null, kind: "Android" })).rejects.toThrow("This link has expired or was already used");
    expect(await auth.enrolmentFor({ token: again.token, at: AT })).toBeNull();
  });

  test("on iPhone's installed app the 6-digit code enrols instead; a wrong code is counted against the network", async () => {
    const { auth, farid } = await withStaff();
    const link = await auth.startEnrolment(OWNER, { staffUserId: farid, at: AT });
    const wrong = link.code === "000000" ? "111111" : "000000";
    await expect(auth.enrolDevice({ code: wrong, at: AT, ip: SHOP_WIFI, device: null, kind: "iPhone" })).rejects.toThrow("That code is not right");
    const phone = await auth.enrolDevice({ code: ` ${link.code.slice(0, 3)} ${link.code.slice(3)} `, at: AT, ip: SHOP_WIFI, device: null, kind: "iPhone" });
    expect(await auth.staffToPick({ device: phone.device })).toEqual([{ id: farid, name: "Farid" }]);
    await expect(auth.enrolDevice({ code: link.code, at: AT, ip: SHOP_WIFI, device: null, kind: "iPhone" })).rejects.toThrow("That code is not right");

    // Guessing codes stops after 20 wrong ones an hour from one network.
    for (let i = 0; i < 20; i++) await auth.enrolDevice({ code: wrong, at: AT, ip: "192.0.2.66", device: null, kind: "iPhone" }).catch(() => undefined);
    const fresh = await auth.startEnrolment(OWNER, { staffUserId: farid, at: AT });
    await expect(auth.enrolDevice({ code: fresh.code, at: AT, ip: "192.0.2.66", device: null, kind: "iPhone" })).rejects.toThrow("Too many tries from this network");
  });

  test("a shared device (the POS computer) shows every Staff member; removing a device ends its sessions and its PINs", async () => {
    const { auth, farid, aina } = await withStaff();
    const link = await auth.startEnrolment(OWNER, { staffUserId: null, name: "POS computer", at: AT });
    const pos = await auth.enrolDevice({ token: link.token, at: AT, ip: SHOP_WIFI, device: null, kind: "Computer" });
    expect(await auth.staffToPick({ device: pos.device })).toEqual([{ id: aina, name: "Aina" }, { id: farid, name: "Farid" }]);
    const signed = await auth.signInStaff({ userId: aina, pin: "1357", at: AT, ip: SHOP_WIFI, device: pos.device });
    const token = signSession(signed, { secret: SECRET, at: AT, hours: 12 });

    const listed = await auth.devices(OWNER);
    expect(listed).toEqual([{ id: pos.deviceId, label: "POS computer · Computer", staffName: null }]);
    await auth.removeDevice(OWNER, pos.deviceId);
    expect(await auth.devices(OWNER)).toEqual([]);
    expect(await auth.currentActor(token, { secret: SECRET, at: AT, device: pos.device })).toBeNull();
    expect(await auth.staffToPick({ device: pos.device })).toEqual([]);
    await expect(auth.signInStaff({ userId: aina, pin: "1357", at: AT, ip: SHOP_WIFI, device: pos.device })).rejects.toThrow("This phone is not enrolled");
  });

  test("someone else's phone does not take a PIN that is not theirs", async () => {
    const { auth, farid, aina } = await withStaff();
    const link = await auth.startEnrolment(OWNER, { staffUserId: farid, at: AT });
    const phone = await auth.enrolDevice({ token: link.token, at: AT, ip: SHOP_WIFI, device: null, kind: "Android" });
    await expect(auth.signInStaff({ userId: aina, pin: "1357", at: AT, ip: SHOP_WIFI, device: phone.device })).rejects.toThrow("This phone is not enrolled");
  });

  test("only the Owner enrols, lists and removes devices, and adds Staff", async () => {
    const { auth, farid } = await withStaff();
    await expect(auth.startEnrolment(STAFF, { staffUserId: farid, at: AT })).rejects.toThrow("Only the Owner");
    await expect(auth.devices(STAFF)).rejects.toThrow("Only the Owner");
    await expect(auth.removeDevice(STAFF, 1)).rejects.toThrow("Only the Owner");
    await expect(auth.addStaff(STAFF, { name: "Zul", pin: "1111" })).rejects.toThrow("Only the Owner");
    await expect(auth.addStaff(OWNER, { name: "Zul", pin: "12" })).rejects.toThrow("4 digits");
    await expect(auth.addStaff(OWNER, { name: " ", pin: "1234" })).rejects.toThrow("needs a name");
    expect((await auth.staff(OWNER)).map((s) => s.name)).toEqual(["Aina", "Farid"]);
  });
});

describe("failed sign-ins: a stranger cannot guess at length or lock the Owner out of their own phone", () => {
  /** The Owner, with their own password chosen, signed in on their phone (which now has a device cookie). */
  async function signedInOwner() {
    const s = await shop();
    const first = await owner(s.auth, s.team);
    await s.auth.choosePassword({ userId: first.signed.userId, password: "pandan-kaya-2026", at: AT, device: first.device });
    return { ...s, phone: first.device, password: "pandan-kaya-2026" };
  }
  const stranger = (n: number) => ({ ip: `198.51.100.${n}`, device: null });

  test("5 wrong tries lock that account on that IP for 15 minutes, not on another IP", async () => {
    const { auth, password } = await signedInOwner();
    for (let i = 0; i < 5; i++) await expect(owner(auth, "guess-" + i, stranger(1))).rejects.toThrow("Wrong phone number or password");
    await expect(owner(auth, password, stranger(1))).rejects.toThrow("Too many wrong tries: try again after 09:15");
    expect((await owner(auth, password, stranger(2))).signed.name).toBe("Aisyah");
    expect((await owner(auth, password, stranger(1), "2026-12-05T09:16:00+08:00")).signed.name).toBe("Aisyah");
  });

  test("a signed-in device is not locked by failures from other IPs", async () => {
    const { auth, phone, password } = await signedInOwner();
    for (let n = 1; n <= 6; n++) for (let i = 0; i < 5; i++) await owner(auth, `guess-${n}-${i}`, stranger(n)).catch(() => undefined);
    // The Owner's phone, on the same Wi-Fi as one of the strangers, still signs in.
    expect((await owner(auth, password, { ip: "198.51.100.1", device: phone })).signed.name).toBe("Aisyah");
  });

  test("the 31st failure in a day blocks new devices until the team resets; the Owner's phone still signs in", async () => {
    const { db, auth, phone, password } = await signedInOwner();
    for (let n = 1; n <= 30; n++) await expect(owner(auth, `guess-${n}`, stranger(n))).rejects.toThrow("Wrong phone number or password");
    // The right password from a 31st address is refused: the account waits for the team.
    await expect(owner(auth, password, stranger(31))).rejects.toThrow("Too many wrong tries today. The team can reset it after calling you.");
    await expect(owner(auth, password, stranger(32), "2026-12-06T09:00:00+08:00")).rejects.toThrow("Too many wrong tries today");
    expect((await owner(auth, password, { ip: "203.0.113.99", device: phone })).signed.name).toBe("Aisyah");

    const reset = await setUpOwner(db, { phone: PHONE, at: AT });
    expect((await owner(auth, reset.password, stranger(33))).signed.mustChangePassword).toBe(true);
  });

  test("one network gets 20 failures an hour across every account and unknown number", async () => {
    const { auth, password } = await signedInOwner();
    for (let i = 0; i < 20; i++) {
      await expect(auth.signInOwner({ phone: `01${String(1000000 + i)}`, password: "x", at: AT, ...stranger(7) })).rejects.toThrow("Wrong phone number or password");
    }
    await expect(owner(auth, password, stranger(7))).rejects.toThrow("Too many tries from this network");
    expect((await owner(auth, password, stranger(7), "2026-12-05T10:01:00+08:00")).signed.name).toBe("Aisyah");
  });

  test("tries made at the same moment cannot all slip under the limit: at most 5 passwords are checked", async () => {
    const { auth } = await signedInOwner();
    const results = await Promise.allSettled(Array.from({ length: 20 }, (_, i) => owner(auth, `guess-${i}`, stranger(4))));
    const checked = results.filter((r) => r.status === "rejected" && String(r.reason).includes("Wrong phone number or password"));
    expect(checked.length).toBeLessThanOrEqual(5);
    expect(results.every((r) => r.status === "rejected")).toBe(true);
  });

  test("the locks and the daily cap apply to Staff too; setting a new PIN lifts the block", async () => {
    const { auth } = await shop();
    const farid = await auth.addStaff(OWNER, { name: "Farid", pin: "4821" });
    const phones = [];
    for (let n = 0; n < 7; n++) {
      const link = await auth.startEnrolment(OWNER, { staffUserId: null, name: `Till ${n}`, at: AT });
      phones.push((await auth.enrolDevice({ token: link.token, at: AT, ip: `192.0.2.${n}`, device: null, kind: "Computer" })).device);
    }
    for (let i = 0; i < 5; i++) await expect(auth.signInStaff({ userId: farid, pin: "0000", at: AT, ip: "192.0.2.0", device: phones[0]! })).rejects.toThrow("Wrong PIN");
    await expect(auth.signInStaff({ userId: farid, pin: "4821", at: AT, ip: "192.0.2.0", device: phones[0]! })).rejects.toThrow("Too many wrong tries: try again after");
    for (let n = 1; n <= 5; n++) for (let i = 0; i < 5; i++) await auth.signInStaff({ userId: farid, pin: "0000", at: AT, ip: `192.0.2.${n}`, device: phones[n]! }).catch(() => undefined);
    await expect(auth.signInStaff({ userId: farid, pin: "4821", at: AT, ip: "192.0.2.6", device: phones[6]! })).rejects.toThrow("Too many wrong tries today");
    await auth.setStaffPin(OWNER, { userId: farid, pin: "2468" });
    expect(await auth.signInStaff({ userId: farid, pin: "2468", at: AT, ip: "192.0.2.6", device: phones[6]! })).toMatchObject({ name: "Farid" });
  });
});
