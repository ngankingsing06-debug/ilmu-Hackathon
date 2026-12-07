// The POS routes (design 39–43) on the shop's store, with the real Loyverse adapter talking to a fake
// Loyverse behind the global fetch (no real service is called): the hourly check refuses without the cron
// secret, and Loyverse's sale notification is refused without the server's token and, with it, only makes
// Stockvia fetch those receipts again with the shop's key.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/headers", () => ({ cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }), headers: async () => ({ get: () => null }) }));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("react", async (actual) => ({ ...(await actual<object>()), cache: <T>(fn: T) => fn }));

const CRON = "k".repeat(40);
const POS_SECRET = "p".repeat(40);
const KEY = "lv_shop_key_0123456789";

let dir = "";
let asked: { url: string; method: string; auth: string | null }[] = [];
/** Loyverse's receipts as its API gives them. */
let receipts: object[] = [];

const receipt = (n: string, qty: number) => ({
  receipt_number: n, receipt_type: "SALE", refund_for: null, receipt_date: "2026-12-06T02:07:14.000Z", created_at: "2026-12-06T02:07:14.000Z",
  updated_at: "2026-12-06T02:07:14.000Z", cancelled_at: null, store_id: "s1",
  line_items: [{ item_id: "i1", item_name: "Butter 250 g", variant_name: null, sku: "1", quantity: qty, price: 9, total_money: 9 * qty }],
});

beforeEach(() => {
  vi.resetModules();
  dir = mkdtempSync(path.join(tmpdir(), "stockvia-pos-"));
  vi.stubEnv("STOCKVIA_MODE", "shop");
  vi.stubEnv("SESSION_SECRET", "s".repeat(32));
  vi.stubEnv("COOKIE_SECRET", "c".repeat(32));
  vi.stubEnv("STOCKVIA_DATA_DIR", dir);
  vi.stubEnv("CRON_SECRET", CRON);
  vi.stubEnv("POS_KEY_SECRET", POS_SECRET);
  vi.stubEnv("STOCKVIA_SHOP_URL", "https://shop.example");
  asked = [];
  receipts = [];
  vi.stubGlobal("fetch", async (input: string | URL, init: RequestInit = {}) => {
    const url = new URL(String(input));
    asked.push({ url: String(input), method: init.method ?? "GET", auth: new Headers(init.headers).get("authorization") });
    if (url.host !== "api.loyverse.com") return new Response(null, { status: 404 });
    if (url.pathname === "/v1.0/stores") return Response.json({ stores: [{ id: "s1", name: "Bakeware Corner SS2" }] });
    if (url.pathname === "/v1.0/webhooks") return Response.json({ id: "wh-9", status: "ENABLED" });
    if (url.pathname === "/v1.0/receipts") {
      const numbers = url.searchParams.get("receipt_numbers")?.split(",");
      return Response.json({ receipts: numbers ? receipts.filter((r) => numbers.includes((r as { receipt_number: string }).receipt_number)) : receipts });
    }
    return new Response(null, { status: 404 });
  });
});
afterEach(async () => {
  const { closeShopStore } = await import("./store");
  await closeShopStore();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  rmSync(dir, { recursive: true, force: true });
});

async function connected() {
  const { shopPos } = await import("./store");
  const pos = (await shopPos())!;
  await pos.connect({ key: KEY });
  await pos.importFirst({ switchFromSample: false });
  const hook = asked.find((a) => a.url.endsWith("/v1.0/webhooks") && a.method === "POST");
  expect(hook).toBeDefined();
  return pos;
}

describe("the hourly POS check", () => {
  it("refuses without the cron secret, and is not in the demo", async () => {
    const { GET } = await import("./api/jobs/pos/route");
    for (const auth of [undefined, "", `Bearer ${CRON}x`, CRON]) {
      const r = await GET(new Request("https://shop.example/api/jobs/pos", { headers: auth === undefined ? {} : { authorization: auth } }));
      expect(r.status, String(auth)).toBe(401);
    }
    vi.stubEnv("STOCKVIA_MODE", "demo");
    expect((await GET(new Request("https://shop.example/api/jobs/pos", { headers: { authorization: `Bearer ${CRON}` } }))).status).toBe(404);
  });

  it("with the secret, brings in what changed in Loyverse, with the shop's key", async () => {
    await connected();
    receipts.push(receipt("1-1001", 2));
    const { GET } = await import("./api/jobs/pos/route");
    const r = await GET(new Request("https://shop.example/api/jobs/pos", { headers: { authorization: `Bearer ${CRON}` } }));
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, receipts: 1, lines: 1 });
    expect(asked.filter((a) => a.url.includes("api.loyverse.com")).every((a) => a.auth === `Bearer ${KEY}`)).toBe(true);
  });
});

describe("Loyverse's sale notification", () => {
  it("is refused without the server's token", async () => {
    await connected();
    const { POST } = await import("./api/hooks/loyverse/route");
    for (const q of ["", "?t=", "?t=wrong-token-wrong-token-wrong-t"]) {
      const r = await POST(new Request(`https://shop.example/api/hooks/loyverse${q}`, { method: "POST", body: JSON.stringify({ receipts: [receipt("1-1001", 2)] }) }));
      expect(r.status, q).toBe(401);
    }
  });

  it("a body larger than a notification is refused, by its stated length or once read", async () => {
    await connected();
    const { posNotifyUrl } = await import("../packages/screens/shop");
    const url = posNotifyUrl(process.env)!;
    const { POST } = await import("./api/hooks/loyverse/route");
    const said = await POST(new Request(url, { method: "POST", headers: { "content-length": String(2 * 1024 * 1024) }, body: "{}" }));
    expect(said.status).toBe(413);
    const big = await POST(new Request(url, { method: "POST", body: "x".repeat(1024 * 1024 + 1) }));
    expect(big.status).toBe(413);
  });

  it("with the token, fetches the named receipts again: the body's quantities are never used", async () => {
    await connected();
    receipts.push(receipt("1-1001", 2));
    const { posNotifyUrl } = await import("../packages/screens/shop");
    const url = posNotifyUrl(process.env)!;
    const { POST } = await import("./api/hooks/loyverse/route");
    const r = await POST(new Request(url, { method: "POST", body: JSON.stringify({ type: "receipts.update", receipts: [receipt("1-1001", 500)] }) }));
    expect(r.status).toBe(200);
    expect(asked.at(-1)!.url).toContain("receipt_numbers=1-1001");
    const { shopPos } = await import("./store");
    expect(await (await shopPos())!.status()).toMatchObject({ sinceFirst: { receipts: 1 } });
  });
});
