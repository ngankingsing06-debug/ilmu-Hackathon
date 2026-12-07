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

async function setUp(options: { chats?: boolean } = {}) {
  const db = await openDb();
  const store = await openShopStore({ db, now: () => new Date("2026-12-05T21:00:00+08:00") });
  const setup = store.setup();
  await setup.suppliersSheet(sample.files["setup/suppliers.csv"]!);
  await setup.itemsSheet(sample.files["setup/items.csv"]!, "2026-12-05");
  await setup.openingStock(sample.files["setup/opening-stock.csv"]!, "2026-12-05");
  await openBakery({ db, vision: mockVision({}), retail: true }).sales(OWNER).importPosCsv(RECENT);
  const importChats = async () => {
    const suppliers = await setup.chatSuppliers();
    for (const [file, text] of Object.entries(sample.files).filter(([f]) => f.startsWith("chats/"))) {
      const supplier = suppliers.find((s) => file.replace(/-/g, " ").includes(s.name.replace(/-/g, " ")))!;
      await setup.importChat({ supplierId: supplier.id, fileName: file.split("/").at(-1)!, bytes: new TextEncoder().encode(text) });
    }
  };
  if (options.chats !== false) await importChats();
  return { db, store, importChats };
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
    // + 10%, to the nearest 10 sen: butter RM 11.83 (RM 473.20 a carton of 40; RM 11.60 is only "if 5 ctn and above",
    // never the baseline: review r2 nit) → 13.013 → 13.00; the 25 kg sack RM 52.25 → 57.475 → 57.50.
    const at = (name: string) => before.items.find((i) => i.item === name)!;
    expect([at("SMP-Lembu Emas Unsalted butter 250 g").lastPrice, at("SMP-Lembu Emas Unsalted butter 250 g").suggested]).toEqual([11.83, 13]);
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
    // Items no chat prices are named, and the rest still add up: not a bare "price unknown". (Which items are
    // on tonight's list depends on the sample's sales, so the list is computed, not typed in.)
    const unpriced = buy.orders.flatMap((o) => o.lines).filter((l) => !known.has(l.ingredient)).map((l) => l.ingredient);
    expect([...(buy.unpriced ?? [])].sort()).toEqual([...unpriced].sort());
    expect(buy.total === null).toBe(unpriced.length > 0);
    const goods = buy.orders.flatMap((o) => o.lines).reduce((n, l) => n + l.quantity * (l.unitPrice ?? 0), 0);
    expect(buy.pricedSoFar!).toBeGreaterThanOrEqual(Math.round(goods * 100) / 100 - 0.01);
  });

  test("a Buy list opened before the chats were imported is priced after the import (review r2 I-4)", async () => {
    const { store, importChats } = await setUp({ chats: false });
    const before = await store.owner().whatToBuy();
    expect(before.orders.flatMap((o) => o.lines).length).toBeGreaterThan(0);
    expect(before.unpriced?.length).toBeGreaterThan(1);
    expect(before.pricedSoFar).toBe(0);

    await importChats();
    // The next page load (a new request: the Owner's memory comes from the database again).
    const after = await store.owner().whatToBuy();
    expect(after.unpriced?.length ?? 0).toBeLessThan(before.unpriced!.length);
    expect(after.pricedSoFar).toBeGreaterThan(0);
  });

  test("a limit saved and confirmed keeps the Buy list's prices and the Owner's edits (review r2 I-4)", async () => {
    const { store } = await setUp();
    const owner = store.owner();
    const first = await owner.whatToBuy();
    const line = first.orders.flatMap((o) => o.lines).find((l) => l.unitPrice !== null)!;
    await owner.setBuyQuantity(line.id, line.quantity + line.packSize);
    await store.owner().purchasing.confirmSuggestedLimits();
    const again = await store.owner().whatToBuy();
    expect(again.unpriced ?? []).toEqual(first.unpriced ?? []);
    expect(again.pricedSoFar).toBeGreaterThan(0);
    expect(again.orders.flatMap((o) => o.lines).find((l) => l.ingredient === line.ingredient)!.quantity).toBe(line.quantity + line.packSize);
  });

  test("stock that changes in place (the Owner keeps a held extra: decide_extra adds it to the received row) moves the Buy list", async () => {
    const { db, store } = await setUp();
    const first = await store.owner().whatToBuy();
    const line = first.orders.flatMap((o) => o.lines).find((l) => l.quantity > 0)!;
    // What decide_extra does on Keep: the received movement's quantity grows; no new row.
    await db.as(OWNER).query(
      `update stock_movements set quantity = quantity + 100000 where id = (select max(m.id) from stock_movements m join ingredients i on i.id = m.ingredient_id where i.name = $1)`,
      [line.ingredient],
    );
    const again = await store.owner().whatToBuy();
    expect(again.orders.flatMap((o) => o.lines).find((l) => l.ingredient === line.ingredient)).toBeUndefined();
  });
});
