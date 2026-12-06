// Ticket real-shop/15 at the store seam, with no search key (the stand-in): on 14 Dec 2026 CNY 2027 is inside
// the 8 weeks, the Owner sees 3 CNY kits from the team library, customises the pineapple tarts (100 pieces,
// dearer butter, no milk powder), publishes it, and the customer page, the shop's share message and the kit's
// own share message carry it. Stock: 40 of everything counted, no sales yet.
import { randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { openBakery } from "../../day/index.js";
import { OWNER, openDb } from "../../db/index.js";
import { memoryPushSender } from "../../push/memory.js";
import { mockVision } from "../../vision/mock.js";
import { openShopStore } from "../shop.js";

async function shop() {
  const db = await openDb();
  const bakery = openBakery({ db, vision: mockVision({}), retail: true });
  const ids: Record<string, number> = {};
  for (const [name, category, price] of [
    ["SMP-Bintang Gandum Plain flour 1 kg", "Flour", 3.0], ["SMP-Lembu Emas Unsalted butter 250 g", "Butter and fats", 13.0],
    ["SMP-Padang Hijau Unsalted butter 250 g", "Butter and fats", 14.6], ["SMP-Manis Jaya Icing sugar 500 g", "Sugar", 3.0],
    ["SMP-Awan Putih Full cream milk powder 500 g", "Dairy and cream", 19.9], ["SMP-Mawar Corn flour 400 g", "Flour", 3.6],
    ["SMP-Mak Teh Pineapple jam 500 g tub", "Fillings and pastes", 10.9], ["SMP-Dapur Ayu Pineapple tart mould 1 pc", "Tools", 7.9],
    ["SMP-Ceria Cookie jar 1 L", "Festive packaging", 4.9], ["SMP-Bintang Gandum Tapioca starch 500 g", "Flour", 2.3],
    ["SMP-Kampung Manis Coconut milk UHT 1 L", "Dairy and cream", 11.9], ["SMP-Dapur Ayu Kuih bangkit mould 1 pc", "Tools", 6.9],
    ["SMP-Kebun Raya Roasted peanuts 500 g", "Nuts and dried fruit", 9.9],
  ] as const) {
    const p = await bakery.catalog(OWNER).addProduct({ name, category, unit: "pcs", packSize: 1, sellingPrice: price, stockStartedOn: "2026-12-01" });
    await bakery.stock(OWNER).record({ ingredientId: p.stockItemId, quantity: 40, kind: "received", occurredAt: "2026-12-05T20:00:00+08:00", expiryDate: "2027-12-31" });
    ids[name] = p.productId;
  }
  const store = await openShopStore({ db, now: () => new Date("2026-12-14T02:00:00Z"), push: memoryPushSender().sender, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner", STOCKVIA_SHOP_URL: "https://bakeware.example/" } });
  const online = store.online.owner();
  await online.saveSettings({ businessName: "Bakeware Corner Sdn Bhd", registrationNumber: "201901000000", address: "12, Jalan SS 2/64, Petaling Jaya", phone: "03-0000 0000", lineLimit: 20, doorCallAbove: 150 });
  await online.setHours([0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "09:00", closes: "19:00" })));
  void randomBytes;
  return { db, store, ids };
}

describe("Festival Kits in the store (no search key: the team library)", () => {
  it("the alert, 3 CNY kits, a customised kit published, and the customer page, share and shelf link carry it", async () => {
    const { store, ids } = await shop();
    const kits = store.kits();
    const alerts = await kits.alerts();
    expect(alerts.map((a) => [a.id, a.daysLeft])).toEqual([["christmas-2026", 11], ["cny-2027", 54]]);

    const page = await kits.page({ festival: "cny-2027" });
    expect(page.festival).toMatchObject({ festival: "cny", day1: "2027-02-06" });
    expect(page.search.using).toBe("library");
    expect(page.suggestions.map((s) => s.recipe.key)).toEqual(["pineapple-tarts", "kuih-bangkit", "peanut-cookies"]);
    expect(page.suggestions[0]).toMatchObject({ price: { total: 66.2, price: 62.9 }, availability: { offered: true } });

    const draft = { recipe: "pineapple-tarts", batch: 100, swaps: { "Unsalted butter": ids["SMP-Padang Hijau Unsalted butter 250 g"]!, "Plain flour": ids["SMP-Bintang Gandum Plain flour 1 kg"]! }, removed: ["Milk powder"] };
    const custom = await kits.page({ festival: "cny-2027", draft });
    expect(custom.draft!.plan.total).toBe(78.3);
    // Choosing the product code picked anyway is not a swap.
    expect(custom.draft!.plan.lines.find((l) => l.ingredient === "Plain flour")!.how).toBe("matched");

    const kit = await kits.publish({ festival: "cny-2027", draft, discountPercent: 5, posKey: "KIT-TART", expectedKits: 15 });
    // 78.30 × 0.95 = 74.385 → RM 74.40, saving RM 3.90.
    expect(kit).toMatchObject({ festival: "cny", festivalDay: "2027-02-06", batch: 100, itemsTotal: 78.3, price: 74.4, saving: 3.9 });
    expect((await kits.alerts()).find((a) => a.id === "cny-2027")!.live).toBe(1);

    const shown = await store.kitFront.kits();
    expect(shown.map((k) => [k.id, k.title, k.price])).toEqual([[kit.id, "Pineapple tarts", 74.4]]);

    expect(kits.link(kit.id)).toBe(`https://bakeware.example/shop/kit/${kit.id}`);
    const share = kits.share(kit, "en");
    expect(share.text).toContain("RM 74.40 (save RM 3.90)");
    expect(share.text).toContain(`https://bakeware.example/shop/kit/${kit.id}`);
    expect(share.whatsapp).toMatch(/^https:\/\/wa\.me\/\?text=/);
    expect(kits.share(kit, "zh").text).toContain("农历新年");

    const home = await store.online.owner().home("en");
    expect(home.share?.text).toContain(`Festival kit: Pineapple tarts for 100, save RM 3.90; untick what you already have: https://bakeware.example/shop/kit/${kit.id}`);
  });

  it("publishing a kit for a festival that is not coming up, or above the limit, is refused", async () => {
    const { store } = await shop();
    const kits = store.kits();
    await expect(kits.publish({ festival: "cny-2026", draft: { recipe: "pineapple-tarts" }, discountPercent: 0, posKey: null, expectedKits: 0 })).rejects.toThrow(/not coming up/);
    await expect(kits.publish({ festival: "cny-2027", draft: { recipe: "pineapple-tarts" }, discountPercent: 10, posKey: null, expectedKits: 0 })).rejects.toThrow(/above your limit/);
    await expect(kits.publish({ festival: "cny-2027", draft: { recipe: "murukku" }, discountPercent: 0, posKey: null, expectedKits: 0 })).rejects.toThrow(/not offered for this festival/);
  });
});
