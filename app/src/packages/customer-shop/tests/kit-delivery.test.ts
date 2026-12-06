// Tickets real-shop/12 × 15: a Festival Kit in the cart with online payment on. The delivery quote counts the kit's
// items (their weight and size, and a chilled item drops every courier), and the order goes through ticket 15's
// `place_online_order_with_kits`, so HitPay is asked for the kit's recomputed total plus the delivery.
import { describe, expect, test } from "vitest";
import { memoryConnections, MEMORY_WEBHOOK_SECRET } from "../../connections/memory.js";
import { openBakery } from "../../day/index.js";
import { OWNER, openDb } from "../../db/index.js";
import { festivalKitsFor, planKit } from "../../festival-kits/index.js";
import { STAND_IN_RECIPES } from "../../festival-kits/recipes.js";
import { mockVision } from "../../vision/mock.js";
import { onlineCheckoutFor, ownerOnlineFor, ownerPaymentsFor, shopFrontFor } from "../index.js";

const NOW = "2026-12-14T10:00:00+08:00"; // a Monday; CNY 2027 is 54 days away
const SHOP = { name: "Bakeware Corner", address: "12, Jalan SS 2/64, 47300 Petaling Jaya", postcode: "47300", lat: 3.1179, lng: 101.6215, phone: "+60300000000" };
const ADDRESS = "8, Jalan 17/29, Petaling Jaya";
const hook = (event: Record<string, unknown>) => ({ headers: new Headers({ "x-memory-secret": MEMORY_WEBHOOK_SECRET }), rawBody: JSON.stringify(event) });

/** Ticket 15's shop: the 100-piece pineapple tart kit published at RM 90.30 (RM 95.00 apart), online payment on. */
async function kitShop() {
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
  const owner = db.as(OWNER);
  const online = ownerOnlineFor(owner);
  await online.listManaged();
  // Milk powder is shelf-stable: the Owner unticks the "chilled" its category gave it, so only the butter is chilled.
  await owner.query(`update web_products set chilled = false where product_id = $1`, [ids.milk]);
  await online.saveSettings({ businessName: "Bakeware Corner Sdn Bhd", registrationNumber: "201901000000", address: SHOP.address, phone: "03-0000 0000", lineLimit: 20, doorCallAbove: 150 });
  await online.setHours([1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "09:00", closes: "19:00" })));
  await online.saveAvailability(Object.values(ids).map((productId) => ({ productId, projected: 40, buffer: 4 })), { basis: "kit-test", today: NOW.slice(0, 10), at: NOW });
  const kits = festivalKitsFor(owner);
  const plan = planKit(STAND_IN_RECIPES.find((r) => r.key === "pineapple-tarts")!, { batch: 100, catalogue: await kits.catalogue() });
  const kit = await kits.publish({ festival: "cny", festivalDay: "2027-02-06", plan, source: { kind: "team", url: null, label: "Stockvia team library" }, discountPercent: 5, posKey: null, expectedKits: 20, at: NOW });

  const ports = memoryConnections({ rates: [{ courier: "J&T Express", service: "J&T Express", serviceId: "jt", price: 7, currency: "MYR", duration: null }] });
  const now = () => NOW;
  const checkout = onlineCheckoutFor(db, { ports, now, codeSecret: "kit-code", shop: SHOP, currency: "MYR", sandbox: false });
  const payments = ownerPaymentsFor(owner, { payment: ports.payment, now, currency: "MYR" });
  const test = await payments.startTest("https://shop.example");
  await checkout.webhook(hook({ requestId: test.requestId, status: "completed", amount: 1, currency: "MYR", paymentId: "pay-test" }));
  await payments.setLive(true, "test");
  ports.calls.length = 0;
  return { db, owner, ids, kit, ports, checkout, front: shopFrontFor(db, { now, codeSecret: "kit-code" }) };
}

describe("a Festival Kit delivered and paid online", () => {
  test("butter unticked: couriers are quoted on the kit's weight, and HitPay is asked for the kit's RM 65.60 plus delivery", async () => {
    const s = await kitShop();
    const cart = { items: [], sets: [], kits: [{ kitId: s.kit.id, quantity: 1, without: [s.ids.butter] }] };
    const quoted = await s.checkout.quotes({ cart, postcode: "46400", address: null, device: "d1", ip: "198.51.100.1" });
    expect(quoted.kind).toBe("options");
    if (quoted.kind !== "options") throw new Error(quoted.reason);
    // 9 packs at 500 g (no weight set) = 4.5 kg: the 5 kg band; not chilled without the butter.
    expect(s.ports.calls.filter((c) => c.method === "rates").map((c) => c.args[0])).toEqual([{ fromPostcode: "47300", toPostcode: "46400", weightKg: 5 }]);
    expect(quoted.notes).toEqual([]);
    const jt = quoted.options.find((o) => o.service === "J&T Express")!;
    const { placed, requestId } = await s.checkout.placeAndPay({ cart, name: "Mei Ling", phone: "016-222 1188", quoteId: jt.key, postcode: "46400", address: ADDRESS, device: "d1", ip: "198.51.100.1", origin: "https://shop.example" });
    expect(placed.total).toBe(72.6); // 65.60 + 7.00
    expect(s.ports.calls.filter((c) => c.method === "createRequest").map((c) => (c.args[0] as { amount: number }).amount)).toEqual([72.6]);
    expect(await s.owner.query(`select k.price, k.items_total from online_order_kits k join online_orders o on o.id = k.order_id where o.order_number = $1`, [placed.orderNumber]))
      .toEqual([{ price: 65.6, items_total: 69 }]);
    expect(await s.checkout.webhook(hook({ requestId, status: "completed", amount: 72.6, currency: "MYR", paymentId: "pay-1", method: "duitnow" }))).toMatchObject({ outcome: "paid" });
    expect(await s.front.order(placed.token)).toMatchObject({ status: "paid", total: 72.6, saving: 3.4, deliveryFee: 7 });
  });

  test("butter ticked: a chilled kit gets no courier, only Lalamove with the chilled fee; HitPay is asked for RM 90.30 plus delivery", async () => {
    const s = await kitShop();
    const cart = { items: [], sets: [], kits: [{ kitId: s.kit.id, quantity: 1, without: [] }] };
    const quoted = await s.checkout.quotes({ cart, postcode: "46400", address: ADDRESS, device: "d1", ip: "198.51.100.1" });
    if (quoted.kind !== "options") throw new Error(quoted.reason);
    expect(s.ports.calls.filter((c) => c.method === "rates")).toEqual([]);
    expect(quoted.notes).toEqual(["chilled_no_courier"]);
    expect(quoted.options.map((o) => [o.kind, o.chilled, o.chilledFee])).toEqual([["lalamove", true, 2], ["lalamove", true, 2]]);
    // 11 packs = 5.5 kg, inside the motorcycle's 10 kg: motorcycle and car both quoted (memory Lalamove: RM 20, 5 km).
    const ride = quoted.options[0]!;
    const { placed } = await s.checkout.placeAndPay({ cart, name: "Mei Ling", phone: "016-222 1188", quoteId: ride.key, postcode: "46400", address: ADDRESS, device: "d1", ip: "198.51.100.1", origin: "https://shop.example" });
    expect(placed.total).toBe(112.3); // 90.30 + RM 20.00 Lalamove + RM 2.00 chilled
    expect(s.ports.calls.filter((c) => c.method === "createRequest").map((c) => (c.args[0] as { amount: number }).amount)).toEqual([112.3]);
  });

  test("a quote made without the butter cannot be used once the butter is back in the kit", async () => {
    const s = await kitShop();
    const without = { items: [], sets: [], kits: [{ kitId: s.kit.id, quantity: 1, without: [s.ids.butter] }] };
    const quoted = await s.checkout.quotes({ cart: without, postcode: "46400", address: null, device: "d1", ip: "198.51.100.1" });
    if (quoted.kind !== "options") throw new Error(quoted.reason);
    const withButter = { ...without, kits: [{ kitId: s.kit.id, quantity: 1, without: [] }] };
    await expect(s.checkout.placeAndPay({ cart: withButter, name: "Mei Ling", phone: "016-222 1188", quoteId: quoted.options[0]!.key, postcode: "46400", address: ADDRESS, device: "d1", ip: "198.51.100.1", origin: "https://shop.example" }))
      .rejects.toThrow(/cart changed/);
  });
});
