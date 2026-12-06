// Signing in at the web layer in shop mode (ticket real-shop/02): the actor comes from the merchant
// session only, never from the demo's role cookie; the sign-in actions keep the session and the device
// secret in cookies; Staff enrol a device before a PIN works.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SESSION = "s".repeat(32);
const COOKIE = "c".repeat(32);

// Next's request APIs as a Server Action sees them: a cookie jar, request headers, a redirect that ends it.
const jar = new Map<string, string>();
const request = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
  headers: async () => ({ get: (name: string) => request.get(name.toLowerCase()) ?? null }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  unstable_rethrow: (e: unknown) => {
    if (e instanceof Error && e.message.startsWith("redirect ")) throw e;
  },
}));
vi.mock("react", async (actual) => ({ ...(await actual<object>()), cache: <T>(fn: T) => fn }));

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

let dir = "";
beforeEach(() => {
  jar.clear();
  request.clear();
  request.set("x-real-ip", "203.0.113.7");
  request.set("user-agent", "Mozilla/5.0 (Linux; Android 14; Pixel 8)");
  vi.resetModules();
  dir = mkdtempSync(path.join(tmpdir(), "stockvia-sign-in-"));
  vi.stubEnv("STOCKVIA_MODE", "shop");
  vi.stubEnv("SESSION_SECRET", SESSION);
  vi.stubEnv("COOKIE_SECRET", COOKIE);
  vi.stubEnv("STOCKVIA_DATA_DIR", dir);
});
afterEach(async () => {
  const { closeShopStore } = await import("./store");
  await closeShopStore();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

/** The team's setup script, before the app opens the shop's database. */
async function teamSetsUpOwner() {
  const { setUpShopOwner } = await import("../packages/screens/team");
  return (await setUpShopOwner(process.env, { phone: "012-888 4321", name: "Aisyah" })).password;
}

describe("in shop mode the actor comes from the merchant session only", () => {
  it("a demo role cookie is not a sign-in", async () => {
    const { sign } = await import("./signed");
    const { requireRole, ROLE_COOKIE, currentRole } = await import("./session");
    jar.set(ROLE_COOKIE, sign("owner")); // validly signed by this very app, as the demo would
    await expect(requireRole("owner")).rejects.toThrow("redirect /sign-in/owner");
    expect(await currentRole()).toBeNull();
  });

  it("a value the demo signed, even with the session's own key, is not a session", async () => {
    const team = await teamSetsUpOwner();
    const { ownerSignIn, choosePassword } = await import("./sign-in/actions");
    await expect(ownerSignIn("", form({ phone: "012-888 4321", password: team }))).rejects.toThrow("redirect /sign-in/owner");
    await expect(choosePassword("", form({ password: "pandan-kaya-2026" }))).rejects.toThrow("redirect /owner");
    const { SESSION_COOKIE, requireRole } = await import("./session");
    await expect(requireRole("owner")).resolves.toBeUndefined(); // the real session works
    const [body] = jar.get(SESSION_COOKIE)!.split(".");

    // The demo's cookie signer, keyed with SESSION_SECRET, signing the same claims.
    vi.stubEnv("STOCKVIA_MODE", "demo");
    vi.stubEnv("COOKIE_SECRET", SESSION);
    const { sign } = await import("./signed");
    const forged = sign(body!);
    vi.stubEnv("STOCKVIA_MODE", "shop");
    vi.stubEnv("COOKIE_SECRET", COOKIE);
    jar.set(SESSION_COOKIE, forged);
    await expect(requireRole("owner")).rejects.toThrow("redirect /sign-in/owner");
  });
});

describe("the Owner signs in", () => {
  it("with the team's password, chooses their own, then reaches the Owner pages", async () => {
    const team = await teamSetsUpOwner();
    const { ownerSignIn, choosePassword } = await import("./sign-in/actions");
    const { requireRole, SESSION_COOKIE, DEVICE_COOKIE, sessionActor } = await import("./session");
    expect(await ownerSignIn("", form({ phone: "012-888 4321", password: "wrong-password" }))).toBe("Wrong phone number or password");
    await expect(ownerSignIn("", form({ phone: "012-888 4321", password: team }))).rejects.toThrow("redirect /sign-in/owner");
    expect(jar.has(SESSION_COOKIE) && jar.has(DEVICE_COOKIE)).toBe(true);
    // Signed in, but nothing else opens before the first password is replaced.
    await expect(requireRole("owner")).rejects.toThrow("redirect /sign-in/owner");
    expect(await sessionActor()).toMatchObject({ role: "owner", mustChangePassword: true });

    expect(await choosePassword("", form({ password: "short" }))).toBe("The password must be at least 10 characters");
    await expect(choosePassword("", form({ password: "pandan-kaya-2026" }))).rejects.toThrow("redirect /owner");
    await expect(requireRole("owner")).resolves.toBeUndefined();
    await expect(requireRole("staff")).rejects.toThrow("redirect /owner?only=staff");
  });
});

describe("Staff sign in on an enrolled device", () => {
  it("an unenrolled browser sees no names and its PIN is refused; after the Owner's code it signs in", async () => {
    const team = await teamSetsUpOwner();
    const actions = await import("./sign-in/actions");
    const { requireRole, currentStaffName, staffSignInChoices } = await import("./session");
    await expect(actions.ownerSignIn("", form({ phone: "012-888 4321", password: team }))).rejects.toThrow("redirect");
    await expect(actions.choosePassword("", form({ password: "pandan-kaya-2026" }))).rejects.toThrow("redirect /owner");
    const owner = await import("./owner/staff/actions");
    await owner.addStaff("", form({ name: "Farid", pin: "4821" }));
    const [farid] = await (await (await import("./store")).shopAuth()).staff({ role: "owner", name: "Aisyah" });
    const link = await owner.startEnrolment(null, form({ who: String(farid!.id) }));
    if (!link || !("code" in link)) throw new Error(link?.error);

    // Farid's phone: another browser, no cookies.
    jar.clear();
    request.set("x-real-ip", "203.0.113.50");
    expect(await staffSignInChoices()).toEqual({ enrolled: false, staff: [] });
    expect(await actions.staffSignIn("", form({ staff: "1", pin: "4821" }))).toMatch(/This phone is not enrolled/);
    expect(await actions.enrolByCode("", form({ code: "000000" === link.code ? "111111" : "000000" }))).toMatch(/That code is not right/);
    await expect(actions.enrolByCode("", form({ code: link.code }))).rejects.toThrow("redirect /sign-in/staff");
    const choices = await staffSignInChoices();
    expect(choices.staff.map((s) => s.name)).toEqual(["Farid"]);
    await expect(actions.staffSignIn("", form({ staff: String(choices.staff[0]!.id), pin: "4821" }))).rejects.toThrow("redirect /staff");
    await expect(requireRole("staff")).resolves.toBeUndefined();
    expect(await currentStaffName()).toBe("Farid");
  });

  it("the link page enrols only when its button is pressed", async () => {
    await teamSetsUpOwner();
    const { shopAuth } = await import("./store");
    const auth = await shopAuth();
    const id = await auth.addStaff({ role: "owner", name: "Aisyah" }, { name: "Farid", pin: "4821" });
    const link = await auth.startEnrolment({ role: "owner", name: "Aisyah" }, { staffUserId: id, at: new Date().toISOString() });
    const { enrolmentLabel } = await import("./session");
    expect(await enrolmentLabel(link.token)).toBe("Farid"); // what the page shows; nothing used
    expect(await enrolmentLabel(link.token)).toBe("Farid");
    const { enrolByLink } = await import("./sign-in/actions");
    await expect(enrolByLink(link.token)).rejects.toThrow("redirect /sign-in/staff");
    expect(await enrolmentLabel(link.token)).toBeNull();
  });
});

describe("the demo is unchanged", () => {
  it("merchant sign-in stays unavailable in the demo", async () => {
    vi.stubEnv("STOCKVIA_MODE", "demo");
    const { ownerSignIn } = await import("./sign-in/actions");
    expect(await ownerSignIn("", form({ phone: "012-888 4321", password: "anything-at-all" }))).toBe("Merchant sign-in is unavailable in this deployment.");
  });
});
