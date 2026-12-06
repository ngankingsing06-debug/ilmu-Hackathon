// Signing in (grilling-log Q18; review round 4, I8): the Owner with a phone number and a password,
// Staff with a 4-digit PIN. A session token is signed, so a hand-made cookie is not a session.
import { describe, expect, test } from "vitest";
import { signSession, verifySession } from "../../auth/index.js";
import { OWNER, STAFF } from "../../db/index.js";
import { enrolledTill, smallBakery } from "./helpers.js";

const AT = "2026-12-02T08:00:00+08:00";
const SECRET = "a-test-secret-of-at-least-32-characters!!";

async function shop() {
  const b = await smallBakery();
  const o = b.db.as(OWNER);
  const [owner] = await o.query<{ id: number }>(`insert into users (name, role) values ('Mei', 'owner') returning id`);
  const [aina] = await o.query<{ id: number }>(`insert into users (name, role) values ('Aina', 'staff') returning id`);
  const auth = b.bakery.auth;
  await auth.setOwnerLogin(OWNER, { userId: owner!.id, phone: "60123456789", password: "kaya-roll-2026" });
  await auth.setStaffPin(OWNER, { userId: aina!.id, pin: "4821" });
  return { ...b, auth, ownerId: owner!.id, ainaId: aina!.id, till: await enrolledTill(auth) };
}

describe("the Owner signs in with phone and password", () => {
  test("the right password gives the Owner; a wrong one does not say which part was wrong", async () => {
    const { auth } = await shop();
    const from = { ip: "203.0.113.1", device: null };
    expect(await auth.signInOwner({ phone: "60123456789", password: "kaya-roll-2026", at: AT, ...from })).toMatchObject({ role: "owner", name: "Mei" });
    await expect(auth.signInOwner({ phone: "60123456789", password: "wrong", at: AT, ...from })).rejects.toThrow("Wrong phone number or password");
    await expect(auth.signInOwner({ phone: "60999999999", password: "kaya-roll-2026", at: AT, ...from })).rejects.toThrow("Wrong phone number or password");
  });

  test("a password shorter than 8 characters is refused when it is set", async () => {
    const { auth, ownerId } = await shop();
    await expect(auth.setOwnerLogin(OWNER, { userId: ownerId, phone: "60123456789", password: "short" })).rejects.toThrow("at least 8 characters");
  });

  test("the password is not stored as written", async () => {
    const { db } = await shop();
    const [row] = await db.as(OWNER).query<{ secret: string }>(`select secret_hash as secret from users where name = 'Mei'`);
    expect(row!.secret).not.toContain("kaya-roll-2026");
    expect(row!.secret.startsWith("scrypt$")).toBe(true);
  });
});

describe("Staff sign in with a PIN", () => {
  test("the right PIN gives that person as Staff", async () => {
    const { auth, ainaId, till } = await shop();
    expect(await auth.staffToPick(till)).toEqual([{ id: ainaId, name: "Aina" }]);
    expect(await auth.signInStaff({ userId: ainaId, pin: "4821", at: AT, ...till })).toMatchObject({ role: "staff", name: "Aina" });
  });

  test("5 wrong PINs lock the person for 15 minutes, even with the right PIN", async () => {
    const { auth, ainaId, till } = await shop();
    for (let i = 0; i < 5; i++) await expect(auth.signInStaff({ userId: ainaId, pin: "0000", at: AT, ...till })).rejects.toThrow("Wrong PIN");
    await expect(auth.signInStaff({ userId: ainaId, pin: "4821", at: AT, ...till })).rejects.toThrow("Too many wrong tries: try again after 08:15");
    expect(await auth.signInStaff({ userId: ainaId, pin: "4821", at: "2026-12-02T08:16:00+08:00", ...till })).toMatchObject({ role: "staff", name: "Aina" });
  });

  test("a PIN is exactly 4 digits", async () => {
    const { auth, ainaId } = await shop();
    await expect(auth.setStaffPin(OWNER, { userId: ainaId, pin: "12a4" })).rejects.toThrow("4 digits");
  });

  test("only the Owner sets logins, and Staff cannot read the stored secrets", async () => {
    const { db, auth, ainaId } = await shop();
    await expect(auth.setStaffPin(STAFF, { userId: ainaId, pin: "1111" })).rejects.toThrow("Only the Owner");
    await expect(db.as(STAFF).query(`select secret_hash from users`)).rejects.toThrow(/permission denied/);
    expect(await db.as(STAFF).query(`select name from users order by name`)).toEqual([{ name: "Aina" }, { name: "Mei" }]);
  });
});

describe("a signed session token", () => {
  const now = "2026-12-02T08:00:00+08:00";

  test("comes back as the Actor it was made for until it expires", () => {
    const token = signSession({ role: "staff", name: "Aina" }, { secret: SECRET, at: now, hours: 12 });
    expect(verifySession(token, { secret: SECRET, at: "2026-12-02T19:59:00+08:00" })).toEqual({ role: "staff", name: "Aina" });
    expect(verifySession(token, { secret: SECRET, at: "2026-12-02T20:01:00+08:00" })).toBeNull();
  });

  test("a changed or hand-made token is not a session", () => {
    const token = signSession({ role: "staff", name: "Aina" }, { secret: SECRET, at: now, hours: 12 });
    const [body, mac] = token.split(".");
    const forged = Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(body!, "base64url").toString()), role: "owner" })).toString("base64url");
    expect(verifySession(`${forged}.${mac}`, { secret: SECRET, at: now })).toBeNull();
    expect(verifySession("owner", { secret: SECRET, at: now })).toBeNull();
    expect(verifySession(token, { secret: "another-secret-of-at-least-32-characters", at: now })).toBeNull();
  });

  test("a short secret is refused", () => {
    expect(() => signSession({ role: "owner", name: "Mei" }, { secret: "short", at: now, hours: 1 })).toThrow("at least 32 characters");
  });
});
