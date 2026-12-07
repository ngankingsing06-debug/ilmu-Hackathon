// The WhatsApp Business webhook route (ticket real-shop/19; review r1, N-7): Meta's GET handshake, a body too large
// refused before it is read, an unsigned or forged POST refused, and nothing outside the real shop.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/server", () => ({ after: (work: () => unknown) => void work() }));

const KEYS = {
  WHATSAPP_TOKEN: "EAAG-token", WHATSAPP_PHONE_NUMBER_ID: "1065", WHATSAPP_APP_SECRET: "app-secret-1",
  WHATSAPP_VERIFY_TOKEN: "verify-me", WHATSAPP_TEMPLATE: "supplier_message",
};
const URL_ = "https://shop.example/api/hooks/whatsapp";
const handshake = (token: string) => new Request(`${URL_}?hub.mode=subscribe&hub.verify_token=${token}&hub.challenge=1158201444`);

let dir = "";
beforeEach(() => {
  vi.resetModules();
  dir = mkdtempSync(path.join(tmpdir(), "stockvia-wa-"));
  vi.stubEnv("STOCKVIA_MODE", "shop");
  vi.stubEnv("SESSION_SECRET", "s".repeat(32));
  vi.stubEnv("COOKIE_SECRET", "c".repeat(32));
  vi.stubEnv("STOCKVIA_DATA_DIR", dir);
  for (const [k, v] of Object.entries(KEYS)) vi.stubEnv(k, v);
});
afterEach(async () => {
  const { closeShopStore } = await import("./store");
  await closeShopStore();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

describe("api/hooks/whatsapp", () => {
  it("echoes Meta's challenge only for the shop's verify token", async () => {
    const { GET } = await import("./api/hooks/whatsapp/route");
    const ok = await GET(handshake("verify-me"));
    expect([ok.status, await ok.text()]).toEqual([200, "1158201444"]);
    expect((await GET(handshake("guess"))).status).toBe(403);
  });

  it("refuses an unsigned POST, a forged one, and a body too large before reading it", async () => {
    const { POST } = await import("./api/hooks/whatsapp/route");
    const body = JSON.stringify({ object: "whatsapp_business_account", entry: [] });
    expect((await POST(new Request(URL_, { method: "POST", body }))).status).toBe(401);
    expect((await POST(new Request(URL_, { method: "POST", body, headers: { "X-Hub-Signature-256": "sha256=" + "0".repeat(64) } }))).status).toBe(401);
    const big = new Request(URL_, { method: "POST", body: "{}", headers: { "X-Hub-Signature-256": "sha256=x", "Content-Length": String(10 * 1024 * 1024) } });
    expect((await POST(big)).status).toBe(413);
  });

  it("is not there in the demo", async () => {
    vi.stubEnv("STOCKVIA_MODE", "demo");
    const { GET, POST } = await import("./api/hooks/whatsapp/route");
    expect((await GET(handshake("verify-me"))).status).toBe(404);
    expect((await POST(new Request(URL_, { method: "POST", body: "{}" }))).status).toBe(404);
  });
});
