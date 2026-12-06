// Transport and payment routes and actions in the real shop (ticket real-shop/07). Lalamove and Billplz are
// "connected" with sandbox keys, but the global fetch is a recording stub: no test reaches either service.
// Webhooks are signed here with the documented recipes, as the services would sign them.
import { createHmac } from "node:crypto";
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

const LALAMOVE = { key: "pk_test_abc", secret: "sk_test_xyz" };
const BILLPLZ = { key: "billplz-api-key", signature: "billplz-x-signature", collection: "col-1" };
const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};

let calls: { url: string; body: string }[] = [];
const services = vi.fn(async (input: string | URL, init: RequestInit = {}) => {
  calls.push({ url: String(input), body: String(init.body ?? "") });
  if (String(input).includes("/v5/payment_orders")) return new Response(JSON.stringify({ id: "BPO-1", status: "processing" }), { status: 200 });
  return new Response(JSON.stringify({}), { status: 404 });
});

const lalamoveHook = (eventId: string, status: string, secret = LALAMOVE.secret) => {
  const data = { order: { orderId: "LLM-1", status } };
  const timestamp = "1765000000";
  const signature = createHmac("sha256", secret).update(`${timestamp}\r\nPOST\r\n/api/hooks/lalamove\r\n\r\n${JSON.stringify(data)}`).digest("hex");
  return new Request("https://shop.example/api/hooks/lalamove", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ apiKey: LALAMOVE.key, timestamp, signature, eventId, eventType: "ORDER_STATUS_CHANGED", data }),
  });
};
const billplzHook = (fields: { id: string; status: string; total: string }, key = BILLPLZ.signature) => {
  const body = { ...fields, bank_account_number: "514012345678", reference_id: "PO-0001", epoch: "1765000000" };
  const checksum = createHmac("sha512", key).update(`${body.id}${body.bank_account_number}${body.status}${body.total}${body.reference_id}${body.epoch}`).digest("hex");
  return new Request("https://shop.example/api/hooks/billplz", {
    method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ ...body, checksum }).toString(),
  });
};

let dir = "";
let orderId = 0;
let butter = 0;
beforeEach(async () => {
  jar.clear();
  request.clear();
  calls = [];
  request.set("x-real-ip", "203.0.113.7");
  request.set("user-agent", "Mozilla/5.0 (Linux; Android 14; Pixel 8)");
  vi.resetModules();
  vi.stubGlobal("fetch", services);
  dir = mkdtempSync(path.join(tmpdir(), "stockvia-orders-"));
  for (const [k, v] of Object.entries({
    STOCKVIA_MODE: "shop", SESSION_SECRET: "s".repeat(32), COOKIE_SECRET: "c".repeat(32), STOCKVIA_DATA_DIR: dir, STOCKVIA_SHOP_NAME: "Kedai Ah Hock",
    LALAMOVE_API_KEY: LALAMOVE.key, LALAMOVE_API_SECRET: LALAMOVE.secret,
    BILLPLZ_API_KEY: BILLPLZ.key, BILLPLZ_X_SIGNATURE_KEY: BILLPLZ.signature, BILLPLZ_PAYMENT_ORDER_COLLECTION_ID: BILLPLZ.collection, BILLPLZ_SANDBOX: "1",
    SUPPLIER_BANK_KEY: "k".repeat(40),
  })) vi.stubEnv(k, v);
  // An order the Owner said Yes to, with its Lalamove trip booked (the steps before are tested elsewhere).
  const { openShopDb } = await import("../packages/screens/shop");
  const db = await openShopDb(process.env);
  const o = db.as({ role: "owner", name: "Owner" });
  const [s] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp, delivers) values ('Bake Mart KL', '60111000005', false) returning id`);
  const [i] = await o.query<{ id: number }>(`insert into ingredients (name, unit, needs_expiry, usual_shelf_days) values ('Butter 250 g', 'pcs', true, 40) returning id`);
  butter = Number(i!.id);
  const [po] = await o.query<{ id: number }>(
    `insert into purchase_orders (supplier_id, needed_from, deliver_on, status, total, confirmed_at) values ($1, '2026-12-08', '2026-12-08', 'confirmed', 213.6, now()) returning id`,
    [s!.id],
  );
  orderId = Number(po!.id);
  await o.query(`insert into purchase_order_lines (order_id, ingredient_id, quantity, unit_price, explanation) values ($1, $2, 24, 8.9, 'agreed')`, [orderId, butter]);
  await o.query(`insert into order_transport (order_id, status, external_id, price, created_at, updated_at, booked_at) values ($1, 'booked', 'LLM-1', 38, now(), now(), now())`, [orderId]);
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

describe("POST /api/hooks/lalamove", () => {
  it("a signed status moves the trip once; a forged one is refused", async () => {
    const { POST } = await import("./api/hooks/lalamove/route");
    const { shopFulfilment } = await import("./store");
    expect((await POST(lalamoveHook("e1", "PICKED_UP", "not-the-secret"))).status).toBe(401);
    expect((await (await shopFulfilment())!.journey(orderId)).transport!.status).toBe("booked");
    expect((await POST(lalamoveHook("e1", "PICKED_UP"))).status).toBe(200);
    expect((await POST(lalamoveHook("e1", "PICKED_UP"))).status).toBe(200);
    expect((await POST(lalamoveHook("e2", "COMPLETED"))).status).toBe(200);
    expect((await (await shopFulfilment())!.journey(orderId)).transport!.status).toBe("delivered");
    expect(calls).toEqual([]);
  });

  it("answers 404 in the demo", async () => {
    vi.stubEnv("STOCKVIA_MODE", "demo");
    const { POST } = await import("./api/hooks/lalamove/route");
    expect((await POST(lalamoveHook("e1", "PICKED_UP"))).status).toBe(404);
    const billplz = await import("./api/hooks/billplz/route");
    expect((await billplz.POST(billplzHook({ id: "BPO-1", status: "completed", total: "21360" }))).status).toBe(404);
  });
});

describe("Arrived as ordered, then Billplz pays (actions and POST /api/hooks/billplz)", () => {
  it("bank details, booking-in, one Payment Order for what was accepted, the verified callback, and no second payment", async () => {
    await ownerSignedIn();
    const actions = await import("./owner/orders/[order]/actions");
    const { shopFulfilment } = await import("./store");
    const supplierId = (await (await shopFulfilment())!.journey(orderId)).supplierId;
    expect(await actions.saveBankAccount(null, form({ order: String(orderId), supplier: String(supplierId), bankCode: "MBBEMYKL", accountNumber: "5140-1234-5678", accountName: "Bake Mart KL Sdn Bhd" })))
      .toMatchObject({ done: "Bank details saved. Only the last 4 digits are shown." });

    const done = await actions.arrivedAsOrdered(null, form({ order: String(orderId), [`expiry-${butter}`]: new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10) }));
    expect(done).toEqual({ done: "Booked in. Billplz is paying RM {due}.", values: { due: "213.60" } });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://www.billplz-sandbox.com/api/v5/payment_orders");
    expect(Object.fromEntries(new URLSearchParams(calls[0]!.body))).toMatchObject({ bank_code: "MBBEMYKL", bank_account_number: "514012345678", total: "21360", payment_order_collection_id: "col-1" });
    expect(await actions.arrivedAsOrdered(null, form({ order: String(orderId) }))).toEqual({ done: "Already booked in: nothing changed." });
    expect(calls).toHaveLength(1);

    const { POST } = await import("./api/hooks/billplz/route");
    expect((await POST(billplzHook({ id: "BPO-1", status: "completed", total: "21360" }, "forged"))).status).toBe(401);
    expect((await POST(billplzHook({ id: "BPO-1", status: "completed", total: "21360" }))).status).toBe(200);
    expect((await POST(billplzHook({ id: "BPO-1", status: "completed", total: "21360" }))).status).toBe(200);
    const journey = await (await shopFulfilment())!.journey(orderId);
    expect(journey.payment).toMatchObject({ status: "paid", method: "billplz", amount: 213.6 });
    expect(journey.bankAccount).toEqual({ bankCode: "MBBEMYKL", accountName: "Bake Mart KL Sdn Bhd", last4: "5678" });
    expect(await actions.markPaid(null, form({ order: String(orderId) }))).toEqual({ error: expect.stringContaining("Already paid") });
  });
});
