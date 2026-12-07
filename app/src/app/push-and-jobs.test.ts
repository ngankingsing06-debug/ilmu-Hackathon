// The daily jobs' routes and the phone-alert actions (ticket real-shop/13) on the shop's store: the cron
// routes refuse every request without the secret in the Authorization header; with it the morning push runs
// once a day and its failure leaves the line on the home page; the Owner turns alerts on from the app and a
// global fetch stub plays the push service (no real push service is called).
import { generateKeyPairSync, randomBytes } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SESSION = "s".repeat(32);
const COOKIE = "c".repeat(32);
const CRON = "k".repeat(40);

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
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("react", async (actual) => ({ ...(await actual<object>()), cache: <T>(fn: T) => fn }));

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const job = (name: "night" | "morning" | "chase", authorization?: string) =>
  new Request(`https://shop.example/api/jobs/${name}`, { headers: authorization === undefined ? {} : { authorization } });

/** A browser's real subscription keys (P-256) for the push service stub. */
function browserSubscription(endpoint: string) {
  const { publicKey } = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const jwk = publicKey.export({ format: "jwk" });
  const p256dh = Buffer.concat([Buffer.from([4]), Buffer.from(jwk.x!, "base64url"), Buffer.from(jwk.y!, "base64url")]).toString("base64url");
  return { endpoint, expirationTime: null, keys: { p256dh, auth: randomBytes(16).toString("base64url") } };
}

let dir = "";
let pushCalls: string[] = [];
let pushStatus = 201;
beforeEach(async () => {
  jar.clear();
  request.clear();
  request.set("x-real-ip", "203.0.113.7");
  request.set("user-agent", "Mozilla/5.0 (Linux; Android 14; Pixel 8)");
  vi.resetModules();
  dir = mkdtempSync(path.join(tmpdir(), "stockvia-push-"));
  vi.stubEnv("STOCKVIA_MODE", "shop");
  vi.stubEnv("SESSION_SECRET", SESSION);
  vi.stubEnv("COOKIE_SECRET", COOKIE);
  vi.stubEnv("STOCKVIA_DATA_DIR", dir);
  vi.stubEnv("CRON_SECRET", CRON);
  // A VAPID key pair, as `npm run push:keys` makes one.
  const pair = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
  const pub = pair.publicKey.export({ format: "jwk" });
  const vapid = {
    publicKey: Buffer.concat([Buffer.from([4]), Buffer.from(pub.x!, "base64url"), Buffer.from(pub.y!, "base64url")]).toString("base64url"),
    privateKey: pair.privateKey.export({ format: "jwk" }).d!,
  };
  vi.stubEnv("VAPID_PUBLIC_KEY", vapid.publicKey);
  vi.stubEnv("VAPID_PRIVATE_KEY", vapid.privateKey);
  vi.stubEnv("VAPID_SUBJECT", "mailto:team@example.com");
  pushCalls = [];
  pushStatus = 201;
  // The push service: every request from the server goes here, never out.
  vi.stubGlobal("fetch", async (input: string | URL) => {
    pushCalls.push(String(input));
    return new Response(null, { status: pushStatus });
  });
});
afterEach(async () => {
  const { closeShopStore } = await import("./store");
  await closeShopStore();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

async function ownerSignedIn() {
  const { setUpShopOwner } = await import("../packages/screens/team");
  const { password } = await setUpShopOwner(process.env, { phone: "012-888 4321", name: "Aisyah" });
  const { ownerSignIn, choosePassword } = await import("./sign-in/actions");
  await expect(ownerSignIn("", form({ phone: "012-888 4321", password }))).rejects.toThrow("redirect /sign-in/owner");
  await expect(choosePassword("", form({ password: "pandan-kaya-2026" }))).rejects.toThrow("redirect /owner");
}

describe("the job routes", () => {
  it("refuse a request without the secret, with the wrong one, or another scheme; nothing runs", async () => {
    for (const name of ["night", "morning", "chase"] as const) {
      const { GET } = await import(`./api/jobs/${name}/route`);
      for (const auth of [undefined, "", "Bearer", `Bearer ${"x".repeat(40)}`, `Bearer ${CRON}x`, CRON, `Basic ${CRON}`]) {
        const response: Response = await GET(job(name, auth));
        expect(response.status, `${name} ${auth}`).toBe(401);
      }
    }
    const { shopMorning } = await import("./store");
    expect(await (await shopMorning())!.push()).toEqual({ state: "not_yet" });
    expect(pushCalls).toEqual([]);
  });

  it("refuse everything when the server has no CRON_SECRET (or a short one)", async () => {
    for (const secret of ["", "short"]) {
      vi.stubEnv("CRON_SECRET", secret);
      const { GET } = await import("./api/jobs/morning/route");
      expect((await GET(job("morning", `Bearer ${secret}`))).status).toBe(401);
    }
  });

  it("are not in the demo", async () => {
    vi.stubEnv("STOCKVIA_MODE", "demo");
    const { GET } = await import("./api/jobs/morning/route");
    expect((await GET(job("morning", `Bearer ${CRON}`))).status).toBe(404);
  });

  it("with the secret: the night run plans, the morning push goes once a day to the Owner's phone", async () => {
    await ownerSignedIn();
    const { subscribePush } = await import("./push-actions");
    expect(await subscribePush(browserSubscription("https://fcm.googleapis.com/fcm/send/aisyah"))).toEqual({ ok: true, value: { on: true } });

    const night = await import("./api/jobs/night/route");
    const n = await night.GET(job("night", `Bearer ${CRON}`));
    expect(n.status).toBe(200);
    expect(n.headers.get("cache-control")).toBe("no-store");
    expect(await n.json()).toMatchObject({ ran: true });
    expect(pushCalls).toEqual([]);

    const morning = await import("./api/jobs/morning/route");
    const first = await morning.GET(job("morning", `Bearer ${CRON}`));
    expect(first.status).toBe(200);
    expect(await first.json()).toMatchObject({ ran: true, devices: 1, delivered: 1 });
    expect(pushCalls).toEqual(["https://fcm.googleapis.com/fcm/send/aisyah"]);
    expect(await (await morning.GET(job("morning", `Bearer ${CRON}`))).json()).toMatchObject({ ran: false });
    expect(pushCalls).toHaveLength(1);
  });

  it("a push the service calls gone: the line is on the home page and the phone shows alerts off", async () => {
    await ownerSignedIn();
    const { subscribePush, pushState } = await import("./push-actions");
    await subscribePush(browserSubscription("https://web.push.apple.com/aisyah"));
    pushStatus = 410;
    const morning = await import("./api/jobs/morning/route");
    expect(await (await morning.GET(job("morning", `Bearer ${CRON}`))).json()).toMatchObject({ ran: true, devices: 1, delivered: 0, gone: 1 });
    const { shopMorning } = await import("./store");
    const home = (await shopMorning())!;
    expect(await home.push()).toMatchObject({ state: "not_delivered" });
    expect((await home.line("en")).text).toMatch(/\(no sales imported yet\)\.$/);
    expect(await pushState()).toEqual({ configured: true, on: false, publicKey: process.env.VAPID_PUBLIC_KEY });
  });
});

describe("turning alerts on and off", () => {
  it("needs a signed-in person", async () => {
    const { subscribePush, pushState } = await import("./push-actions");
    expect(await subscribePush(browserSubscription("https://fcm.googleapis.com/fcm/send/x"))).toEqual({ ok: false, error: "Sign in on this phone first." });
    expect(await pushState()).toEqual({ configured: false, on: false, publicKey: null });
  });

  it("off removes this phone; a test alert reaches it; a bad address is refused", async () => {
    const { subscribePush, unsubscribePush, testPush, pushState } = await import("./push-actions");
    await ownerSignedIn();
    expect(await subscribePush({ endpoint: "https://10.0.0.1/internal", keys: {} })).toMatchObject({ ok: false });
    expect(await subscribePush(browserSubscription("https://fcm.googleapis.com/fcm/send/x"))).toEqual({ ok: true, value: { on: true } });
    expect((await pushState()).on).toBe(true);
    expect(await testPush()).toEqual({ ok: true, value: { delivered: 1 } });
    expect(pushCalls).toEqual(["https://fcm.googleapis.com/fcm/send/x"]);
    expect(await unsubscribePush()).toEqual({ ok: true, value: { on: false } });
    expect((await pushState()).on).toBe(false);
  });

  it("signing out of this phone turns its alerts off", async () => {
    const { subscribePush } = await import("./push-actions");
    await ownerSignedIn();
    await subscribePush(browserSubscription("https://fcm.googleapis.com/fcm/send/y"));
    const { signOut } = await import("./sign-in/actions");
    await expect(signOut()).rejects.toThrow("redirect /sign-in/owner");
    const { shopMorning } = await import("./store");
    const morning = (await shopMorning())!;
    vi.stubEnv("CRON_SECRET", CRON);
    const { GET } = await import("./api/jobs/morning/route");
    expect(await (await GET(job("morning", `Bearer ${CRON}`))).json()).toMatchObject({ devices: 0 });
    expect(await morning.push()).toMatchObject({ state: "not_delivered", reasons: ["No phone has morning alerts on"] });
  });
});
