// Build review round 1, gap 7: the real shop's Owner never sees the demo's or the bakery's parts. The Owner's
// pages are rendered in shop mode on a shop store (PGlite, sample shop loaded, one order signed for) and fail on
// any demo string: the sample export button, the "play the morning" card, and the old order tracker.
import type { ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openShopStore, type ShopStore } from "../packages/screens/shop";
import { DEFAULT_SEED, generateSampleShop, openDb, OWNER } from "../packages/screens/test-support";

vi.mock("next/headers", () => ({
  cookies: async () => ({ get: () => undefined, set: () => undefined, delete: () => undefined }),
  headers: async () => new Headers(),
}));
vi.mock("next/navigation", () => ({
  redirect: (to: string) => { throw new Error(`redirect ${to}`); },
  notFound: () => { throw new Error("not found"); },
  unstable_rethrow: () => undefined,
  useRouter: () => ({ refresh: () => undefined, push: () => undefined }),
  usePathname: () => "/owner",
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("next/cache", () => ({ revalidatePath: () => undefined }));
vi.mock("./session", async (original) => ({ ...(await original<typeof import("./session")>()), requireRole: vi.fn(async () => undefined) }));

const DEMO_STRINGS = [
  "Use the starter shop's export",
  "The morning hasn't happened yet",
  "Play the staff's morning for me",
  "Do it myself as staff",
  "Supplier replied",
  "What did they say?",
  // The merged Stockvia dashboard keeps the sample export and the played morning under "Demo tools".
  "Demo tools",
  // The demo's Integrations tab (user 2026-12-07): its "Not connected" and "Requires configuration" were fixed
  // text, and the shop's POS lives under Connections and its imports on Today.
  "Integrations",
  // The demo's evening steps: in the shop, Quotes goes to Ready to order and Messages sends only Returns.
  "3 · Quotes",
  "4 · Messages",
  // The demo's count of order messages sent by hand tonight, under Orders' title: always 0 in the shop.
  "sent tonight · 0 skipped",
];

const sample = generateSampleShop({ seed: DEFAULT_SEED });
const holder = globalThis as typeof globalThis & { stockviaShop?: Promise<ShopStore> };

beforeAll(async () => {
  vi.stubEnv("STOCKVIA_MODE", "shop");
  vi.stubEnv("SESSION_SECRET", "s".repeat(32));
  vi.stubEnv("COOKIE_SECRET", "c".repeat(32));
  const db = await openDb();
  const store = await openShopStore({ db, now: () => new Date("2026-12-05T21:00:00+08:00"), env: { STOCKVIA_SHOP_NAME: "Bakeware Corner" } });
  const setup = store.setup();
  await setup.suppliersSheet(sample.files["setup/suppliers.csv"]!);
  await setup.itemsSheet(sample.files["setup/items.csv"]!, "2026-12-05");
  // An order that was sent and is still on its way: the old tracker would ask "What did they say?" about it.
  const o = db.as(OWNER);
  const [s] = await o.query<{ id: number }>(`select id from suppliers order by id limit 1`);
  const [i] = await o.query<{ id: number }>(`select id from ingredients order by id limit 1`);
  const [po] = await o.query<{ id: number }>(
    `insert into purchase_orders (supplier_id, deliver_on, needed_from, status, total, confirmed_at, sent_at) values ($1, '2026-12-08', '2026-12-08', 'sent', 120, now(), now()) returning id`,
    [s!.id],
  );
  await o.query(`insert into purchase_order_lines (order_id, ingredient_id, quantity, unit_price, explanation) values ($1, $2, 10, 12, 'agreed')`, [po!.id, i!.id]);
  holder.stockviaShop = Promise.resolve(store);
});
afterAll(() => {
  holder.stockviaShop = undefined;
  vi.unstubAllEnvs();
});

/** The page as the server streams it, with every async part resolved. */
async function render(page: () => Promise<unknown>): Promise<string> {
  const stream = await renderToReadableStream((await page()) as ReactNode, { onError: (error) => { throw error; } });
  await stream.allReady;
  return new Response(stream).text();
}

describe("the shop's Owner pages show no demo or bakery parts", () => {
  it.each([
    ["Today", async () => (await import("./owner/page")).default({ searchParams: Promise.resolve({}) })],
    ["Orders & returns", async () => (await import("./owner/orders/page")).default({ searchParams: Promise.resolve({}) })],
    ["Replenishment", async () => (await import("./owner/replenishment/page")).default({ searchParams: Promise.resolve({}) })],
    ["What to buy", async () => (await import("./owner/buy/page")).default()],
    ["Quote limits", async () => (await import("./owner/quotes/limits/page")).default()],
    ["Messages", async () => (await import("./owner/messages/page")).default()],
    ["Manage", async () => (await import("./owner/workspace/page")).default({ searchParams: Promise.resolve({}) })],
  ])("%s", async (_name, page) => {
    const html = await render(page);
    expect(html.length).toBeGreaterThan(500);
    for (const text of DEMO_STRINGS) expect(html, text).not.toContain(text.replace(/'/g, "&#x27;"));
  });
});

it("Orders shows purchases with the supplier, ordered quantity, ETA, transport and payment, and filters incoming orders", async () => {
  const { default: Orders } = await import("./owner/orders/page");
  const searchParams = Promise.resolve({ view: "suppliers", q: "PO-0001", status: "incoming" });
  const html = await render(() => Orders({ searchParams }));
  for (const text of ["PO-0001", "RM 120.00", "Expected delivery", "Pay after receiving", "Incoming deliveries", "Ordered items"]) {
    expect(html).toContain(text);
  }
  expect(html).toMatch(/Lalamove car|Supplier delivery/);
  expect(html).toContain('href="/owner/orders/1"');
  const empty = await render(() => Orders({ searchParams: Promise.resolve({ view: "suppliers", q: "PO-99999999" }) }));
  expect(empty).toContain("No orders match these filters.");
  expect(empty).not.toContain('href="/owner/orders/1"');
  const returns = await render(() => Orders({ searchParams: Promise.resolve({ view: "returns" }) }));
  expect(returns).toContain("Supplier returns");
  expect(returns).toContain("Customer refunds");
});

it("Catalog shows the brand above the product and its retail packaging once", async () => {
  const { default: Workspace } = await import("./owner/workspace/page");
  const html = (await render(() => Workspace({ searchParams: Promise.resolve({ view: "catalog" }) }))).replaceAll("<!-- -->", "");
  expect(html).toContain('<p class="caption catalog-brand">Bintang Gandum</p><h2 class="heading">Plain flour <span class="catalog-pack">· 25 kg sack</span></h2>');
  expect(html).toContain('<p class="caption catalog-brand">Ceria</p><h2 class="heading">Cake board round <span class="catalog-pack">· 8-inch</span></h2>');
});

it("plans a multi-page ILMU task and previews real restock changes before applying them", async () => {
  const { planWithIlmu, runIlmuStep, applyIlmuChange } = await import("./owner/ilmu-actions");
  vi.stubEnv("ILMU_API_KEY", "test-key");
  const model = vi.spyOn(globalThis, "fetch");
  const steps = [
    { action: "orders", view: "suppliers", status: "incoming" },
    { action: "order", number: "PO-0001" },
    { action: "catalog", query: "Ceria Cake board round 8-inch" },
    { action: "adjust_restock", query: "Ceria Cake board round 8-inch", delta: 2 },
    { action: "navigate", page: "buy" },
  ];
  for (const plan of [{ type: "task", steps }, { type: "task", steps: [{ action: "navigate", page: "javascript:alert(1)" }] }]) {
    model.mockResolvedValueOnce(Response.json({ choices: [{ message: { content: JSON.stringify(plan) } }] }));
  }
  const ask = (content: string) => planWithIlmu([{ role: "user", content }], "/owner");
  try {
    expect(await ask("Find incoming orders, open PO-0001, look up the cake board and add two packs tomorrow, then open Buy")).toEqual({ ok: true, plan: { say: "", steps, promised: false } });
    expect(await runIlmuStep(steps[0])).toMatchObject({ ok: true, href: expect.stringContaining("status=incoming"), message: expect.stringMatching(/^Matching orders: 1\nPO-\d+ · \S/) });
    expect(await runIlmuStep(steps[1])).toMatchObject({ ok: true, href: "/owner/orders/1" });
    expect(await runIlmuStep(steps[2])).toMatchObject({
      ok: true, href: expect.stringContaining("/owner/workspace?q="), message: expect.stringContaining("Cake board round 8-inch"),
    });
    const result = await runIlmuStep(steps[3]);
    expect(result).toMatchObject({ ok: true, href: expect.stringContaining("/owner/replenishment?focus="), proposal: { action: "restock", product: expect.stringContaining("Cake board round 8-inch") } });
    if (!result.ok || result.proposal?.action !== "restock") throw new Error("Expected a restock preview");
    const { proposal } = result;
    expect(proposal.planned).toBe(proposal.previous + 2);
    const store = (await holder.stockviaShop)!;
    expect((await store.owner().tomorrowPlan()).items.find((item) => item.product === proposal.product)?.planned).toBe(proposal.previous);
    expect(await applyIlmuChange(proposal)).toMatchObject({ ok: true, href: expect.stringContaining("/owner/replenishment") });
    expect(await applyIlmuChange(proposal)).toEqual({ ok: false, message: "The restock plan changed. Ask ILMU for a fresh preview." });
    expect((await store.owner().tomorrowPlan()).items.find((item) => item.product === proposal.product)?.planned).toBe(proposal.planned);
    expect(await runIlmuStep(steps[4])).toMatchObject({ ok: true, href: "/owner/buy" });
    expect(await runIlmuStep({ action: "order", number: "PO-99999" })).toMatchObject({ ok: false });
    expect(await ask("Open an unknown location")).toEqual({ ok: false, message: "ILMU could not answer. Try again." });
    vi.mocked((await import("./session")).requireRole).mockRejectedValueOnce(new Error("Owner required"));
    await expect(ask("Open Orders as staff")).rejects.toThrow("Owner required");
    // The plan, then the unreadable answer and one more ask with the reason (review 2026-12-08, D4); Staff never reaches ILMU.
    expect(model).toHaveBeenCalledTimes(3);
  } finally {
    model.mockRestore();
  }
});

// Build review round 3, important 3: the demo's purchasing path stood beside Ready to order, so the Owner could
// order twice. Its pages are gone (ticket 22), and Today and Buy point to Ready to order.
describe("the shop has one purchasing path: Ready to order", () => {
  it("Today points to Ready to order, never to Compare quotes", async () => {
    const html = await render(async () => (await import("./owner/page")).default({ searchParams: Promise.resolve({}) }));
    expect(html).not.toContain('href="/owner/quotes"');
    expect(html).not.toContain("Penang");
  });

  it("Messages lists Returns only, and an order draft cannot be marked sent", async () => {
    const html = await render(async () => (await import("./owner/messages/page")).default());
    expect(html).not.toContain("Purchase orders");
    const { markSent } = await import("./owner/actions");
    expect(await markSent("order:1")).toMatchObject({ ok: false });
  });
});

describe("the shop's Owner steps and old tabs", () => {
  // User 2026-12-07: "不要用 replenishment 改成 restock，字改成简单明白点" (the Buy page redrawn to their mockup).
  it("shows the shop's own evening steps in plain words: Restock, Buy, Review order", async () => {
    const html = (await render(async () => (await import("./owner/buy/page")).default())).replace(/<!-- -->/g, "");
    const steps = /<ol class="steps[^"]*"[^>]*>([\s\S]*?)<\/ol>/.exec(html)?.[1] ?? "";
    expect([...steps.matchAll(/class="step-label">([^<]+)</g)].map((m) => m[1])).toEqual(["Restock", "Buy", "Review order"]);
    expect(html).not.toMatch(/Replenish/);
  });

  it("the Buy page uses the plain words of the user's mockup", async () => {
    const html = (await render(async () => (await import("./owner/buy/page")).default())).replace(/<!-- -->/g, "");
    for (const words of ["Buy stock", "Get best prices", "Get quotes", "No orders without your approval.", "Monthly plan", "Next: Review order"]) expect(html).toContain(words);
    for (const old of [">What to buy<", "Let Stockvia get the prices", "Ask Suppliers for quotes", "Next · Ready to order"]) expect(html).not.toContain(old);
  });

  it("sends the old Integrations tab to the POS import on Today", async () => {
    const page = (await import("./owner/workspace/page")).default;
    await expect(page({ searchParams: Promise.resolve({ view: "integrations" }) })).rejects.toThrow("redirect /owner#pos");
  });
});
