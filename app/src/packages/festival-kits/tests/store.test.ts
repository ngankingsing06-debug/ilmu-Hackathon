// Ticket real-shop/15 through the database: the Owner publishes the 100-piece pineapple tart kit (price in
// code and checked by the table), the customer page offers it only while every item is above its buffer, a
// customer who unticks the butter pays RM 65.60 for the rest in a real order, ticket 16 reads the expected
// kit demand, and the Owner confirms a moon-sighted date once. Shop setup as ticket 11's tests do it.
import { describe, expect, test } from "vitest";
import { openBakery } from "../../day/index.js";
import { OWNER, STAFF, openDb } from "../../db/index.js";
import { ownerOnlineFor, shopFrontFor } from "../../customer-shop/index.js";
import { mockVision } from "../../vision/mock.js";
import { kitDemandFor } from "../demand.js";
import { kitFrontFor, shopKitPrice } from "../front.js";
import { festivalKitsFor, planKit } from "../index.js";
import { STAND_IN_RECIPES } from "../recipes.js";

const NOW = "2026-12-14T10:00:00+08:00"; // a Monday, CNY 2027 is 54 days away
const CNY = "2027-02-06";

async function shop() {
  const db = await openDb();
  const bakery = openBakery({ db, vision: mockVision({}), retail: true });
  const add = async (name: string, category: string, price: number) =>
    (await bakery.catalog(OWNER).addProduct({ name, category, unit: "pcs", packSize: 1, sellingPrice: price, stockStartedOn: "2026-12-01" })).productId;
  const ids = {
    flour: await add("SMP-Bintang Gandum Plain flour 1 kg", "Flour", 3.0),
    butter: await add("SMP-Lembu Emas Unsalted butter 250 g", "Butter and fats", 13.0),
    icing: await add("SMP-Manis Jaya Icing sugar 500 g", "Sugar", 3.0),
    milk: await add("SMP-Awan Putih Full cream milk powder 500 g", "Dairy and cream", 19.9),
    corn: await add("SMP-Mawar Corn flour 400 g", "Flour", 3.6),
    jam: await add("SMP-Mak Teh Pineapple jam 500 g tub", "Fillings and pastes", 10.9),
    mould: await add("SMP-Dapur Ayu Pineapple tart mould 1 pc", "Tools", 7.9),
    jar: await add("SMP-Ceria Cookie jar 1 L", "Festive packaging", 4.9),
  };
  const online = ownerOnlineFor(db.as(OWNER));
  await online.listManaged();
  await online.saveSettings({ businessName: "Bakeware Corner Sdn Bhd", registrationNumber: "201901000000", address: "12, Jalan SS 2/64, Petaling Jaya", phone: "03-0000 0000", lineLimit: 20, doorCallAbove: 150 });
  await online.setHours([1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "09:00", closes: "19:00" })));
  const stock = (over: Partial<Record<keyof typeof ids, number>> = {}) =>
    online.saveAvailability(Object.entries(ids).map(([k, productId]) => ({ productId, projected: over[k as keyof typeof ids] ?? 40, buffer: 4 })), { basis: `test-${JSON.stringify(over)}`, today: NOW.slice(0, 10), at: NOW });
  await stock();
  const kits = festivalKitsFor(db.as(OWNER));
  const plan = planKit(STAND_IN_RECIPES.find((r) => r.key === "pineapple-tarts")!, { batch: 100, catalogue: await kits.catalogue() });
  const publish = (over: { posKey?: string | null; discountPercent?: number; expectedKits?: number } = {}) => kits.publish({
    festival: "cny", festivalDay: CNY, plan, source: { kind: "team", url: null, label: "Stockvia team library" },
    discountPercent: over.discountPercent ?? 5, posKey: over.posKey === undefined ? "KIT-TART" : over.posKey, expectedKits: over.expectedKits ?? 20, at: NOW,
  });
  return { db, ids, kits, plan, publish, stock, front: kitFrontFor(db, { now: () => NOW }) };
}

describe("publishing a kit", () => {
  test("the 100-piece tart kit publishes at RM 90.30 (RM 95.00 at 5%), with its lines, also-need and source", async () => {
    const { publish, kits } = await shop();
    const kit = await publish();
    expect(kit).toMatchObject({ festival: "cny", festivalDay: CNY, title: "Pineapple tarts", batch: 100, itemsTotal: 95, price: 90.3, saving: 4.7, capPercent: 5, posKey: "KIT-TART", expectedKits: 20 });
    expect(kit.items.map((i) => [i.name, i.packs])).toEqual([
      ["SMP-Bintang Gandum Plain flour 1 kg", 1], ["SMP-Lembu Emas Unsalted butter 250 g", 2], ["SMP-Manis Jaya Icing sugar 500 g", 1],
      ["SMP-Awan Putih Full cream milk powder 500 g", 1], ["SMP-Mawar Corn flour 400 g", 1], ["SMP-Mak Teh Pineapple jam 500 g tub", 2],
      ["SMP-Dapur Ayu Pineapple tart mould 1 pc", 1], ["SMP-Ceria Cookie jar 1 L", 2],
    ]);
    expect(kit.alsoNeed).toEqual([{ name: "Egg yolks", amount: 4, unit: "pc" }]);
    expect(kit.source).toEqual({ kind: "team", url: null, label: "Stockvia team library" });
    expect(await kits.live()).toHaveLength(1);
  });

  test("above the Owner's limit, or with an item below its buffer, it is refused; Staff cannot publish", async () => {
    const { publish, stock, db, plan } = await shop();
    await expect(publish({ discountPercent: 6 })).rejects.toThrow(/above your limit/);
    await stock({ butter: 5 }); // 1 above the buffer of 4; the kit needs 2
    await expect(publish()).rejects.toThrow(/butter/);
    await expect(festivalKitsFor(db.as(STAFF)).publish({ festival: "cny", festivalDay: CNY, plan, source: { kind: "team", url: null, label: "x" }, discountPercent: 0, posKey: null, expectedKits: 0, at: NOW })).rejects.toThrow(/Only the Owner/);
  });

  test("the table itself refuses a saving above the discount", async () => {
    const { publish, db } = await shop();
    const kit = await publish();
    await expect(db.as(OWNER).query(`insert into festival_kits (festival, festival_day, title, recipe_key, source_kind, source_label, batch_size, batch_unit, discount_percent, cap_percent, items_total, price, expected_kits, published_by, published_at)
      values ('cny', '2027-02-06', 'x', 'x', 'team', 'x', 1, 'pieces', 5, 5, 95.00, 90.20, 0, 'Owner', now())`)).rejects.toThrow(/saving_within_discount/);
    expect(kit.price).toBe(90.3);
  });
});

describe("the customer page", () => {
  test("offers the kit with today's prices; unticking the butter gives RM 65.60", async () => {
    const { publish, front, ids } = await shop();
    await publish();
    const [kit] = await front.kits();
    expect(kit).toMatchObject({ title: "Pineapple tarts", total: 95, price: 90.3, saving: 4.7, atCounter: true });
    expect(JSON.stringify(kit)).not.toMatch(/projected|buffer|KIT-TART|Owner/);
    expect(shopKitPrice(kit!, [ids.butter])).toEqual({ total: 69, price: 65.6, saving: 3.4 });
  });

  test("not offered when any item is below its availability buffer, back when it is above again", async () => {
    const { publish, front, stock } = await shop();
    await publish();
    await stock({ jam: 5 }); // the kit needs 2 tubs above a buffer of 4
    expect(await front.kits()).toEqual([]);
    await stock({ jam: 6 });
    expect(await front.kits()).toHaveLength(1);
  });

  test("not offered after its festival's day 1 or once taken off", async () => {
    const { publish, db, kits } = await shop();
    const kit = await publish();
    expect(await kitFrontFor(db, { now: () => "2027-02-07T09:00:00+08:00" }).kits()).toEqual([]);
    await kits.unpublish(kit.id, NOW);
    expect(await kitFrontFor(db, { now: () => NOW }).kits()).toEqual([]);
  });

  test("an order with the kit less the butter is priced by the database: RM 65.60, saving RM 3.40, the items held", async () => {
    const { publish, db, ids } = await shop();
    const kit = await publish();
    const place = shopFrontFor(db, { now: () => NOW, codeSecret: "s" });
    const placed = await place.place({ kind: "pickup", cart: { items: [], sets: [], kits: [{ kitId: kit.id, quantity: 1, without: [ids.butter] }] }, name: "Aisyah", phone: "012-345 6001", device: "d1", ip: "203.0.113.1" });
    expect(placed.total).toBe(65.6);
    const [order] = await db.as(OWNER).query<{ items_total: string; saving: string; total: string }>(`select items_total, saving, total from online_orders where order_number = $1`, [placed.orderNumber]);
    expect(order).toEqual({ items_total: 65.6, saving: 3.4, total: 65.6 });
    const lines = await db.as(OWNER).query<{ product_id: number; quantity: number }>(`select l.product_id, l.quantity from online_order_lines l join online_orders o on o.id = l.order_id where o.order_number = $1 order by l.id`, [placed.orderNumber]);
    expect(lines.map((l) => [Number(l.product_id), l.quantity])).toEqual([[ids.flour, 1], [ids.icing, 1], [ids.milk, 1], [ids.corn, 1], [ids.jam, 2], [ids.mould, 1], [ids.jar, 2]]);
    const [held] = await db.as(OWNER).query<{ kit_id: number; price: string; items_total: string }>(`select kit_id, price, items_total from online_order_kits`);
    expect(held).toMatchObject({ price: 65.6, items_total: 69 });
  });

  test("a kit without a POS key cannot be reserved for pickup (online payment only)", async () => {
    const { publish, db } = await shop();
    const kit = await publish({ posKey: null });
    const place = shopFrontFor(db, { now: () => NOW, codeSecret: "s" });
    await expect(place.place({ kind: "pickup", cart: { items: [], sets: [], kits: [{ kitId: kit.id, quantity: 1, without: [] }] }, name: "A", phone: "012-345 6002", device: "d2", ip: "203.0.113.2" })).rejects.toThrow(/online payment/);
  });
});

describe("expected kit demand for ticket 16", () => {
  test("expected kits × packs, spread over CNY's 6 selling weeks before day 1; Staff get 0", async () => {
    const { publish, db, ids } = await shop();
    await publish({ expectedKits: 20 });
    const demand = kitDemandFor(db.as(OWNER));
    // Selling period 26 Dec 2026 – 5 Feb 2027 (42 days). Whole period: 20 kits × 2 tubs.
    expect(await demand.expectedKitDemand(ids.jam, { from: "2026-12-01", to: "2027-02-28" })).toBe(40);
    expect(await demand.expectedKitDemand(ids.jam, { from: "2026-12-26", to: "2027-02-05" })).toBe(40);
    // The last 21 days only: half.
    expect(await demand.expectedKitDemand(ids.jam, { from: "2027-01-16", to: "2027-02-05" })).toBe(20);
    expect(await demand.expectedKitDemand(ids.flour, { from: "2026-12-01", to: "2027-02-28" })).toBe(20);
    expect(await demand.expectedKitDemand(ids.jam, { from: "2027-03-01", to: "2027-03-31" })).toBe(0);
    expect(await kitDemandFor(db.as(STAFF)).expectedKitDemand(ids.jam, { from: "2026-12-01", to: "2027-02-28" })).toBe(0);
  });
});

describe("the Owner confirms a moon-sighted date once", () => {
  test("Raya 2027 moved a day is kept; a date outside its year is refused; Staff cannot", async () => {
    const { kits, db } = await shop();
    await kits.confirmDate({ festival: "raya", year: 2027, day1: "2027-03-11", at: NOW });
    expect(await kits.confirmations()).toEqual([{ festival: "raya", year: 2027, day1: "2027-03-11", by: "Owner", at: new Date(NOW).toISOString() }]);
    await expect(kits.confirmDate({ festival: "raya", year: 2027, day1: "2028-03-01", at: NOW })).rejects.toThrow(/in that year/);
    await expect(festivalKitsFor(db.as(STAFF)).confirmDate({ festival: "raya", year: 2027, day1: "2027-03-11", at: NOW })).rejects.toThrow(/Only the Owner/);
  });
});
