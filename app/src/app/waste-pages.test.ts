// Ticket real-shop/20 (pic/stockvia-shop-9-trust-and-waste.png, 48–52): the Less waste screens render in shop mode
// on a shop store with the design's batches (butter 4 days out, cream 3 days, flour past its date), and the
// Owner's and Staff's taps go through. Staff's page shows dates and tasks, never how many or a price.
import type { ReactNode } from "react";
import { renderToReadableStream } from "react-dom/server";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { openShopStore, type ShopStore } from "../packages/screens/shop";
import { openDb, OWNER } from "../packages/screens/test-support";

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
vi.mock("./session", async (original) => ({
  ...(await original<typeof import("./session")>()),
  requireRole: async () => undefined,
  currentStaffName: async () => "Aina",
}));

const holder = globalThis as typeof globalThis & { stockviaShop?: Promise<ShopStore> };
let ids: Record<string, number> = {};

beforeAll(async () => {
  vi.stubEnv("STOCKVIA_MODE", "shop");
  vi.stubEnv("SESSION_SECRET", "s".repeat(32));
  vi.stubEnv("COOKIE_SECRET", "c".repeat(32));
  const db = await openDb();
  const o = db.as(OWNER);
  const [s] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp) values ('Supplier B', '60100000102') returning id`);
  const [d] = await o.query<{ id: number }>(`insert into deliveries (supplier_id, received_at, received_by) values ($1, '2026-11-13T10:00:00+08:00', 'Aina') returning id`, [s!.id]);
  for (const [name, price, cost, units, date] of [["Butter 250 g", 10.5, 7.6, 6, "2026-12-11"], ["Cream 1 L", 30, 12, 4, "2026-12-10"], ["Plain flour 1 kg", 4.2, 3.2, 2, "2026-12-06"]] as const) {
    const [i] = await o.query<{ id: number }>(`insert into ingredients (name, unit) values ($1, 'pcs') returning id`, [name]);
    const [p] = await o.query<{ id: number }>(`insert into products (name, category, price, stock_item_id, stock_started_on) values ($1, 'Baking', $2, $3, '2026-11-01') returning id`, [name, price, i!.id]);
    ids[name] = Number(p!.id);
    const [l] = await o.query<{ id: number }>(`insert into delivery_lines (delivery_id, ingredient_id, delivered_quantity, accepted_quantity, rejected_quantity, unit_price, expiry_date) values ($1, $2, $3, $3, 0, $4, $5) returning id`, [d!.id, i!.id, units, cost, date]);
    await o.query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at, delivery_line_id, expiry_date) values ($1, $2, 'received', '2026-11-13T10:00:00+08:00', $3, $4)`, [i!.id, units, l!.id, date]);
  }
  await o.query(`insert into forecast_runs (as_of, source) values ('2026-11-30', 'test')`);
  await o.query(`insert into forecast_lines (run_id, product_id, month, p50, retail_p50, safety_stock, order_up_to, service_level, why)
                 select r.id, p.id, '2026-12-01', case p.name when 'Butter 250 g' then 2.0 / 7 * 31 else 1.0 / 7 * 31 end, 0, 0, 0, 0.9, 'test'
                 from forecast_runs r, products p`);
  const store = await openShopStore({ db, now: () => new Date("2026-12-07T09:00:00+08:00"), env: { STOCKVIA_SHOP_NAME: "Bakeware Corner SS2" } });
  holder.stockviaShop = Promise.resolve(store);
});
afterAll(() => {
  holder.stockviaShop = undefined;
  vi.unstubAllEnvs();
});

async function render(page: () => Promise<unknown>): Promise<string> {
  const stream = await renderToReadableStream((await page()) as ReactNode, { onError: (error) => { throw error; } });
  await stream.allReady;
  return new Response(stream).text();
}
const form = (fields: Record<string, string | number>) => {
  const f = new FormData();
  for (const [k, v] of Object.entries(fields)) f.set(k, String(v));
  return f;
};

describe("Less waste in the shop (screens 48–52)", () => {
  it("48: butter is offered a clearance at RM 8.40; cream a donation; flour is past its date", async () => {
    const html = await render(async () => (await import("./owner/waste/page")).default({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Sell before it expires");
    expect(html).toContain("Butter 250 g · 6 left");
    expect(html).toContain("RM 8.40");
    expect(html).toContain("Clear all 6");
    expect(html).toContain("CLR-BUTTER");
    expect(html).toContain("Cream 1 L · 4 left");
    expect(html).toContain(`/owner/waste/donate/${ids["Cream 1 L"]}/2026-12-10`);
    expect(html).toContain("Past its date: Staff record it thrown away.");
  });

  it("Clear all, then Staff see the task without amounts; Done takes it off", async () => {
    const { clearBatch } = await import("./owner/waste/actions");
    await expect(clearBatch(form({ product: ids["Butter 250 g"]!, date: "2026-12-11" }))).rejects.toThrow("redirect /owner/waste?done=clear");
    const staff = await render(async () => (await import("./staff/page")).default({ searchParams: Promise.resolve({}) }));
    expect(staff).toContain("→ clearance basket");
    expect(staff).toContain("CLR-BUTTER");
    expect(staff).toContain("Pull Plain flour 1 kg");
    expect(staff).not.toContain("8.40");
    expect(staff).not.toContain("6 left");
    const id = /name="id" value="(\d+)"/.exec(staff)![1]!;
    const { wasteTaskDone } = await import("./staff/waste-actions");
    await wasteTaskDone(form({ id }));
    const after = await render(async () => (await import("./staff/page")).default({ searchParams: Promise.resolve({}) }));
    expect(after).not.toContain("→ clearance basket");
  });

  it("50 before the date: not over yet, so nothing is shown as fewer thrown (review r1 N-1)", async () => {
    const html = await render(async () => (await import("./owner/waste/batch/[product]/[date]/page")).default({ params: Promise.resolve({ product: String(ids["Butter 250 g"]), date: "2026-12-11" }) }));
    expect(html).toContain("Not over yet: the batch sells through");
    expect(html).not.toContain("Fewer thrown than expected<");
    expect(html).not.toContain("RM 38.00");
    expect(html).toContain('class="waste-split"');
  });

  it("48 on a desktop: the cards sit in a grid using the full width; the rail marks Today, where every Less waste screen is reached from", async () => {
    const html = await render(async () => (await import("./owner/waste/page")).default({ searchParams: Promise.resolve({}) }));
    expect(html).toContain('class="waste-grid"');
    expect(html.match(/<a [^>]*aria-current="page"[^>]*>/g)?.map((a) => /href="([^"]+)"/.exec(a)?.[1])).toEqual(["/owner"]);
    // Butter is on clearance now: no set, donation or second clearance is offered on top.
    expect(html).not.toContain("Clear all 6");
  });

  it("49: the food bank is added once, the message is prepared, Send opens WhatsApp with it", async () => {
    const page = async () => (await import("./owner/waste/donate/[product]/[date]/page")).default({ params: Promise.resolve({ product: String(ids["Cream 1 L"]), date: "2026-12-10" }), searchParams: Promise.resolve({}) });
    expect(await render(page)).toContain("Your food bank (added once)");
    const { saveFoodBank, sendDonation } = await import("./owner/waste/actions");
    await expect(saveFoodBank(form({ product: ids["Cream 1 L"]!, date: "2026-12-10", name: "Food Aid Foundation", whatsapp: "+60 12-345 6789", leadDays: 2 })))
      .rejects.toThrow(`redirect /owner/waste/donate/${ids["Cream 1 L"]}/2026-12-10`);
    const html = await render(page);
    expect(html).toContain("We can give 4 × Cream 1 L (about 4 kg), sealed, expires Thu 10 Dec. Pickup by Tue 8 Dec, 6 pm, or we drop it off. Can you take it?");
    await expect(sendDonation(form({ product: ids["Cream 1 L"]!, date: "2026-12-10" }))).rejects.toThrow("redirect https://wa.me/60123456789?text=");
    expect(await render(page)).toContain("When it is collected");
  });

  it("51: the Less waste card is on the Owner's home page, with the ESG export", async () => {
    const html = await render(async () => (await import("./owner/page")).default({ searchParams: Promise.resolve({}) }));
    expect(html).toContain("Less waste · 1–6 Dec");
    // The card's own styles load on the home page too (review r2 #2): its classes live in waste.css.
    const { readFileSync } = await import("node:fs");
    expect(readFileSync(new URL("./owner/page.tsx", import.meta.url), "utf8")).toContain('import "./waste/waste.css";');
    expect(html).toContain('class="waste-row waste-big"');
    expect(html).not.toContain("fewer thrown<");
    expect(html).toContain('href="/owner/waste/esg"');
    const csv = await (await (await import("./owner/waste/esg/route")).GET()).text();
    expect(csv.split("\n")[0]).toMatch(/^month,sold_on_clearance_units/);
    const month = await render(async () => (await import("./owner/waste/month/page")).default());
    expect(month).toContain("Each batch");
    expect(month).toContain('class="waste-split"');
  });
});
