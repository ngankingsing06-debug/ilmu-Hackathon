// Ticket real-shop/11 at the store seam: the shop page's availability comes from the projected stock (the
// ledger less the forecast since the last sales import) less a buffer of one day's forecast; a new order
// reaches the Owner's phone as a push with no personal data; the Owner's home cards; the night clean-up.
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { addDays, openBakery } from "../../day/index.js";
import { OWNER, openDb } from "../../db/index.js";
import { memoryPushSender } from "../../push/memory.js";
import { mockVision } from "../../vision/mock.js";
import { openShopStore } from "../shop.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";

/** Mon 7 Dec 2026, 1:12 pm in Malaysia. Sales are imported up to Sat 5 Dec; cake boxes sell 5 a day, every day. */
async function shop(options: { boxes: number }) {
  let clock = new Date("2026-12-07T05:12:00Z");
  const db = await openDb();
  const o = db.as(OWNER);
  const bakery = openBakery({ db, vision: mockVision({}), retail: true });
  const add = async (name: string, category: string, price: number) =>
    bakery.catalog(OWNER).addProduct({ name, category, unit: "pcs", packSize: 1, sellingPrice: price, stockStartedOn: "2026-12-06" }); // linked from the day after its sales history
  const box = await add("Cake box 8in", "Boxes", 3.9);
  let csv = HEAD;
  for (let d = "2026-10-11"; d <= "2026-12-05"; d = addDays(d, 1)) csv += `BOX-${d},${d}T12:00:00+08:00,Cake box 8in,5,3.90\n`;
  await bakery.sales(OWNER).importPosCsv(csv);
  // Counted on Sat 5 Dec after closing.
  await bakery.stock(OWNER).record({ ingredientId: box.stockItemId, quantity: options.boxes, kind: "received", occurredAt: "2026-12-05T20:00:00+08:00", expiryDate: "2027-12-31" });
  // A product the shop does not manage (no stock item): it is never on the shop page.
  await o.query(`insert into products (name, category, price) values ('Gift wrap', 'Misc', 2.5)`);
  const [owner] = await o.query<{ id: number }>(`insert into users (name, role) values ('Mei', 'owner') returning id`);
  const [phone] = await o.query<{ id: number }>(`insert into devices (secret_hash, created_at) values ($1, now()) returning id`, [randomBytes(32).toString("hex")]);
  const sender = memoryPushSender();
  const store = await openShopStore({ db, now: () => clock, push: sender.sender, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner", VAPID_PUBLIC_KEY: "BPublicKeyForTheBrowser", STOCKVIA_SHOP_URL: "https://bakeware.example/" } });
  const keys = { p256dh: Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString("base64url"), auth: randomBytes(16).toString("base64url") };
  await store.alerts.subscribe({ userId: Number(owner!.id), deviceId: Number(phone!.id) }, { endpoint: "https://fcm.googleapis.com/fcm/send/mei", keys }, "en");
  const online = store.online.owner();
  await online.saveSettings({ businessName: "Bakeware Corner Sdn Bhd", registrationNumber: "201901000000", address: "12, Jalan SS 2/64, Petaling Jaya", phone: "03-0000 0000", lineLimit: 20, doorCallAbove: 150 });
  await online.setHours([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "09:00", closes: "19:00" })));
  let n = 0;
  const pickup = (quantity: number) => {
    n += 1;
    return store.online.front.place({ kind: "pickup", cart: { items: [{ productId: box.productId, quantity }], sets: [] }, name: "Aisyah Rahman", phone: `012-345 ${6000 + n}`, device: `d${n}`, ip: `203.0.113.${n}` });
  };
  return { db, store, sender, box, pickup, at: (time: string) => void (clock = new Date(time)) };
}

describe("availability on the shop page", () => {
  it("is the projected stock less one day's forecast: 20 counted, 2 days of sales since the import, 5 kept back", async () => {
    // 20 − 5 (Sun) − 5 (Mon, today) = 10 projected; one day's forecast (5) is the buffer: 5 can be sold online.
    const s = await shop({ boxes: 20 });
    const { products } = await s.store.online.front.catalogue();
    expect(products.map((p) => [p.name, p.price, p.band])).toEqual([["Cake box 8in", 3.9, "few"]]); // the unmanaged product is not listed
    // Unpaid holds take at most half of those 5 (rounded up): 3, not 4.
    await expect(s.pickup(4)).rejects.toThrow("We cannot hold that many of Cake box 8in online");
    await expect(s.pickup(3)).resolves.toMatchObject({ orderNumber: "SV-1041", total: 11.7 });
  });

  it("while the sample data is loaded the page shows products but takes no order: 'This is a sample shop'", async () => {
    const s = await shop({ boxes: 20 });
    await s.db.as(OWNER).query(`insert into suppliers (name, whatsapp) values ('SMP-Kedai Contoh', '60100000101')`);
    expect((await s.store.online.front.catalogue()).products.map((p) => p.name)).toEqual(["Cake box 8in"]);
    await expect(s.pickup(1)).rejects.toThrow("You can look around, but orders open once the shop's own data is in.");
    await expect(s.store.online.checkout.placeAndPay({
      cart: { items: [{ productId: s.box.productId, quantity: 1 }], sets: [] }, name: "Mei Ling", phone: "016-222 1188", quoteId: "x", postcode: "46400", address: "8, Jalan 17/29", device: "d9", ip: "198.51.100.9", origin: "https://bakeware.example",
    } as Parameters<typeof s.store.online.checkout.placeAndPay>[0])).rejects.toThrow("You can look around, but orders open once the shop's own data is in.");
    expect(await s.db.as(OWNER).query(`select 1 from online_orders`)).toEqual([]);
    // The switch to the shop's own data opens the page for orders.
    await s.store.setup().switchToOwnData();
    await expect(s.pickup(1)).resolves.toMatchObject({ orderNumber: "SV-1041" });
  });

  it("an item at its buffer cannot be ordered", async () => {
    // 15 − 10 = 5 projected, which is exactly the one-day buffer.
    const s = await shop({ boxes: 15 });
    expect((await s.store.online.front.catalogue()).products[0]).toMatchObject({ band: "out", orderable: false });
    await expect(s.pickup(1)).rejects.toThrow("Cake box 8in cannot be ordered online right now");
  });

  it("follows the ledger: a delivery booked in shows on the page without anyone refreshing it", async () => {
    const s = await shop({ boxes: 15 });
    expect((await s.store.online.front.catalogue()).products[0]!.band).toBe("out");
    await s.store.owner().today(); // any other use of the shop in between
    await openBakery({ db: s.db, vision: mockVision({}), retail: true }).stock(OWNER).record({ ingredientId: s.box.stockItemId, quantity: 40, kind: "received", occurredAt: "2026-12-07T12:00:00+08:00", expiryDate: "2027-12-31" });
    expect((await s.store.online.front.catalogue()).products[0]).toMatchObject({ band: "in_stock", orderable: true }); // 45 above the buffer
    // The next day one more day of forecast sales is taken off: 55 − 15 = 40, less 5.
    s.at("2026-12-08T02:00:00Z");
    const rows = await s.db.as(OWNER).query<{ projected: number; buffer: number }>(`select projected, buffer from web_availability`);
    await s.store.online.front.catalogue();
    expect(rows).toEqual([{ projected: 45, buffer: 5 }]);
    expect(await s.db.as(OWNER).query(`select projected, buffer from web_availability`)).toEqual([{ projected: 40, buffer: 5 }]);
  });
});

describe("a new order", () => {
  it("sends a push to the Owner's phone with the kind, number and item count, and nothing about the person", async () => {
    const s = await shop({ boxes: 40 });
    await s.pickup(3);
    expect(s.sender.calls.map((c) => [c.endpoint, c.message.title, c.message.body])).toEqual([["https://fcm.googleapis.com/fcm/send/mei", "New pickup order SV-1041", "3 items"]]);
    const sent = JSON.stringify(s.sender.calls);
    for (const personal of ["Aisyah", "Rahman", "0123456001", "60123456001", "012-345"]) expect(sent).not.toContain(personal);
    // A refused order sends nothing.
    await expect(s.pickup(21)).rejects.toThrow("at most 20");
    expect(s.sender.calls).toHaveLength(1);
  });

  it("is still placed when the push cannot be sent", async () => {
    const s = await shop({ boxes: 40 });
    s.sender.sender.send = async () => {
      throw new Error("push service down");
    };
    await expect(s.pickup(2)).resolves.toMatchObject({ orderNumber: "SV-1041" });
    expect((await s.store.online.staff("Farid").orders()).map((o) => o.orderNumber)).toEqual(["SV-1041"]);
  });

  it("tells the customer the order is ready when Staff set it aside, only if they turned alerts on (Q56)", async () => {
    const s = await shop({ boxes: 40 });
    const asked = await s.pickup(1);
    const quiet = await s.pickup(1);
    const keys = { p256dh: Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString("base64url"), auth: randomBytes(16).toString("base64url") };
    await s.store.online.front.alerts(asked.token, "on", { endpoint: "https://web.push.apple.com/aisyah", keys }, "en");
    // An address that is not a browser's push service is refused before it reaches the database.
    await expect(s.store.online.front.alerts(quiet.token, "on", { endpoint: "https://10.0.0.5/push", keys }, "en")).rejects.toThrow(/push service/);
    s.sender.calls.length = 0;
    await s.store.online.staff("Farid").act(asked.orderNumber, "set_aside");
    await s.store.online.staff("Farid").act(quiet.orderNumber, "set_aside");
    expect(s.sender.calls.map((c) => [c.endpoint, c.message.title])).toEqual([["https://web.push.apple.com/aisyah", "Order SV-1041 is ready"]]);
    // A push service that is down never fails Staff's tap.
    const third = await s.pickup(1);
    await s.store.online.front.alerts(third.token, "on", { endpoint: "https://web.push.apple.com/third", keys }, "en");
    s.sender.sender.send = async () => {
      throw new Error("push service down");
    };
    await expect(s.store.online.staff("Farid").act(third.orderNumber, "set_aside")).resolves.toMatchObject({ orderNumber: third.orderNumber });
  });
});

describe("no model in the customer's path", () => {
  it("the shop page, checkout, My order and the Staff tab never call the model (it would fail the order here)", async () => {
    const db = await openDb();
    const bakery = openBakery({ db, vision: mockVision({}), retail: true });
    const box = await bakery.catalog(OWNER).addProduct({ name: "Cake box 8in", category: "Boxes", unit: "pcs", packSize: 1, sellingPrice: 3.9, stockStartedOn: "2026-12-06" });
    await bakery.stock(OWNER).record({ ingredientId: box.stockItemId, quantity: 40, kind: "received", occurredAt: "2026-12-05T20:00:00+08:00", expiryDate: "2027-12-31" });
    let calls = 0;
    const model = { read: async () => { calls += 1; throw new Error("the model was called"); }, readScreenshot: async () => { calls += 1; throw new Error("the model was called"); } };
    const store = await openShopStore({ db, now: () => new Date("2026-12-07T05:12:00Z"), replyReader: model });
    await store.online.owner().setHours([1].map((weekday) => ({ weekday, opens: "09:00", closes: "19:00" })));
    const front = store.online.front;
    await front.info();
    await front.catalogue();
    await front.cartView({ items: [{ productId: box.productId, quantity: 2 }], sets: [] });
    await front.doorOptions("46400");
    const placed = await front.place({ kind: "pickup", cart: { items: [{ productId: box.productId, quantity: 2 }], sets: [] }, name: "Aisyah", phone: "012-345 6789", device: "d", ip: "i" });
    await front.order(placed.token);
    const staff = store.online.staff("Farid");
    await staff.orders();
    await staff.act(placed.orderNumber, "set_aside");
    await staff.act(placed.orderNumber, "hand_over", { tender: "cash", rungUp: true });
    await store.online.owner().home("en");
    expect(calls).toBe(0);
  });
});

describe("the Owner's home cards", () => {
  it("offer the share message once the page can take an order, and list an order nobody set aside for 30 minutes", async () => {
    const s = await shop({ boxes: 40 });
    const home = await s.store.online.owner().home("en");
    expect(home.share!.text).toBe("See what's in stock and reserve for pickup, paid at the counter:\nhttps://bakeware.example/shop");
    expect(home.share!.whatsapp).toBe(`https://wa.me/?text=${encodeURIComponent(home.share!.text)}`);
    expect(home.waiting).toEqual([]);
    await s.pickup(2);
    s.at("2026-12-07T05:41:00Z"); // 29 minutes later
    expect((await s.store.online.owner().home("en")).waiting).toEqual([]);
    s.at("2026-12-07T05:42:00Z");
    expect((await s.store.online.owner().home("en")).waiting).toEqual([{ orderNumber: "SV-1041", placedAt: "2026-12-07T05:12:00.000Z" }]);
    await s.store.online.staff("Farid").act("SV-1041", "set_aside");
    expect((await s.store.online.owner().home("en")).waiting).toEqual([]);
  });

  it("no share message while the shop has no opening hours", async () => {
    const s = await shop({ boxes: 40 });
    await s.store.online.owner().setHours([]);
    expect((await s.store.online.owner().home("en")).share).toBeNull();
  });
});

describe("the night clean-up", () => {
  it("closes holds that ended and deletes customer data 30 days after its order closed", async () => {
    const s = await shop({ boxes: 40 });
    await s.pickup(2);
    s.at("2026-12-07T18:00:00Z"); // 2 am
    expect(await s.store.online.night()).toEqual({ closed: 1, customersDeleted: 0 });
    s.at("2027-01-06T11:00:00Z"); // 30 days after 7 pm on 7 Dec
    expect(await s.store.online.night()).toEqual({ closed: 0, customersDeleted: 1 });
    expect(await s.db.as(OWNER).query(`select count(*)::int as n from online_customers`)).toEqual([{ n: 0 }]);
    expect(await s.db.as(OWNER).query(`select count(*)::int as n from online_order_lines`)).toEqual([{ n: 1 }]);
  });
});
