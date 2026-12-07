// Ticket real-shop/11 at the app: the customer page's actions and routes with nobody signed in. The cart is a
// cookie of ids and quantities (a price planted in it is never read); the order's private token comes back
// once and opens My order only through the `x-order-token` header; the Owner at the counter works the order
// through the Staff actions; with `online_payment_live` off no courier, Lalamove or online-payment route
// answers; the night job cleans up. Demo: none of it exists.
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

const form = (fields: Record<string, string>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, v);
  return f;
};
const orderRequest = (token: string | null, init: { method?: string; body?: string; origin?: string; url?: string } = {}) =>
  new Request(init.url ?? "https://shop.example/api/shop/order", {
    method: init.method ?? "GET",
    headers: { ...(token ? { "x-order-token": token } : {}), ...(init.origin ? { origin: init.origin } : {}), "content-type": "application/json" },
    body: init.body,
  });

let dir = "";
let tin = 0;
beforeEach(() => {
  jar.clear();
  request.clear();
  request.set("x-real-ip", "203.0.113.7");
  vi.resetModules();
  dir = mkdtempSync(path.join(tmpdir(), "stockvia-shop-"));
  vi.stubEnv("STOCKVIA_MODE", "shop");
  vi.stubEnv("SESSION_SECRET", "s".repeat(32));
  vi.stubEnv("COOKIE_SECRET", "c".repeat(32));
  vi.stubEnv("CRON_SECRET", "k".repeat(32));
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

const sheet = (kind: string, csv: string, day: string) => {
  const f = form({ kind, day });
  f.set("file", new File([csv], `${kind}.csv`, { type: "text/csv" }));
  return f;
};
const malaysiaDay = (at: number) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date(at));

/**
 * Setup day through the app itself, as the Owner: a POS export with one product, the Suppliers and items
 * sheets (the tin becomes a managed item), today's opening count of 60, and the shop page's opening hours.
 * Returns the Owner's cookies; the browser is left with none (a customer's).
 */
async function shopSetUp(): Promise<Map<string, string>> {
  await ownerSignedIn();
  const setup = await import("./owner/setup/actions");
  const made = (await setup.makeUploadLink(null, form({ label: "POS computer" }))) as { token: string };
  const { POST } = await import("./api/upload/route");
  const sold = `${malaysiaDay(Date.now() - 2 * 86_400_000)}T10:00:00+08:00`;
  const uploaded = await POST(new Request("https://shop.example/api/upload", {
    method: "POST", headers: { "x-upload-token": made.token, "content-type": "text/csv" },
    body: ["receipt_id,sold_at,product,quantity,unit_price", `R1,${sold},8in round tin,1,24.90`, ""].join("\n"),
  }));
  expect(uploaded.status).toBe(200);
  const today = malaysiaDay(Date.now());
  const csv = (...lines: string[]) => [...lines, ""].join("\n");
  expect(await setup.importSheet(null, sheet("suppliers", csv("supplier,whatsapp,lead_days,order_cycle_days", "Kedai Bekal,60123456789,3,7"), today))).toMatchObject({ values: { added: 1 } });
  expect(await setup.importSheet(null, sheet("items", csv("product,unit,pack_size,supplier,units_per_pack,needs_expiry", "8in round tin,pcs,1,Kedai Bekal,1,no"), today))).toMatchObject({ values: { linked: 1 } });
  expect(await setup.importSheet(null, sheet("stock", csv("product,quantity", "8in round tin,60"), today))).toMatchObject({ values: { items: 1 } });
  const shop = await import("./owner/shop/actions");
  const hours = new FormData();
  for (let d = 0; d <= 6; d++) {
    hours.set(`opens-${d}`, "00:00");
    hours.set(`closes-${d}`, "23:59");
  }
  await expect(shop.saveShopHours(hours)).rejects.toThrow("redirect /owner/shop?saved=hours");
  const { shopOnline } = await import("./store");
  const [product] = (await (await shopOnline())!.front.catalogue()).products;
  expect(product).toMatchObject({ name: "8in round tin", price: 24.9, orderable: true });
  tin = product!.id;
  const owner = new Map(jar);
  jar.clear();
  return owner;
}

describe("the customer shop in the app", () => {
  it("a customer with no session fills a cart, reserves for pickup, and opens My order only with the token in the header", async () => {
    await shopSetUp();
    const actions = await import("./shop/actions");
    const { CART_COOKIE, SHOPPER_COOKIE } = await import("./shop/cart");
    await expect(actions.addToCart(form({ productId: String(tin), quantity: "2", back: "/shop" }))).rejects.toThrow("redirect /shop?added=1");
    expect(jar.get(CART_COOKIE)).toBe(JSON.stringify({ i: [[tin, 2]], s: [] }));
    await expect(actions.setCartQuantity(form({ kind: "item", id: String(tin), quantity: "3" }))).rejects.toThrow("redirect /shop/cart");
    // A tampered cookie: a price and a total next to the quantity. Only the id and the quantity survive.
    jar.set(CART_COOKIE, JSON.stringify({ i: [[tin, 3, 0.01]], s: [], total: 0.03, prices: { [tin]: 0.01 } }));

    const placed = await actions.placeOrder(null, form({ kind: "pickup", name: "Mei Ling Tan", phone: "016-222 1188", price: "0.01", total: "0.03" }));
    expect(placed).toEqual({ ok: true, token: expect.stringMatching(/^[A-Za-z0-9_-]{43}$/), orderNumber: "SV-1041" });
    const token = (placed as { token: string }).token;
    expect(jar.has(CART_COOKIE)).toBe(false); // the cart is emptied
    expect(jar.get(SHOPPER_COOKIE)).toMatch(/^[A-Za-z0-9_-]{32}$/);

    const route = await import("./api/shop/order/route");
    const answer = await route.GET(orderRequest(token));
    expect(answer.status).toBe(200);
    expect(answer.headers.get("cache-control")).toBe("no-store");
    const body = await answer.text();
    const order = JSON.parse(body) as { orderNumber: string; status: string; total: number; pickupCode: string };
    expect(order).toMatchObject({ orderNumber: "SV-1041", status: "awaiting_payment_at_pickup", total: 74.7 }); // 3 × 24.90, not 0.03
    expect(order.pickupCode).toMatch(/^[0-9]{4}$/);
    for (const personal of ["Mei Ling", "Tan", "0162221188", "60162221188"]) expect(body).not.toContain(personal);
    // No header, a wrong token, the token in the address instead of the header: no order.
    expect((await route.GET(orderRequest(null))).status).toBe(404);
    expect((await route.GET(orderRequest("x".repeat(43)))).status).toBe(404);
    expect((await route.GET(orderRequest(null, { url: `https://shop.example/api/shop/order?token=${token}` }))).status).toBe(404);

    // The same phone cannot stack a second pickup order; the answer is words, not an exception.
    await actions.addToCart(form({ productId: String(tin), quantity: "1" })).catch(() => undefined);
    expect(await actions.placeOrder(null, form({ kind: "pickup", name: "Mei Ling Tan", phone: "016-222 1188" }))).toEqual({ ok: false, error: "You already have an order waiting for pickup. Collect it or cancel it first." });

    // Cancel: only from this site's own page.
    expect((await route.POST(orderRequest(token, { method: "POST", body: JSON.stringify({ action: "cancel" }), origin: "https://evil.example" }))).status).toBe(403);
    expect((await route.POST(orderRequest(token, { method: "POST", body: JSON.stringify({ action: "refund" }), origin: "https://shop.example" }))).status).toBe(400);
    const cancelled = await route.POST(orderRequest(token, { method: "POST", body: JSON.stringify({ action: "cancel" }), origin: "https://shop.example" }));
    expect(cancelled.status).toBe(200);
    expect(await cancelled.json()).toMatchObject({ status: "cancelled", reason: "customer" });
    expect((await route.POST(orderRequest(token, { method: "POST", body: JSON.stringify({ action: "cancel" }), origin: "https://shop.example" }))).status).toBe(400);
  });

  it("the Owner at the counter sets the order aside and hands it over with the tender; without a session nothing can be tapped", async () => {
    // The Owner set the shop up and stays signed in on their own phone; a customer orders from another browser.
    const owner = await shopSetUp();
    const shop = await import("./shop/actions");
    await shop.addToCart(form({ productId: String(tin), quantity: "1" })).catch(() => undefined);
    const placed = (await shop.placeOrder(null, form({ kind: "pickup", name: "Mei Ling", phone: "016-222 1188" }))) as { token: string };
    const customer = new Map(jar);
    const staff = await import("./staff/online/actions");
    // The customer's browser (nobody signed in): sent to the entry screen, and the order is untouched.
    await expect(staff.staffOnlineAct(form({ order: "SV-1041", event: "set_aside" }))).rejects.toThrow(new RegExp("^redirect /$"));
    jar.clear();
    for (const [k, v] of owner) jar.set(k, v);
    await expect(staff.staffOnlineAct(form({ order: "SV-1041", event: "set_aside" }))).rejects.toThrow("redirect /staff/online/SV-1041");
    const orders = (await (await import("./store")).shopOnline()).owner();
    const query = { search: "mei ling", limit: 10, offset: 0, days: 1, status: "active" as const };
    expect(await orders.orderCounts()).toEqual({ total: 1, today: 1 });
    expect(await orders.orders(query)).toMatchObject([{
      orderNumber: "SV-1041", customerName: "Mei Ling", total: 24.9, kind: "pickup", setAside: true,
      status: "awaiting_payment_at_pickup", paid: false, lines: [{ name: "8in round tin", quantity: 1 }],
    }]);
    expect(await orders.orders({ ...query, search: "8in round tin", status: "closed" })).toEqual([]);
    // Handing over without the ring-up tick is refused with words on the order's page.
    await expect(staff.staffOnlineAct(form({ order: "SV-1041", event: "hand_over", tender: "cash" }))).rejects.toThrow(`redirect /staff/online/SV-1041?problem=${encodeURIComponent("Ring it up in the POS first, with how the customer paid")}`);
    await expect(staff.staffOnlineAct(form({ order: "SV-1041", event: "hand_over", tender: "duitnow_at_counter", rungUp: "true" }))).rejects.toThrow("redirect /staff/online?done=SV-1041");
    expect(await orders.orders({ ...query, search: "8in round tin", status: "closed" })).toMatchObject([
      { orderNumber: "SV-1041", status: "picked_up", paid: true, tender: "duitnow_at_counter" },
    ]);
    expect(await orders.orders(query)).toEqual([]);
    await expect(staff.staffOnlineAct(form({ order: "SV-1041; drop table", event: "set_aside" }))).rejects.toThrow("problem=");
    // The customer's page shows it collected, with the Owner's name on the timeline.
    jar.clear();
    for (const [k, v] of customer) jar.set(k, v);
    const route = await import("./api/shop/order/route");
    expect(await (await route.GET(orderRequest(placed.token))).json()).toMatchObject({ status: "picked_up", setAsideBy: "Aisyah" });
  });

  it("ILMU opens the customer's order and only marks it ready when the owner applies the change", async () => {
    const owner = await shopSetUp();
    const shop = await import("./shop/actions");
    await shop.addToCart(form({ productId: String(tin), quantity: "1" })).catch(() => undefined);
    expect(await shop.placeOrder(null, form({ kind: "pickup", name: "Mei Ling", phone: "016-222 1188" }))).toMatchObject({ ok: true, orderNumber: "SV-1041" });
    const { runIlmuStep, applyIlmuChange } = await import("./owner/ilmu-actions");
    const change = { action: "pickup_ready", number: "SV-1041" };
    await expect(applyIlmuChange(change)).rejects.toThrow("redirect /sign-in/owner");
    jar.clear();
    for (const [key, value] of owner) jar.set(key, value);
    expect(await runIlmuStep({ action: "order", number: change.number })).toMatchObject({ ok: true, href: expect.stringContaining("open=SV-1041"), message: expect.stringContaining("8in round tin") });
    expect(await runIlmuStep(change)).toMatchObject({ ok: true, proposal: change });
    const staff = (await (await import("./store")).shopOnline()).staff("Aisyah");
    expect(await staff.order(change.number)).toMatchObject({ setAsideAt: null });
    expect(await applyIlmuChange(change)).toMatchObject({ ok: true, href: expect.stringContaining("open=SV-1041") });
    const ready = await staff.order(change.number);
    expect(ready).toMatchObject({ setAsideAt: expect.any(String), setAsideBy: "Aisyah" });
    expect(await runIlmuStep(change)).not.toHaveProperty("proposal");
    expect(await applyIlmuChange(change)).toMatchObject({ ok: true });
    expect(await staff.order(change.number)).toMatchObject({ setAsideAt: ready?.setAsideAt });
  });

  it("with online payment off, no courier, Lalamove or online-payment route answers, and only pickup or the shop's delivery can be ordered", async () => {
    await shopSetUp();
    const quotes = await import("./api/shop/quotes/route");
    const pay = await import("./api/shop/pay/route");
    for (const handler of [quotes.GET, quotes.POST, pay.GET, pay.POST]) {
      const answer = await handler(new Request("https://shop.example/api/shop/pay", { method: "POST", body: JSON.stringify({ action: "check" }) }));
      expect(answer.status).toBe(404);
      expect(await answer.text()).toBe("");
    }
    const { shopOnline } = await import("./store");
    const front = (await shopOnline())!.front;
    expect((await front.info()).onlinePaymentLive).toBe(false);
    await expect(front.place({ kind: "delivery" as never, cart: { items: [{ productId: tin, quantity: 1 }], sets: [] }, name: "Bo", phone: "0123456789", device: "d", ip: "i" }))
      .rejects.toThrow("Online payment is not open yet");
    // No delivery area set: the door option does not exist for any postcode.
    expect(await front.doorOptions("46400")).toBeNull();
  });

  it("a shelf's + comes back to the shelf; a kit changed from the cart keeps its count, added again it is one more (pic/v3-customer)", async () => {
    await shopSetUp();
    const actions = await import("./shop/actions");
    const { CART_COOKIE } = await import("./shop/cart");
    await expect(actions.addToCart(form({ productId: String(tin), quantity: "1", back: "/shop/browse?shelf=Tins and trays" }))).rejects.toThrow("redirect /shop/browse?shelf=Tins+and+trays&added=1");
    jar.delete(CART_COOKIE);
    await expect(actions.addKitToCart(form({ kitId: "7" }))).rejects.toThrow("redirect /shop/cart");
    await expect(actions.addKitToCart(form({ kitId: "7" }))).rejects.toThrow("redirect /shop/cart");
    expect(jar.get(CART_COOKIE)).toBe(JSON.stringify({ i: [], s: [], k: [[7, 2, []]] }));
    await expect(actions.addKitToCart(form({ kitId: "7", without: "12", change: "1" }))).rejects.toThrow("redirect /shop/cart");
    expect(jar.get(CART_COOKIE)).toBe(JSON.stringify({ i: [], s: [], k: [[7, 2, [12]]] }));
    await expect(actions.addKitToCart(form({ kitId: "7", without: "12" }))).rejects.toThrow("redirect /shop/cart");
    expect(jar.get(CART_COOKIE)).toBe(JSON.stringify({ i: [], s: [], k: [[7, 3, [12]]] }));
  });

  it("the night job closes ended holds and deletes old customer data", async () => {
    await shopSetUp();
    const shop = await import("./shop/actions");
    await shop.addToCart(form({ productId: String(tin), quantity: "1" })).catch(() => undefined);
    await shop.placeOrder(null, form({ kind: "pickup", name: "Mei Ling", phone: "016-222 1188" }));
    const night = await import("./api/jobs/night/route");
    const answer = await night.GET(new Request("https://shop.example/api/jobs/night", { headers: { authorization: `Bearer ${"k".repeat(32)}` } }));
    expect(answer.status).toBe(200);
    expect((await answer.json()).online).toEqual({ closed: 0, customersDeleted: 0 });
    expect((await night.GET(new Request("https://shop.example/api/jobs/night"))).status).toBe(401);
  });
});
