// The retail API on the demo shop, checked against the frontend's own response schemas
// (src/retail/contracts.ts): every advertised read parses, and the main flows change the
// backend the way the screens say they do.
import { beforeAll, describe, expect, test } from "vitest";
import { openDb, OWNER } from "../../packages/db/index";
import { openBakery } from "../../packages/day/index";
import { DEMO_SHOP, seedDemoShop } from "../../packages/demo-shop/index";
import { mockVision } from "../../packages/vision/mock";
import { reads, sessionSchema, type Resource } from "../contracts";
import { ApiError, asApiError, command, exportReport, read, sessionFor, type Ctx, type Role } from "./api";
import type { ShopStore } from "./stores";

let template: Awaited<ReturnType<typeof openDb>>;

beforeAll(async () => {
  template = await openDb();
  await seedDemoShop(template);
}, 120_000);

async function shop(): Promise<ShopStore> {
  const db = await template.clone!();
  return { db, store: openBakery({ db, vision: mockVision({}), name: DEMO_SHOP.name }), today: DEMO_SHOP.today, runs: [], memo: new Map() };
}

const as = (s: ShopStore, role: Role): Ctx => ({ shop: s, role, visitor: "test" });

async function get<R extends Resource>(ctx: Ctx, resource: R, query: Record<string, string | number> = {}) {
  const raw = await read(ctx, resource, new URLSearchParams(Object.entries(query).map(([k, v]) => [k, String(v)])));
  const parsed = reads[resource].safeParse(raw);
  if (!parsed.success) throw new Error(`${resource} does not match the contract: ${parsed.error.message.slice(0, 600)}`);
  return parsed.data as never as import("../contracts").ReadResult<R>;
}

async function run(ctx: Ctx, name: string, body: object) {
  try {
    return await command(ctx, name, body as Record<string, unknown>);
  } catch (e) {
    throw asApiError(e);
  }
}

describe("every advertised read matches the frontend contract", () => {
  test("Owner: all sections", async () => {
    const owner = as(await shop(), "owner");
    expect(sessionSchema.safeParse(sessionFor(owner, "token")).success).toBe(true);
    const products = await get(owner, "products", { limit: 25 });
    expect(products.total).toBe(13);
    const flour = products.items.find((p) => p.name === "Wheat Flour")!;
    expect(flour).toMatchObject({ sku: "PAN-101", brand: "Pride of the West", unit: "pack", imageUrl: "/sample-products/wheat-flour.webp", costPrice: 3.4 });
    await get(owner, "product", { id: flour.id });
    await get(owner, "productOptions", { q: "sugar" });
    const inventory = await get(owner, "inventory", {});
    expect(inventory.items.length).toBe(13);
    expect(inventory.items.every((i) => i.value !== undefined)).toBe(true);
    const batches = await get(owner, "batches", {});
    expect(batches.items.some((b) => b.condition === "expired" && b.productName === "Whipping Cream")).toBe(true);
    expect((await get(owner, "movements", {})).items.length).toBeGreaterThan(0);
    const sales = await get(owner, "sales", { limit: 5 });
    expect(sales.items.length).toBe(5);
    await get(owner, "sale", { id: sales.items[0]!.id });
    await get(owner, "salesOverview", { days: 7 });
    await get(owner, "salesBreakdown", { kind: "products" });
    await get(owner, "salesBreakdown", { kind: "categories" });
    await get(owner, "integrations");
    await get(owner, "syncRuns");
    const suppliers = await get(owner, "suppliers", {});
    expect(suppliers.items.map((s) => s.name)).toContain("Harvest Trade Co.");
    await get(owner, "supplier", { id: suppliers.items[0]!.id });
    await get(owner, "supplierOptions", {});
    expect((await get(owner, "quotes", { productId: flour.id })).items.length).toBe(3);
    const orders = await get(owner, "orders", {});
    expect(orders.items.map((o) => o.status).sort()).toEqual(["Draft", "Ordered", "Received"]);
    await get(owner, "order", { id: orders.items[0]!.id });
    const dashboard = await get(owner, "dashboard", { days: 7 });
    expect(dashboard.salesToday).toBeGreaterThan(0);
    expect(dashboard.priorities.length).toBeGreaterThan(0);
    const forecast = await get(owner, "forecast", { horizon: 7 });
    expect(forecast.items.filter((f) => f.result.status === "ready").length).toBe(13);
    const basket = await get(owner, "basket", {});
    expect(basket.items.some((b) => b.antecedent[0] === "Wheat Flour" && b.consequent === "Unsalted Butter")).toBe(true);
    const risks = await get(owner, "risks", {});
    expect(risks.items.some((r) => r.riskCode === "expired")).toBe(true);
    await get(owner, "riskSummary");
    const reorder = await get(owner, "replenishment", {});
    expect(reorder.items.find((r) => r.productName === "Unsalted Butter")?.priority).toBe("urgent");
    const signals = await get(owner, "tradingSignals", {});
    expect(new Set(signals.items.map((s) => s.kind))).toEqual(new Set(["sell-out", "substitution", "decline"]));
    for (const kind of ["sales", "inventory", "purchasing"]) await get(owner, "reports", { kind });
    await get(owner, "roles");
    expect(await exportReport(owner, new URLSearchParams({ kind: "sales" }))).toMatch(/^id,label,quantity,value,status\n/);
  }, 60_000);

  test("Staff: catalog and stock without buying prices; Owner-only reads are refused", async () => {
    const staff = as(await shop(), "staff");
    expect(sessionFor(staff, "t").sections).toEqual(["products", "inventory", "settings"]);
    const products = await get(staff, "products", {});
    expect(products.items.every((p) => p.costPrice === undefined)).toBe(true);
    const inventory = await get(staff, "inventory", {});
    expect(inventory.items.every((i) => i.value === undefined)).toBe(true);
    await get(staff, "batches", {});
    for (const resource of ["dashboard", "sales", "movements", "orders", "quotes", "suppliers", "forecast", "replenishment"] as const) {
      await expect(read(staff, resource, new URLSearchParams())).rejects.toMatchObject({ status: 403 });
    }
  }, 60_000);
});

describe("flows", () => {
  test("compare quotes → draft order → confirm → order → receive in two parts → stock goes up", async () => {
    const owner = as(await shop(), "owner");
    const flour = (await get(owner, "products", { q: "Wheat Flour" })).items[0]!;
    const before = (await get(owner, "inventory", { q: "PAN-101" })).items[0]!.available;
    const comparison = await get(owner, "comparison", { productId: flour.id, quantity: 30 });
    // Harvest: 30 × 3.40 = 102.00, free delivery. Mill Direct: minimum 40 → 128 + 30. Coastline: 4 days, too late.
    expect(comparison.items[0]).toMatchObject({ supplierName: "Harvest Trade Co.", quantity: 30, total: 102 });
    expect(comparison.items.find((i) => i.supplierName === "Coastline Wholesale")?.risk).toMatch(/after it is needed/);
    const best = comparison.items.find((i) => i.quoteId === comparison.recommendedQuoteId)!;
    const draft = (await run(owner, "draftOrderFromQuote", { quoteId: best.quoteId, quoteVersion: best.quoteVersion, requestedQuantity: 30 })) as { id: string };
    let order = await get(owner, "order", { id: draft.id });
    expect(order).toMatchObject({ status: "Draft", total: 102, allowedActions: ["edit", "confirm", "cancel"] });
    await run(owner, "transitionOrder", { id: order.id, version: order.version, action: "confirm" });
    order = await get(owner, "order", { id: draft.id });
    await expect(run(owner, "transitionOrder", { id: order.id, version: "stale", action: "order" })).rejects.toMatchObject({ status: 409 });
    await run(owner, "transitionOrder", { id: order.id, version: order.version, action: "order", reason: "Sent on WhatsApp" });
    order = await get(owner, "order", { id: draft.id });
    expect((await get(owner, "inventory", { q: "PAN-101" })).items[0]!.incoming).toBe(30);
    await run(owner, "receiveOrder", { id: order.id, version: order.version, lines: [{ lineId: order.lines[0]!.id, quantity: 20, expiresOn: "2027-08-01" }] });
    order = await get(owner, "order", { id: draft.id });
    expect(order.status).toBe("Partially Received");
    await expect(run(owner, "receiveOrder", { id: order.id, version: order.version, lines: [{ lineId: order.lines[0]!.id, quantity: 11 }] })).rejects.toMatchObject({ status: 422 });
    await run(owner, "receiveOrder", { id: order.id, version: order.version, lines: [{ lineId: order.lines[0]!.id, quantity: 10 }] });
    order = await get(owner, "order", { id: draft.id });
    expect(order.status).toBe("Received");
    const after = (await get(owner, "inventory", { q: "PAN-101" })).items[0]!;
    expect(after.available).toBe(before + 30);
    expect(after.incoming).toBe(0);
    // The other open order from the same kind of delivery keeps its own status.
    expect((await get(owner, "orders", { status: "Ordered" })).items.length).toBe(1);
  }, 60_000);

  test("waste by Staff and corrections by the Owner move stock; Staff cannot add stock", async () => {
    const s = await shop();
    const owner = as(s, "owner");
    const staff = as(s, "staff");
    const cream = (await get(owner, "products", { q: "Whipping Cream" })).items[0]!;
    const expired = (await get(owner, "batches", { q: "Whipping Cream" })).items.find((b) => b.condition === "expired")!;
    const before = (await get(owner, "inventory", { q: "DAI-104" })).items[0]!.available;
    await run(staff, "adjustStock", { productId: cream.id, type: "expired", quantity: expired.quantity, note: "Back of the chiller", batchId: expired.id });
    expect((await get(owner, "inventory", { q: "DAI-104" })).items[0]!.available).toBe(before - expired.quantity);
    expect((await get(owner, "batches", { q: "Whipping Cream" })).items.some((b) => b.condition === "expired")).toBe(false);
    await expect(run(staff, "adjustStock", { productId: cream.id, type: "stock-in", quantity: 5, note: "" })).rejects.toMatchObject({ status: 403 });
    // Nothing but the expired lot was left (Monday's delivery is still on the open order).
    expect(before).toBe(expired.quantity);
    await expect(run(owner, "adjustStock", { productId: cream.id, type: "adjustment", quantity: -2, note: "Shelf count" })).rejects.toMatchObject({ status: 422 });
    const flour = (await get(owner, "products", { q: "Wheat Flour" })).items[0]!;
    await run(owner, "adjustStock", { productId: flour.id, type: "adjustment", quantity: -2, note: "Shelf count: two bags torn" });
    expect((await get(owner, "inventory", { q: "PAN-101" })).items[0]!.available).toBe(flour.available - 2);
    expect((await get(owner, "movements", { kind: "adjustment" })).items[0]).toMatchObject({ quantity: -2, note: "Shelf count: two bags torn" });
    await expect(run(owner, "adjustStock", { productId: cream.id, type: "damaged", quantity: 999, note: "" })).rejects.toMatchObject({ status: 422 });
  }, 60_000);

  test("a POS import takes sold units off stock once; the same file again changes nothing", async () => {
    const owner = as(await shop(), "owner");
    const before = (await get(owner, "inventory", { q: "PAN-107" })).items[0]!.available;
    const csv = `receipt_id,sold_at,product,quantity,unit_price\nT1,${DEMO_SHOP.today}T15:00:00+08:00,Fine Granulated Sugar,2,4.75\nT1,${DEMO_SHOP.today}T15:00:00+08:00,Mystery item,1,1.00\n`;
    await run(owner, "importSales", { csv, mode: "affect-inventory" });
    expect((await get(owner, "inventory", { q: "PAN-107" })).items[0]!.available).toBe(before - 2);
    await run(owner, "importSales", { csv, mode: "affect-inventory" });
    expect((await get(owner, "inventory", { q: "PAN-107" })).items[0]!.available).toBe(before - 2);
    const runs = await get(owner, "syncRuns", {});
    expect(runs.items[0]).toMatchObject({ duplicates: 1, unmapped: 1 });
    expect(runs.items[1]).toMatchObject({ imported: 1 });
  }, 60_000);

  test("catalog edits check the version; a typed cost price becomes the default Supplier's price", async () => {
    const owner = as(await shop(), "owner");
    const created = (await run(owner, "saveProduct", { name: "Piping Bags", sku: "TOL-120", barcode: "", brand: "Good Measure", category: "Housewares", unit: "pack", sellingPrice: 8.5, minimum: 5, active: true })) as { id: string };
    expect((await get(owner, "product", { id: created.id })).available).toBe(0);
    const butter = (await get(owner, "products", { q: "Unsalted Butter" })).items[0]!;
    await run(owner, "saveProduct", { ...butter, id: butter.id, version: butter.version, sellingPrice: 13.5, costPrice: 8.2 });
    expect(await get(owner, "product", { id: butter.id })).toMatchObject({ sellingPrice: 13.5, costPrice: 8.2 });
    await expect(run(owner, "saveProduct", { ...butter, id: butter.id, version: butter.version, sellingPrice: 14 })).rejects.toMatchObject({ status: 409 });
    await expect(run(owner, "saveProduct", { ...butter, id: undefined, version: undefined })).rejects.toMatchObject({ status: 409 });
  }, 60_000);

  test("negotiation drafts cite a cheaper quote, and never for a contract Supplier", async () => {
    const owner = as(await shop(), "owner");
    const flour = (await get(owner, "products", { q: "Wheat Flour" })).items[0]!;
    const quotes = (await get(owner, "quotes", { productId: flour.id })).items;
    const harvest = quotes.find((q) => q.supplierName === "Harvest Trade Co.")!;
    const draft = (await run(owner, "draftMessage", { kind: "negotiation", productId: flour.id, quantity: 30, quoteId: harvest.id })) as { text: string };
    expect(draft.text).toMatch(/3\.05/);
    const mill = quotes.find((q) => q.supplierName === "Mill Direct Supply")!;
    await expect(run(owner, "draftMessage", { kind: "negotiation", productId: flour.id, quantity: 30, quoteId: mill.id })).rejects.toMatchObject({ status: 422, message: expect.stringMatching(/contract/) });
  }, 60_000);

  test("purchase plans: priced from quotes per Supplier, repriced on request, approved into a confirmed order", async () => {
    const owner = as(await shop(), "owner");
    const plans = await get(owner, "purchasePlans", {});
    expect(plans.items.length).toBeGreaterThan(1);
    const dairy = plans.items.find((p) => p.lines.some((l) => l.productName === "Unsalted Butter"))!;
    expect(dairy.lines.every((l) => l.quoteState === "confirmed" && l.total !== undefined)).toBe(true);
    expect(dairy.total).toBe(Math.round(((dairy.subtotal ?? 0) + (dairy.delivery ?? 0) - (dairy.discount ?? 0)) * 100) / 100);
    const butter = dairy.lines.find((l) => l.productName === "Unsalted Butter")!;
    const preview = await get(owner, "purchasePlanPreview", { id: dairy.id, version: dairy.version, amounts: JSON.stringify([[butter.id, butter.quantity + 12]]) });
    expect(preview.version).not.toBe(dairy.version);
    expect(preview.lines.find((l) => l.id === butter.id)?.quantity).toBe(butter.quantity + 12);
    await expect(run(owner, "approvePurchasePlan", { id: dairy.id, version: "stale.x" })).rejects.toMatchObject({ status: 409 });
    const approved = (await run(owner, "approvePurchasePlan", { id: dairy.id, version: preview.version })) as { id: string };
    const order = await get(owner, "order", { id: approved.id });
    expect(order.status).toBe("Confirmed");
    expect(order.lines.find((l) => l.productName === "Unsalted Butter")?.ordered).toBe(butter.quantity + 12);
    // Now on order: the plan is no longer suggested.
    expect((await get(owner, "purchasePlans", {})).items.some((p) => p.id === dairy.id && p.lines.some((l) => l.productName === "Unsalted Butter"))).toBe(false);
  }, 60_000);

  test("commands outside the role are refused", async () => {
    const staff = as(await shop(), "staff");
    await expect(command(staff, "saveOrder", {})).rejects.toBeInstanceOf(ApiError);
    await expect(command(staff, "importSales", { csv: "x" })).rejects.toMatchObject({ status: 403 });
  });
});
