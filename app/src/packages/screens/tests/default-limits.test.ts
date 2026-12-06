// Build review round 1, gap 4 (spec story 23): limits default to the last known price + 10%, confirmed in one
// tap, so "Ask Suppliers for quotes" asks someone the evening the sample chats are imported; the Buy list
// prices from the chat prices too. At the shop store's seam, with the sample shop's own files.
import { describe, expect, test } from "vitest";
import { openBakery } from "../../day/index.js";
import { openDb, OWNER } from "../../db/index.js";
import { DEFAULT_SEED, generateSampleShop } from "../../sample-shop/index.js";
import { mockVision } from "../../vision/mock.js";
import { openShopStore } from "../shop.js";

const sample = generateSampleShop({ seed: DEFAULT_SEED });
/** The last 10 weeks of the sample's receipts (all the forecast reads): the whole file takes most of a test's time. */
const RECENT = sample.files["receipts/receipts-2026-05-01_to_2026-12-04.csv"]!
  .split(/\r?\n/).filter((line, i) => i === 0 || line.split(",")[1]! >= "2026-09-25").join("\n");

async function setUp() {
  const db = await openDb();
  const store = await openShopStore({ db, now: () => new Date("2026-12-05T21:00:00+08:00") });
  const setup = store.setup();
  await setup.suppliersSheet(sample.files["setup/suppliers.csv"]!);
  await setup.itemsSheet(sample.files["setup/items.csv"]!, "2026-12-05");
  await setup.openingStock(sample.files["setup/opening-stock.csv"]!, "2026-12-05");
  await openBakery({ db, vision: mockVision({}), retail: true }).sales(OWNER).importPosCsv(RECENT);
  const suppliers = await setup.chatSuppliers();
  for (const [file, text] of Object.entries(sample.files).filter(([f]) => f.startsWith("chats/"))) {
    const supplier = suppliers.find((s) => file.replace(/-/g, " ").includes(s.name.replace(/-/g, " ")))!;
    await setup.importChat({ supplierId: supplier.id, fileName: file.split("/").at(-1)!, bytes: new TextEncoder().encode(text) });
  }
  return { db, store };
}

describe("default limits: the last known price + 10%, confirmed in one tap", () => {
  test("after importing the sample chats, one tap confirms the defaults and the round asks the Suppliers", async () => {
    const { db, store } = await setUp();
    const p = store.owner().purchasing;
    const latest = new Map((await db.as(OWNER).query<{ id: number; price: string }>(
      `select distinct on (ingredient_id) ingredient_id as id, unit_price::text as price from supplier_prices order by ingredient_id, quoted_on desc, id desc`,
    )).map((r) => [Number(r.id), Number(r.price)]));
    expect(latest.size).toBeGreaterThan(0);

    const before = await p.limits();
    const priced = before.items.filter((i) => !i.contract && latest.has(i.ingredientId));
    expect(priced.length).toBeGreaterThan(0);
    for (const i of priced) {
      expect(i.maxUnitPrice).toBeNull();
      expect(i.lastPrice).toBe(latest.get(i.ingredientId));
      expect(Math.abs(i.suggested! - i.lastPrice! * 1.1)).toBeLessThanOrEqual(0.05);
    }
    // + 10%, to the nearest 10 sen: butter RM 11.60 → 12.76 → 12.80; the 25 kg sack RM 52.25 → 57.475 → 57.50.
    const at = (name: string) => before.items.find((i) => i.item === name)!;
    expect([at("SMP-Lembu Emas Unsalted butter 250 g").lastPrice, at("SMP-Lembu Emas Unsalted butter 250 g").suggested]).toEqual([11.6, 12.8]);
    expect([at("SMP-Bintang Gandum Plain flour 25 kg sack").lastPrice, at("SMP-Bintang Gandum Plain flour 25 kg sack").suggested]).toEqual([52.25, 57.5]);
    expect(before.unpriced).toEqual(before.items.filter((i) => !i.contract && !latest.has(i.ingredientId)).map((i) => i.item));

    const confirmed = await p.confirmSuggestedLimits();
    expect(confirmed).toEqual({ set: priced.length, unpriced: before.unpriced });
    const after = await p.limits();
    for (const i of priced) expect(after.items.find((x) => x.ingredientId === i.ingredientId)!.maxUnitPrice).toBe(i.suggested);
    // A limit the Owner typed is never replaced by Confirm all.
    expect(after.items.filter((i) => i.suggested !== null && i.maxUnitPrice === null)).toEqual([]);

    const asked = await store.negotiation().askForQuotes();
    expect(asked.asked.length).toBeGreaterThan(0);
  });

  test("a limit the Owner set stays; Confirm all fills only the empty ones", async () => {
    const { store } = await setUp();
    const p = store.owner().purchasing;
    const [first] = (await p.limits()).items.filter((i) => i.suggested !== null);
    await p.setItemLimit(first!.ingredientId, 99);
    await p.confirmSuggestedLimits();
    expect((await p.limits()).items.find((i) => i.ingredientId === first!.ingredientId)!.maxUnitPrice).toBe(99);
  });

  test("the Buy list prices items from the stored chat prices: no 'price unknown' where a price exists", async () => {
    const { db, store } = await setUp();
    const known = new Set((await db.as(OWNER).query<{ name: string }>(`select distinct i.name from supplier_prices p join ingredients i on i.id = p.ingredient_id`)).map((r) => r.name));
    const buy = await store.owner().whatToBuy();
    const lines = buy.orders.flatMap((o) => o.lines).filter((l) => known.has(l.ingredient));
    expect(lines.length).toBeGreaterThan(0);
    expect(lines.filter((l) => l.unitPrice === null).map((l) => l.ingredient)).toEqual([]);
    // The one item no chat prices (the jam tub) is named, and the rest still add up: not a bare "price unknown".
    expect(buy.total).toBeNull();
    expect(buy.unpriced).toEqual(["SMP-Mak Teh Pineapple jam 500 g tub"]);
    const goods = buy.orders.flatMap((o) => o.lines).reduce((n, l) => n + l.quantity * (l.unitPrice ?? 0), 0);
    expect(buy.pricedSoFar!).toBeGreaterThanOrEqual(Math.round(goods * 100) / 100 - 0.01);
  });
});
