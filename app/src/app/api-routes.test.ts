// The two API routes on the shop's store (ticket real-shop/14). In shop mode the Owner's alerts come from
// the shop's database for the signed-in Owner (no demo visitor exists there), and the heartbeat is the
// uptime monitor's check: 204 while the shop's data answers, 503 when it does not.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SESSION = "s".repeat(32);
const COOKIE = "c".repeat(32);

// Next's request APIs as a route handler sees them: a cookie jar, request headers, a redirect that ends it.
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
const beat = (method: "GET" | "POST") => new Request("https://shop.example/api/heartbeat", { method, headers: { host: "shop.example", origin: "https://shop.example" } });

let dir = "";
beforeEach(() => {
  jar.clear();
  request.clear();
  request.set("x-real-ip", "203.0.113.7");
  request.set("user-agent", "Mozilla/5.0 (Linux; Android 14; Pixel 8)");
  vi.resetModules();
  dir = mkdtempSync(path.join(tmpdir(), "stockvia-api-"));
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

/** The shop's Owner, set up by the team and signed in on this browser with their own password. */
async function ownerSignedIn() {
  const { setUpShopOwner } = await import("../packages/screens/team");
  const { password } = await setUpShopOwner(process.env, { phone: "012-888 4321", name: "Aisyah" });
  const { ownerSignIn, choosePassword } = await import("./sign-in/actions");
  await expect(ownerSignIn("", form({ phone: "012-888 4321", password }))).rejects.toThrow("redirect /sign-in/owner");
  await expect(choosePassword("", form({ password: "pandan-kaya-2026" }))).rejects.toThrow("redirect /owner");
}

describe("api/owner/alerts in shop mode", () => {
  it("answers the signed-in Owner from the shop's store, with no demo visitor", async () => {
    await ownerSignedIn();
    const { GET } = await import("./api/owner/alerts/route");
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const body = (await response.json()) as { scope: string; alerts: unknown[] };
    // The shop's own day: nothing in stock to warn about, and no POS export imported yet today.
    expect(body.alerts).toEqual([{ kind: "sync", subject: "Today’s POS export is missing", href: "/owner#pos" }]);
    expect(body.scope).toMatch(/^[0-9a-f]{64}$/);
    // The same Owner keeps the same scope (their read alerts stay read).
    expect(((await (await GET()).json()) as { scope: string }).scope).toBe(body.scope);
  });

  it("carries one line per kind: every item out of stock on one line, not one each (review r2 nit)", async () => {
    await ownerSignedIn();
    const { generateSampleShop, DEFAULT_SEED } = await import("../packages/screens/test-support");
    const sample = generateSampleShop({ seed: DEFAULT_SEED });
    const { shopSetup } = await import("./store");
    const setup = (await shopSetup())!;
    await setup.suppliersSheet(sample.files["setup/suppliers.csv"]!);
    await setup.itemsSheet(sample.files["setup/items.csv"]!, "2026-12-05");
    const { GET } = await import("./api/owner/alerts/route");
    const body = (await (await GET()).json()) as { alerts: { kind: string; count?: number; items?: string[] }[] };
    const out = body.alerts.filter((a) => a.kind === "out");
    expect(out).toHaveLength(1);
    expect(out[0]!.count).toBeGreaterThan(5);
    expect(out[0]!.items).toHaveLength(out[0]!.count!);
    expect(new Set(body.alerts.map((a) => a.kind)).size).toBe(body.alerts.length);
  });

  it("refuses anyone not signed in as the Owner", async () => {
    const { GET } = await import("./api/owner/alerts/route");
    expect((await GET()).status).toBe(401);
  });
});

describe("api/heartbeat in shop mode", () => {
  it("is 204 while the shop's data answers, for the uptime monitor (GET) and an open page (POST)", async () => {
    const { GET, POST } = await import("./api/heartbeat/route");
    const got = await GET();
    expect(got.status).toBe(204);
    expect(got.headers.get("cache-control")).toBe("no-store");
    expect((await POST(beat("POST"))).status).toBe(204);
  });

  it("is 503 when the shop cannot open its data, so the monitor alerts the team", async () => {
    vi.stubEnv("COOKIE_SECRET", "");
    const { GET } = await import("./api/heartbeat/route");
    expect((await GET()).status).toBe(503);
  });

  it("still refuses another site's POST", async () => {
    const { POST } = await import("./api/heartbeat/route");
    const forged = new Request("https://shop.example/api/heartbeat", { method: "POST", headers: { host: "shop.example", origin: "https://evil.example" } });
    expect((await POST(forged)).status).toBe(403);
  });
});

describe("the demo is unchanged", () => {
  it("a page with no sample bakery gets 410 from its heartbeat; the monitor's GET is 204; alerts need a visitor", async () => {
    vi.stubEnv("STOCKVIA_MODE", "demo");
    const { GET, POST } = await import("./api/heartbeat/route");
    expect((await POST(beat("POST"))).status).toBe(410);
    expect((await GET()).status).toBe(204);
    const { sign } = await import("./signed");
    const { ROLE_COOKIE } = await import("./session");
    jar.set(ROLE_COOKIE, sign("owner"));
    const alerts = await import("./api/owner/alerts/route");
    expect((await alerts.GET()).status).toBe(401);
  });
});
