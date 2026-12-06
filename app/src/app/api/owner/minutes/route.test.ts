// The foreground-minutes beacon (ticket real-shop/04, spec "Minutes with Stockvia"): an Owner page tells
// the server how long it was in the foreground; only the signed-in Owner's beacons count.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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

let dir = "";
beforeEach(() => {
  jar.clear();
  request.clear();
  request.set("x-real-ip", "203.0.113.7");
  vi.resetModules();
  dir = mkdtempSync(path.join(tmpdir(), "stockvia-minutes-"));
  vi.stubEnv("STOCKVIA_MODE", "shop");
  vi.stubEnv("SESSION_SECRET", "s".repeat(32));
  vi.stubEnv("COOKIE_SECRET", "c".repeat(32));
  vi.stubEnv("STOCKVIA_DATA_DIR", dir);
});
afterEach(async () => {
  const { closeShopStore } = await import("../../../store");
  await closeShopStore();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

async function ownerSignedIn() {
  const { setUpShopOwner } = await import("../../../../packages/screens/team");
  const { password } = await setUpShopOwner(process.env, { phone: "012-888 4321", name: "Aisyah" });
  const { ownerSignIn, choosePassword } = await import("../../../sign-in/actions");
  await ownerSignIn("", form({ phone: "012-888 4321", password })).catch(() => undefined);
  await choosePassword("", form({ password: "pandan-kaya-2026" })).catch(() => undefined);
}

const beacon = (body: string, origin = "https://shop.example") =>
  new Request("https://shop.example/api/owner/minutes", { method: "POST", body, headers: { origin, host: "shop.example", "content-type": "text/plain" } });

describe("the foreground-minutes beacon", () => {
  it("adds the signed-in Owner's foreground seconds to this week's minutes", async () => {
    request.set("host", "shop.example");
    await ownerSignedIn();
    const { POST } = await import("./route");
    expect((await POST(beacon(JSON.stringify({ seconds: 95, page: "/owner/quotes" })))).status).toBe(204);
    expect((await POST(beacon(JSON.stringify({ seconds: 30, page: "/owner" })))).status).toBe(204);
    const { appStore } = await import("../../../store");
    expect((await (await appStore()).owner().shift()).week.measuredMinutes).toBe(3); // 125 s, rounded up
  });

  it("refuses anyone else, another site, and a body that is not a beacon", async () => {
    request.set("host", "shop.example");
    const { POST } = await import("./route");
    expect((await POST(beacon(JSON.stringify({ seconds: 60, page: "/owner" })))).status).toBe(401);
    await ownerSignedIn();
    expect((await POST(beacon(JSON.stringify({ seconds: 60, page: "/owner" }), "https://evil.example"))).status).toBe(403);
    expect((await POST(beacon("not json"))).status).toBe(400);
    expect((await POST(beacon(JSON.stringify({ seconds: 99_999, page: "/owner" })))).status).toBe(400);
    expect((await POST(beacon(JSON.stringify({ seconds: 60, page: "https://evil.example/owner" })))).status).toBe(400);
    expect((await POST(beacon("x".repeat(5_000)))).status).toBe(400);
    const { appStore } = await import("../../../store");
    expect((await (await appStore()).owner().shift()).week.measuredMinutes).toBe(0);
  });
});
