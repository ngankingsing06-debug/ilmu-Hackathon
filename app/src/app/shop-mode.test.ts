// Starting the shop (ticket real-shop/01; the demo mode went in ticket 22): it refuses to start without both
// signing secrets, and a STOCKVIA_MODE other than "shop" stops it instead of running something else.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SESSION = "s".repeat(32);
const COOKIE = "c".repeat(32);

// Next's request APIs, as a Server Action sees them: a cookie jar and a redirect that ends the action.
const jar = new Map<string, string>();
vi.mock("next/headers", () => ({
  cookies: async () => ({
    get: (name: string) => (jar.has(name) ? { name, value: jar.get(name) } : undefined),
    set: (name: string, value: string) => void jar.set(name, value),
    delete: (name: string) => void jar.delete(name),
  }),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => {
    throw new Error(`redirect ${to}`);
  },
  unstable_rethrow: () => undefined,
}));

beforeEach(() => {
  jar.clear();
  vi.resetModules();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

describe("deploying the shop", () => {
  it("runs in Singapore, next to the Supabase database (vercel.json regions)", async () => {
    const { readFileSync } = await import("node:fs");
    const config = JSON.parse(readFileSync(path.join(import.meta.dirname, "..", "..", "vercel.json"), "utf8")) as { regions?: string[] };
    expect(config.regions).toEqual(["sin1"]);
  });

  // Each job under app/api/jobs is scheduled in both configs (2026-12-07: the festival job was missing from
  // vercel.json after a deploy restored it from git), and the Hobby plan's copy runs each one at most once a day.
  it("schedules every job in vercel.json and in vercel.hobby.json, once a day on Hobby", async () => {
    const { readFileSync, readdirSync } = await import("node:fs");
    const app = path.join(import.meta.dirname, "..", "..");
    const jobs = readdirSync(path.join(app, "src", "app", "api", "jobs"), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `/api/jobs/${d.name}`).sort();
    const crons = (file: string) => (JSON.parse(readFileSync(path.join(app, file), "utf8")) as { crons: { path: string; schedule: string }[] }).crons;
    expect(crons("vercel.json").map((c) => c.path).sort()).toEqual(jobs);
    expect(crons("vercel.hobby.json").map((c) => c.path).sort()).toEqual(jobs);
    for (const { schedule } of crons("vercel.hobby.json")) expect(schedule, schedule).toMatch(/^\d{1,2} \d{1,2} \* \* \*$/);
  });
});

describe("starting the shop", () => {
  it.each<[string, { SESSION_SECRET?: string; COOKIE_SECRET?: string }, RegExp]>([
    ["no SESSION_SECRET", { COOKIE_SECRET: COOKIE }, /SESSION_SECRET is missing/],
    ["no COOKIE_SECRET", { SESSION_SECRET: SESSION }, /COOKIE_SECRET is missing/],
    ["a short SESSION_SECRET", { SESSION_SECRET: "short", COOKIE_SECRET: COOKIE }, /SESSION_SECRET must be at least 32 characters/],
    ["a short COOKIE_SECRET", { SESSION_SECRET: SESSION, COOKIE_SECRET: "c".repeat(31) }, /COOKIE_SECRET must be at least 32 characters/],
    ["the same secret twice", { SESSION_SECRET: SESSION, COOKIE_SECRET: SESSION }, /must differ/],
  ])("fails with %s", async (_case, secrets, message) => {
    vi.stubEnv("STOCKVIA_MODE", "shop");
    vi.stubEnv("SESSION_SECRET", secrets.SESSION_SECRET ?? "");
    vi.stubEnv("COOKIE_SECRET", secrets.COOKIE_SECRET ?? "");
    const { register } = await import("../instrumentation");
    expect(() => register()).toThrow(message);
  });

  it("starts with both secrets, with STOCKVIA_MODE=shop or without it", async () => {
    vi.stubEnv("STOCKVIA_MODE", "shop");
    vi.stubEnv("SESSION_SECRET", SESSION);
    vi.stubEnv("COOKIE_SECRET", COOKIE);
    const { register } = await import("../instrumentation");
    expect(() => register()).not.toThrow();
    vi.stubEnv("STOCKVIA_MODE", "");
    expect(() => register()).not.toThrow();
  });

  it("an unset STOCKVIA_MODE no longer means a demo that runs without secrets", async () => {
    vi.stubEnv("STOCKVIA_MODE", "");
    vi.stubEnv("SESSION_SECRET", "");
    vi.stubEnv("COOKIE_SECRET", "");
    const { register } = await import("../instrumentation");
    expect(() => register()).toThrow(/SESSION_SECRET is missing/);
  });

  it("a production shop refuses to start without STOCKVIA_SHOP_URL; a local run may go without it (review r2 nit)", async () => {
    vi.stubEnv("STOCKVIA_MODE", "shop");
    vi.stubEnv("SESSION_SECRET", SESSION);
    vi.stubEnv("COOKIE_SECRET", COOKIE);
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("STOCKVIA_SHOP_URL", "");
    const { register } = await import("../instrumentation");
    expect(() => register()).toThrow(/STOCKVIA_SHOP_URL is missing/);
    vi.stubEnv("STOCKVIA_SHOP_URL", "not a url");
    expect(() => register()).toThrow(/STOCKVIA_SHOP_URL must be the shop's https:\/\/ address/);
    vi.stubEnv("STOCKVIA_SHOP_URL", "https://kedai.example/shop");
    expect(() => register()).not.toThrow();
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("STOCKVIA_SHOP_URL", "");
    expect(() => register()).not.toThrow();
  });

  it("the shop's own origin comes from STOCKVIA_SHOP_URL, never a request header; locally it is localhost", async () => {
    const { shopOriginFrom } = await import("./mode");
    expect(shopOriginFrom({ STOCKVIA_SHOP_URL: "https://kedai.example/shop", NODE_ENV: "production" })).toBe("https://kedai.example");
    expect(shopOriginFrom({ NODE_ENV: "development", PORT: "3999" })).toBe("http://localhost:3999");
    expect(shopOriginFrom({ NODE_ENV: "development" })).toBe("http://localhost:3000");
    expect(() => shopOriginFrom({ NODE_ENV: "production" })).toThrow(/STOCKVIA_SHOP_URL is missing/);
  });

  it.each(["demo", "shopp"])("refuses STOCKVIA_MODE=%s instead of quietly running something else", async (mode) => {
    vi.stubEnv("STOCKVIA_MODE", mode);
    vi.stubEnv("SESSION_SECRET", SESSION);
    vi.stubEnv("COOKIE_SECRET", COOKIE);
    const { register } = await import("../instrumentation");
    expect(() => register()).toThrow(/the demo mode is gone/);
  });
});

describe("the shop's cookies and store", () => {
  beforeEach(() => {
    vi.stubEnv("STOCKVIA_MODE", "shop");
    vi.stubEnv("SESSION_SECRET", SESSION);
    vi.stubEnv("COOKIE_SECRET", COOKIE);
  });

  it("signs cookies with COOKIE_SECRET, never a random key", async () => {
    const { sign, unsign } = await import("./signed");
    const signed = sign("owner");
    vi.stubEnv("SESSION_SECRET", "t".repeat(32));
    expect(unsign(signed)).toBe("owner");
    vi.stubEnv("COOKIE_SECRET", "d".repeat(32));
    expect(unsign(signed)).toBeNull();
    vi.stubEnv("COOKIE_SECRET", "");
    expect(() => sign("owner")).toThrow(/COOKIE_SECRET is missing/);
  });

  it("pages get the shop's one store, on the durable database", async () => {
    const dir = mkdtempSync(path.join(tmpdir(), "stockvia-app-"));
    vi.stubEnv("STOCKVIA_DATA_DIR", dir);
    vi.stubEnv("STOCKVIA_SHOP_NAME", "Kedai Bakeri Test");
    const { appStore, closeShopStore } = await import("./store");
    try {
      const store = await appStore();
      expect(await appStore()).toBe(store);
      expect((await store.owner().home()).bakeryName).toBe("Kedai Bakeri Test");
    } finally {
      await closeShopStore();
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("pages get no store when a secret is missing", async () => {
    vi.stubEnv("COOKIE_SECRET", "");
    const { appStore } = await import("./store");
    await expect(appStore()).rejects.toThrow(/COOKIE_SECRET is missing/);
  });

});
