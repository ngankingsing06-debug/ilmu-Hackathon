// Ticket real-shop/09 at the app: the POS computer's upload page posts through /api/upload with the token in a
// header (the link keeps it after `#`), gets only the counts back, is refused once the Owner switches the link
// off, and the Owner undoes the upload from the home page's line. Demo: the route does not exist.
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
  notFound: () => {
    throw new Error("not found");
  },
  unstable_rethrow: (e: unknown) => {
    if (e instanceof Error && e.message.startsWith("redirect ")) throw e;
  },
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("react", async (actual) => ({ ...(await actual<object>()), cache: <T>(fn: T) => fn }));

const form = (fields: Record<string, string | File>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const CSV = "receipt_id,sold_at,product,quantity,unit_price\nR1,2026-12-06T10:00:00+08:00,Glaze,1,6.00\nR2,2026-12-06T11:00:00+08:00,Glaze,-1,6.00\n";
const upload = (token: string, body: string | Uint8Array<ArrayBuffer>, method = "POST") =>
  new Request("https://shop.example/api/upload", { method, headers: { "x-upload-token": token, "content-type": "text/csv" }, body: method === "GET" ? undefined : body });

let dir = "";
beforeEach(() => {
  jar.clear();
  request.clear();
  request.set("x-real-ip", "203.0.113.7");
  request.set("user-agent", "Mozilla/5.0 (Linux; Android 14; Pixel 8)");
  vi.resetModules();
  dir = mkdtempSync(path.join(tmpdir(), "stockvia-upload-"));
  vi.stubEnv("STOCKVIA_MODE", "shop");
  vi.stubEnv("SESSION_SECRET", "s".repeat(32));
  vi.stubEnv("COOKIE_SECRET", "c".repeat(32));
  vi.stubEnv("STOCKVIA_DATA_DIR", dir);
});
afterEach(async () => {
  const { closeShopStore } = await import("./store");
  await closeShopStore();
  vi.unstubAllEnvs();
  rmSync(dir, { recursive: true, force: true });
});

async function ownerSignedIn() {
  const { setUpShopOwner } = await import("../packages/screens/team");
  const { password } = await setUpShopOwner(process.env, { phone: "012-888 4321", name: "Aisyah" });
  const { ownerSignIn, choosePassword } = await import("./sign-in/actions");
  await expect(ownerSignIn("", form({ phone: "012-888 4321", password }))).rejects.toThrow("redirect /sign-in/owner");
  await expect(choosePassword("", form({ password: "pandan-kaya-2026" }))).rejects.toThrow("redirect /owner");
}

describe("the upload-only link in the app", () => {
  it("the Owner makes a link; the POS computer uploads with no session and sees only the counts; Undo; switched off", async () => {
    await ownerSignedIn();
    const actions = await import("./owner/setup/actions");
    const made = await actions.makeUploadLink(null, form({ label: "POS computer" }));
    expect(made).toEqual({ token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/) });
    const token = (made as { token: string }).token;

    // The POS computer: no cookies at all.
    const owner = new Map(jar);
    jar.clear();
    const { GET, POST } = await import("./api/upload/route");
    expect((await GET(upload(token, "", "GET"))).status).toBe(204);
    expect((await GET(upload("x".repeat(43), "", "GET"))).status).toBe(403);
    const sent = await POST(upload(token, CSV));
    expect(sent.status).toBe(200);
    expect(sent.headers.get("cache-control")).toBe("no-store");
    expect(await sent.json()).toEqual({ ok: true, lines: 2, newReceipts: 2, salesTo: "2026-12-06", refunds: 1, newProducts: 1, skipped: 0 });
    expect((await POST(upload(token, new Uint8Array(4_000_001)))).status).toBe(413);

    // The Owner's home page lists it with Undo; Undo takes it back.
    for (const [k, v] of owner) jar.set(k, v);
    const { shopSetup } = await import("./store");
    const [line] = await (await shopSetup())!.imports();
    expect(line).toMatchObject({ source: "upload_link", lines: 2, canUndo: true });
    await actions.undoImport(line!.id);
    expect((await (await shopSetup())!.imports())[0]).toMatchObject({ undoneAt: expect.any(String), canUndo: false });

    const [link] = await (await shopSetup())!.links();
    await actions.revokeUploadLink(link!.id);
    jar.clear();
    const refused = await POST(upload(token, CSV));
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ ok: false, reason: "This link does not work any more. Ask the Owner for the new one." });
  });

  it("the Owner's setup actions refuse anyone else", async () => {
    const actions = await import("./owner/setup/actions");
    await expect(actions.makeUploadLink(null, form({ label: "x" }))).resolves.toEqual({ error: expect.any(String) });
    await expect(actions.undoImport(1)).rejects.toThrow(/redirect/);
  });

  it("does not exist in the demo", async () => {
    vi.stubEnv("STOCKVIA_MODE", "demo");
    const { GET, POST } = await import("./api/upload/route");
    expect((await GET(upload("x".repeat(43), "", "GET"))).status).toBe(404);
    expect((await POST(upload("x".repeat(43), CSV))).status).toBe(404);
  });

  it("the setup check and a chat export through the Owner's actions; the chat's file is not kept", async () => {
    await ownerSignedIn();
    const actions = await import("./owner/setup/actions");
    const checked = await actions.checkPosExport(null, form({ file: new File([CSV], "sales.csv", { type: "text/csv" }) }));
    expect(checked).toMatchObject({ check: { decimals: false, refunds: true, productsInPos: 1 } });
    const files: Record<string, string> = {
      suppliers: ["supplier,whatsapp,lead_days,order_cycle_days", "Jem Mak Teh,60100000106,3,7"].join(String.fromCharCode(10)),
      items: ["product,unit,pack_size,supplier,supplier_names,units_per_pack,needs_expiry,shelf_days", "Pineapple jam (per kg),kg,5,Jem Mak Teh,jem nanas,5,yes,60", "Lotus paste 500 g,pcs,24,Jem Mak Teh,pes teratai 500g,24,yes,45"].join(String.fromCharCode(10)),
      chat: ["[02/01/2026, 08:05:33] Kak Teh: Jem nanas 5kg sebekas RM64.90, atau RM14.30/kg kalau ambil bawah 5kg", "[02/01/2026, 08:06:10] Kak Teh: Pes teratai 500g sekotak 24 RM327.10", "[02/01/2026, 08:20:00] Owner: Terima kasih kak"].join(String.fromCharCode(10)),
    };
    const sheet = (kind: string, day = "") => actions.importSheet(null, form({ kind, day, file: new File([files[kind]!], "sheet.csv") }));
    expect(await sheet("suppliers")).toMatchObject({ values: { added: 1 } });
    expect(await sheet("items", "2026-12-05")).toMatchObject({ values: { linked: 2, supplierItems: 2 } });
    const { shopSetup } = await import("./store");
    const jam = (await (await shopSetup())!.chatSuppliers()).find((s) => s.name === "Jem Mak Teh")!;
    const read = await actions.importChatExport(null, form({ supplier: String(jam.id), file: new File([files.chat!], "WhatsApp Chat with Jem Mak Teh.txt") }));
    expect(read).toMatchObject({ reading: { prices: 3, matched: 3, held: 0, baselines: 2, you: "Owner" } });
  }, 60_000);
});
