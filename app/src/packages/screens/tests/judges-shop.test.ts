// The judges' copy (deploy-checklist §2, build review round 2 important 2): the sample shop is loaded into the
// shop's own database through the Owner's setup steps, so it is a working shop, not just products and receipts:
// Suppliers, stock items, the opening count, sales and the Suppliers' chats. With STOCKVIA_SAMPLE_ORDERS=1 a
// customer sees the products and can reserve one; the Owner has a priced Buy list. A database with the shop's own
// data is refused.
import { describe, expect, it } from "vitest";
import { openDb, OWNER } from "../../db/index.js";
import { loadSampleShopForJudges } from "../shop-story.js";
import { openShopStore } from "../shop.js";

const NOW = () => new Date("2026-12-07T05:12:00Z");

describe("the sample shop loaded for the judges", () => {
  it("is a shop customers can order from and the Owner can buy for", { timeout: 180_000 }, async () => {
    const db = await openDb();
    const store = await openShopStore({ db, now: NOW, env: { STOCKVIA_SAMPLE_ORDERS: "1" } });
    const loaded = await loadSampleShopForJudges(store, db, { receipts: "recent" });
    expect(loaded).toMatchObject({ suppliers: 6, chats: 6 });
    expect(loaded.receipts).toBeGreaterThan(1000);

    const products = (await store.online.front.catalogue()).products;
    expect(products.filter((p) => p.orderable).length).toBeGreaterThan(10);
    // Each on its shelf, as the catalogue files it (review 2026-12-07 r1: every product sat on one "Other" shelf).
    expect(products.find((p) => p.name.includes("Round cake tin"))?.category).toBe("Tins and trays");
    expect(products.every((p) => p.category)).toBe(true);
    const item = products.find((p) => p.orderable)!;
    const placed = await store.online.front.place({ kind: "pickup", cart: { items: [{ productId: item.id, quantity: 1 }], sets: [] }, name: "Juri Satu", phone: "012-345 6789", device: "d1", ip: "203.0.113.1" });
    expect(placed.orderNumber).toMatch(/^SV-/);

    const buy = await store.owner().whatToBuy();
    expect(buy.orders.flatMap((o) => o.lines).length).toBeGreaterThan(5);
    expect(buy.unpriced).toEqual(["SMP-Mak Teh Pineapple jam 500 g tub"]);
    await store.close();
  });

  it("opens as a whole storefront when asked (load-judges; reviews 2026-12-07 r1, r2): kits, sets, the shop's name and address", { timeout: 240_000 }, async () => {
    const db = await openDb();
    const store = await openShopStore({ db, now: NOW, env: { STOCKVIA_SAMPLE_ORDERS: "1" } });
    const loaded = await loadSampleShopForJudges(store, db, { receipts: "recent", storefront: true });
    expect(loaded.kits).toBeGreaterThanOrEqual(2);

    // The customer page shows them, each complete, and one goes through as a pickup order.
    const kits = await store.kitFront.kits();
    expect(kits.length).toBe(loaded.kits);
    expect(new Set(kits.map((k) => k.festival)).size).toBeGreaterThanOrEqual(2);
    const kit = kits[0]!;
    const placed = await store.online.front.place({ kind: "pickup", cart: { items: [], sets: [], kits: [{ kitId: kit.id, quantity: 1, without: [] }] }, name: "Juri Dua", phone: "012-345 6780", device: "d2", ip: "203.0.113.2" });
    expect(placed.orderNumber).toMatch(/^SV-/);

    // "Often bought together" from the receipts, both items on the page; the shop named and placed, as a sample.
    const { sets } = await store.online.front.catalogue();
    expect(loaded.sets).toBeGreaterThanOrEqual(1);
    expect(sets.length).toBe(loaded.sets);
    const info = await store.online.front.info();
    expect(info.businessName).toMatch(/^SMP-/);
    expect(info.address).not.toBe("");
    await store.close();
  });

  it("has no kits unless asked: the week's story and simulate stay as they were", { timeout: 180_000 }, async () => {
    const db = await openDb();
    const store = await openShopStore({ db, now: NOW, env: { STOCKVIA_SAMPLE_ORDERS: "1" } });
    const loaded = await loadSampleShopForJudges(store, db, { receipts: "recent" });
    expect(loaded.kits).toBe(0);
    expect(loaded.sets).toBe(0);
    expect(await store.kitFront.kits()).toEqual([]);
    await store.close();
  });

  it("refuses a database that has the shop's own data", async () => {
    const db = await openDb();
    await db.as(OWNER).query(`insert into products (name, price) values ('Cake box 8in', 3.9)`);
    const store = await openShopStore({ db, now: NOW, env: {} });
    await expect(loadSampleShopForJudges(store, db, { receipts: "recent" })).rejects.toThrow(/own products/);
    await store.close();
  });
});
