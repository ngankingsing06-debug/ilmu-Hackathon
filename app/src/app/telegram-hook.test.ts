// The Telegram webhook route and the Owner's Suppliers actions in the real shop (ticket real-shop/05).
// Recorded Telegram updates are POSTed to the route as Telegram would; the global fetch is a recording stub
// in place of the Bot API, so no test reaches Telegram.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const SECRET = "s3cret_token-1";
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
  notFound: () => {
    throw new Error("not found");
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

/** What the stubbed Bot API was asked. Every sendMessage answers with a new message id. */
let telegramCalls: { url: string; body: string }[] = [];
const telegram = vi.fn(async (input: string | URL, init: RequestInit = {}) => {
  telegramCalls.push({ url: String(input), body: String(init.body ?? "") });
  if (String(input).endsWith("/getFile")) return new Response(JSON.stringify({ ok: true, result: { file_path: "photos/file_1.jpg", file_size: 4 } }), { status: 200 });
  if (String(input).includes("/file/bot")) return new Response(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]), { status: 200 });
  return new Response(JSON.stringify({ ok: true, result: { message_id: 100 + telegramCalls.length } }), { status: 200 });
});

const hook = (body: unknown, secret = SECRET) =>
  new Request("https://shop.example/api/hooks/telegram", {
    method: "POST",
    headers: { "content-type": "application/json", "x-telegram-bot-api-secret-token": secret },
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
const message = (updateId: number, fields: Record<string, unknown>) => ({
  update_id: updateId,
  message: { message_id: updateId, from: { id: 555, is_bot: false, first_name: "Ah Seng" }, chat: { id: 555, type: "private" }, date: Math.floor(Date.now() / 1000) + 5, ...fields },
});

let dir = "";
beforeEach(async () => {
  jar.clear();
  request.clear();
  telegramCalls = [];
  request.set("x-real-ip", "203.0.113.7");
  request.set("user-agent", "Mozilla/5.0 (Linux; Android 14; Pixel 8)");
  vi.resetModules();
  vi.stubGlobal("fetch", telegram);
  dir = mkdtempSync(path.join(tmpdir(), "stockvia-telegram-"));
  vi.stubEnv("STOCKVIA_MODE", "shop");
  vi.stubEnv("SESSION_SECRET", "s".repeat(32));
  vi.stubEnv("COOKIE_SECRET", "c".repeat(32));
  vi.stubEnv("STOCKVIA_DATA_DIR", dir);
  vi.stubEnv("STOCKVIA_SHOP_NAME", "Kedai Ah Hock");
  vi.stubEnv("TELEGRAM_BOT_TOKEN", "123:ABC");
  vi.stubEnv("TELEGRAM_BOT_USERNAME", "kedai_bot");
  vi.stubEnv("TELEGRAM_WEBHOOK_SECRET", SECRET);
  // The shop's Suppliers (the setup import adds them in real use).
  const { openShopDb } = await import("../packages/screens/shop");
  const db = await openShopDb(process.env);
  await db.as({ role: "owner", name: "Owner" }).query(`insert into suppliers (name, whatsapp) values ('Bake Mart KL', '60111000005'), ('Kedai Tepung', '60111000006')`);
  await db.close();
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

describe("POST /api/hooks/telegram in the real shop", () => {
  it("the Owner's link, the Supplier's tap and reply: bound, kept, shown, and a repeat changes nothing", async () => {
    await ownerSignedIn();
    const { appStore } = await import("./store");
    const owner = (await appStore()).owner();
    const bakeMart = (await owner.suppliers.list()).suppliers.find((s) => s.name === "Bake Mart KL")!;
    expect(bakeMart.telegram).toBe("not-tapped");

    const { makeSupplierLink, sendToSupplier } = await import("./owner/suppliers/actions");
    const made = await makeSupplierLink(null, form({ supplier: String(bakeMart.id) }));
    if (!made || !("link" in made)) throw new Error(`no link: ${JSON.stringify(made)}`);
    expect(made.link).toMatch(/^https:\/\/t\.me\/kedai_bot\?start=/);
    expect(made.whatsapp).toMatch(/^https:\/\/wa\.me\/60111000005\?text=/);

    const { POST } = await import("./api/hooks/telegram/route");
    const code = new URL(made.link).searchParams.get("start")!;
    expect((await POST(hook(message(9001, { text: `/start ${code}` })))).status).toBe(200);
    const reply = message(9002, { text: "Butter RM9.20, can send Thu." });
    expect((await POST(hook(reply))).status).toBe(200);
    expect((await POST(hook(reply))).status).toBe(200);

    const after = (await owner.suppliers.list()).suppliers.find((s) => s.id === bakeMart.id)!;
    expect(after).toMatchObject({ telegram: "connected", tappedBy: "Ah Seng" });
    const thread = await owner.suppliers.conversation(bakeMart.id);
    expect(thread.messages.map((m) => [m.direction, m.text?.slice(0, 20)])).toEqual([["out", "Connected. Kedai Ah "], ["in", "Butter RM9.20, can s"]]);

    // The Owner answers from the conversation: it goes out on Telegram.
    expect(await sendToSupplier(null, form({ supplier: String(bakeMart.id), text: "OK, 24 please." }))).toMatchObject({ status: "sent" });
    expect(telegramCalls.map((c) => [new URL(c.url).pathname, JSON.parse(c.body).text])).toEqual([
      ["/bot123:ABC/sendMessage", expect.stringContaining("Connected. Kedai Ah Hock")],
      ["/bot123:ABC/sendMessage", "OK, 24 please."],
    ]);
  });

  it("a photo the Supplier sent is kept and opens for the Owner only", async () => {
    await ownerSignedIn();
    const { appStore } = await import("./store");
    const owner = (await appStore()).owner();
    const id = (await owner.suppliers.list()).suppliers[0]!.id;
    const made = await owner.suppliers.makeLink(id);
    const { POST } = await import("./api/hooks/telegram/route");
    await POST(hook(message(9001, { text: `/start ${new URL(made.link).searchParams.get("start")}` })));
    await POST(hook(message(9002, { caption: "Delivery note", photo: [{ file_id: "AgAD-big", file_unique_id: "b", file_size: 4 }] })));
    const photo = (await owner.suppliers.conversation(id)).messages.at(-1)!.files[0]!;
    expect(photo).toMatchObject({ kind: "photo", kept: true });

    const { GET } = await import("./owner/suppliers/file/[file]/route");
    const opened = await GET(new Request("https://shop.example/x"), { params: Promise.resolve({ file: String(photo.id) }) });
    expect(opened.status).toBe(200);
    expect(opened.headers.get("content-type")).toBe("image/jpeg");
    expect(opened.headers.get("cache-control")).toBe("private, no-store");
    expect(new Uint8Array(await opened.arrayBuffer())).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]));

    jar.clear();
    expect((await GET(new Request("https://shop.example/x"), { params: Promise.resolve({ file: String(photo.id) }) })).status).toBe(401);
  });

  it("a wrong code binds nothing; the bot answers politely", async () => {
    await ownerSignedIn();
    const { POST } = await import("./api/hooks/telegram/route");
    expect((await POST(hook(message(9001, { text: "/start guessed-code" })))).status).toBe(200);
    expect(JSON.parse(telegramCalls[0]!.body).text).toBe("Sorry, that link does not work. Please ask Kedai Ah Hock to send you a new one.");
    const { appStore } = await import("./store");
    expect((await (await appStore()).owner().suppliers.list()).suppliers.map((s) => s.telegram)).toEqual(["not-tapped", "not-tapped"]);
  });

  it("refuses a wrong secret (401) and an oversized body (413), keeping nothing", async () => {
    const { POST } = await import("./api/hooks/telegram/route");
    expect((await POST(hook(message(9001, { text: "/start x" }), "guess"))).status).toBe(401);
    expect((await POST(hook(JSON.stringify(message(9002, { text: "x".repeat(300_000) }))))).status).toBe(413);
    expect(telegramCalls).toEqual([]);
  });

  it("is not there in the demo", async () => {
    vi.stubEnv("STOCKVIA_MODE", "demo");
    const { POST } = await import("./api/hooks/telegram/route");
    expect((await POST(hook(message(9001, { text: "/start x" })))).status).toBe(404);
  });
});
