// Review r2 I-2 at the store seam: the judges' copy shows the sample shop, and only with
// STOCKVIA_SAMPLE_ORDERS=1 does it take orders: pickup and the shop's own delivery, never online payment. Each
// such order is marked sample, and the switch to the shop's own data removes it with the rest.
import { describe, expect, it } from "vitest";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { sampleDataFor } from "../../sample-data/index.js";
import { DEFAULT_SEED, generateSampleShop } from "../../sample-shop/index.js";
import { openShopStore, sampleOrdersOn } from "../shop.js";

const sample = generateSampleShop({ seed: DEFAULT_SEED });
/** Mon 7 Dec 2026, 1:12 pm in Malaysia. */
const NOW = () => new Date("2026-12-07T05:12:00Z");

async function sampleShop(env: Record<string, string>) {
  const db = await openDb();
  const store = await openShopStore({ db, now: NOW, env });
  const setup = store.setup();
  await setup.suppliersSheet(sample.files["setup/suppliers.csv"]!);
  await setup.itemsSheet(sample.files["setup/items.csv"]!, "2026-12-05");
  await setup.openingStock(sample.files["setup/opening-stock.csv"]!, "2026-12-05");
  // Selling prices, as the POS product list gives them.
  await db.as(OWNER).query(`update products p set price = x.price from unnest($1::text[], $2::numeric[]) x(name, price) where p.name = x.name`,
    [sample.products.map((p) => p.name), sample.products.map((p) => p.price)]);
  return { db, store };
}

const orderable = async (store: Awaited<ReturnType<typeof sampleShop>>["store"]) => {
  const { products } = await store.online.front.catalogue();
  return products.filter((p) => p.orderable);
};
const count = async (db: Db, table: string) => Number((await db.as(OWNER).query<{ n: number }>(`select count(*)::int as n from ${table}`))[0]!.n);

describe("orders in the sample shop (STOCKVIA_SAMPLE_ORDERS)", () => {
  it("is on only for 1, true or yes", () => {
    expect([undefined, "", "0", "no", "false", "on?"].map((v) => sampleOrdersOn({ STOCKVIA_SAMPLE_ORDERS: v }))).toEqual([false, false, false, false, false, false]);
    expect(["1", "true", " YES "].map((v) => sampleOrdersOn({ STOCKVIA_SAMPLE_ORDERS: v }))).toEqual([true, true, true]);
  });

  it("without it the sample shop can be looked at, never ordered from, as before", async () => {
    const { store } = await sampleShop({});
    expect((await store.online.front.info()).hours).toEqual([]);
    const [item] = await orderable(store);
    expect(item).toBeDefined();
    await expect(store.online.front.place({ kind: "pickup", cart: { items: [{ productId: item!.id, quantity: 1 }], sets: [] }, name: "Juri", phone: "012-345 6789", device: "d", ip: "i" }))
      .rejects.toThrow("You can look around, but orders open once the shop's own data is in.");
  });

  it("with it: pickup and door orders go through, marked sample; online payment stays shut; the switch removes them", async () => {
    const { db, store } = await sampleShop({ STOCKVIA_SAMPLE_ORDERS: "1" });
    const front = store.online.front;
    // The sample shop opens with opening hours and a delivery area of its own.
    expect((await front.info()).hours).toHaveLength(7);
    const [a, b] = await orderable(store);
    const pickup = await front.place({ kind: "pickup", cart: { items: [{ productId: a!.id, quantity: 1 }], sets: [] }, name: "Juri Satu", phone: "012-345 6789", device: "d1", ip: "203.0.113.1" });
    expect(pickup.orderNumber).toMatch(/^SV-/);

    const options = await front.doorOptions("46400");
    expect(options).not.toBeNull();
    const slot = options!.slots[0]!;
    const door = await front.place({
      kind: "door", cart: { items: [{ productId: b!.id, quantity: 1 }], sets: [] }, name: "Juri Dua", phone: "012-345 6790", device: "d2", ip: "203.0.113.2",
      door: { postcode: "46400", address: "8, Jalan 17/29, Petaling Jaya", slotDate: slot.date, slotStarts: slot.starts },
    });
    expect(door.kind).toBe("door");

    await expect(store.online.checkout.placeAndPay({
      cart: { items: [{ productId: a!.id, quantity: 1 }], sets: [] }, name: "Juri Tiga", phone: "012-345 6791", quoteId: "x", postcode: "46400",
      address: "8, Jalan 17/29, Petaling Jaya", device: "d3", ip: "203.0.113.3", origin: "https://judges.example",
    })).rejects.toThrow("You can look around, but orders open once the shop's own data is in.");

    const orders = await db.as(OWNER).query<{ order_number: string; sample: boolean }>(`select order_number, sample from online_orders order by id`);
    expect(orders).toEqual([{ order_number: pickup.orderNumber, sample: true }, { order_number: door.orderNumber, sample: true }]);

    await sampleDataFor(db.as(OWNER)).remove();
    expect(await count(db, "online_orders")).toBe(0);
    expect(await count(db, "online_customers")).toBe(0);
    expect(await count(db, "online_order_lines")).toBe(0);
    await store.close();
  });

  it("an order of the shop's own is not marked sample", async () => {
    const db = await openDb();
    const store = await openShopStore({ db, now: NOW, env: { STOCKVIA_SAMPLE_ORDERS: "1" } });
    const o = db.as(OWNER);
    const [item] = await o.query<{ id: number }>(`insert into ingredients (name, unit) values ('Cake box 8in', 'pcs') returning id`);
    const [product] = await o.query<{ id: number }>(`insert into products (name, category, price, stock_item_id, stock_started_on) values ('Cake box 8in', 'Boxes', 3.9, $1, '2026-12-01') returning id`, [item!.id]);
    await o.query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at, expiry_date) values ($1, 50, 'received', '2026-12-05T20:00:00+08:00', '2027-12-31')`, [item!.id]);
    // The shop's own page has no hours until the Owner sets them: nothing is set up for it.
    expect((await store.online.front.info()).hours).toEqual([]);
    await store.online.owner().setHours([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "09:00", closes: "19:00" })));
    await store.online.front.place({ kind: "pickup", cart: { items: [{ productId: product!.id, quantity: 1 }], sets: [] }, name: "Aisyah", phone: "012-345 6789", device: "d", ip: "i" });
    expect(await o.query(`select sample from online_orders`)).toEqual([{ sample: false }]);
    await store.close();
  });
});
