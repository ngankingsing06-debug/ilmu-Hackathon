// Ticket real-shop/15, criteria 2 and 3: a kit from a fixed recipe (the stand-in library) maps to the shop's
// products in whole packs, is priced within the discount cap (ticket 10's rounding), follows the customer's
// unticks, and is not offered when any item is below its availability buffer. The catalogue below is copied
// from the sample shop's catalogue.csv (names and shelf prices), with its decoys: a dearer brand, a 1 kg block,
// a 25 kg sack, jam sold by weight, a larger mould, a 500 ml jar. Expected values are worked by hand.
import { describe, expect, test } from "vitest";
import { kitAvailability, kitPrice, planKit, recommendKits, type ShopItem } from "../index.js";
import { STAND_IN_RECIPES } from "../recipes.js";

let next = 1;
const item = (name: string, price: number, category = "x"): ShopItem => ({ id: next++, name, category, price });
const CATALOGUE: ShopItem[] = [
  item("SMP-Mawar Plain flour 1 kg", 3.3),
  item("SMP-Bintang Gandum Plain flour 1 kg", 3.0),
  item("SMP-Bintang Gandum Plain flour 25 kg sack", 63.8),
  item("SMP-Lembu Emas Unsalted butter 250 g", 13.0),
  item("SMP-Padang Hijau Unsalted butter 250 g", 14.6),
  item("SMP-Lembu Emas Salted butter 250 g", 13.0),
  item("SMP-Lembu Emas Unsalted butter block 1 kg", 47.8),
  item("SMP-Manis Jaya Icing sugar 1 kg", 5.4),
  item("SMP-Manis Jaya Icing sugar 500 g", 3.0),
  item("SMP-Awan Putih Full cream milk powder 500 g", 19.9),
  item("SMP-Mawar Corn flour 400 g", 3.6),
  item("SMP-Mak Teh Pineapple jam (weighed) per kg", 18.0),
  item("SMP-Mak Teh Pineapple jam 500 g tub", 10.9),
  item("SMP-Dapur Ayu Pineapple tart mould 1 pc", 7.9),
  item("SMP-Dapur Ayu Pineapple tart mould large 1 pc", 9.9),
  item("SMP-Ceria Cookie jar 500 ml", 3.5),
  item("SMP-Ceria Cookie jar 1 L", 4.9),
  item("SMP-Bintang Gandum Tapioca starch 500 g", 2.3),
  item("SMP-Bintang Gandum Tapioca starch 1 kg", 4.1),
  item("SMP-Kampung Manis Coconut milk UHT 1 L", 11.9),
  item("SMP-Dapur Ayu Kuih bangkit mould 1 pc", 6.9),
  item("SMP-Kebun Raya Roasted peanuts 500 g", 9.9),
  item("SMP-BND Kuih Bangkit Set (mould + tapioca 1 kg) set", 12.9, "Bundles"),
];
const id = (name: string) => CATALOGUE.find((p) => p.name === name)!.id;
const tarts = STAND_IN_RECIPES.find((r) => r.key === "pineapple-tarts")!;

describe("a 100-piece pineapple tart kit (team library recipe, 50 a batch → ×2)", () => {
  const plan = planKit(tarts, { batch: 100, catalogue: CATALOGUE });

  test("each ingredient maps to the cheapest product that covers it in whole packs", () => {
    expect(plan.lines.map((l) => [l.ingredient, l.product.name, l.packs])).toEqual([
      ["Plain flour", "SMP-Bintang Gandum Plain flour 1 kg", 1], // 500 g: one 1 kg pack, not the sack
      ["Unsalted butter", "SMP-Lembu Emas Unsalted butter 250 g", 2], // 340 g: 2 × 250 g (RM 26.00) beats the 1 kg block
      ["Icing sugar", "SMP-Manis Jaya Icing sugar 500 g", 1], // 50 g
      ["Milk powder", "SMP-Awan Putih Full cream milk powder 500 g", 1], // 30 g
      ["Corn flour", "SMP-Mawar Corn flour 400 g", 1], // 30 g
      ["Pineapple jam", "SMP-Mak Teh Pineapple jam 500 g tub", 2], // 800 g: 2 tubs; jam by weight is not a whole pack
      ["Pineapple tart mould", "SMP-Dapur Ayu Pineapple tart mould 1 pc", 1], // a tool: one per kit
      ["Cookie jar 1 L", "SMP-Ceria Cookie jar 1 L", 2], // one per 50 tarts
    ]);
    expect(plan.lines.find((l) => l.ingredient === "Unsalted butter")!.need).toEqual({ amount: 340, unit: "g" });
    expect(plan.alsoNeed).toEqual([{ name: "Egg yolks", amount: 4, unit: "pc" }]);
    expect(plan.total).toBe(95.0);
    expect(plan.soldShare).toBeCloseTo(8 / 9, 10);
  });

  test("priced at 5%: RM 95.00 → RM 90.30 (saving RM 4.70, within RM 4.75); unticking the butter → RM 65.60", () => {
    const lines = plan.lines.map((l) => ({ productId: l.product.id, packs: l.packs, unitPrice: l.product.price }));
    expect(kitPrice({ lines, discountPercent: 5 })).toEqual({ total: 95.0, price: 90.3, saving: 4.7 });
    // Without the 2 × RM 13.00 butter: RM 69.00 × 0.95 = 65.55 → rounded up to 65.60.
    expect(kitPrice({ lines, discountPercent: 5, without: [id("SMP-Lembu Emas Unsalted butter 250 g")] })).toEqual({ total: 69.0, price: 65.6, saving: 3.4 });
    // Unticking everything is not a kit.
    expect(() => kitPrice({ lines, discountPercent: 5, without: lines.map((l) => l.productId) })).toThrow(/at least one/);
  });

  test("the Owner's swap and removal change the lines and the total", () => {
    const custom = planKit(tarts, {
      batch: 100, catalogue: CATALOGUE,
      swaps: { "Unsalted butter": id("SMP-Padang Hijau Unsalted butter 250 g") },
      removed: ["Milk powder"],
    });
    expect(custom.lines.find((l) => l.ingredient === "Unsalted butter")).toMatchObject({ product: { name: "SMP-Padang Hijau Unsalted butter 250 g" }, packs: 2, how: "swapped" });
    expect(custom.lines.map((l) => l.ingredient)).not.toContain("Milk powder");
    expect(custom.removed).toEqual(["Milk powder"]);
    // 95.00 − 19.90 (milk powder) + 2 × 1.60 (dearer butter) = 78.30
    expect(custom.total).toBe(78.3);
  });

  test("a POS bundle is never a kit line, even when its name and price would win", () => {
    const withBundle = [...CATALOGUE, { id: 999, name: "SMP-BND Pineapple tart mould 1 pc (with jam)", category: "Bundles", price: 1.0 }];
    expect(planKit(tarts, { batch: 100, catalogue: withBundle }).lines.find((l) => l.ingredient === "Pineapple tart mould")!.product.name).toBe("SMP-Dapur Ayu Pineapple tart mould 1 pc");
  });

  test("a batch that needs more packs: 150 tarts = 510 g butter → 3 × 250 g; 1.2 kg jam → 3 tubs; 3 jars", () => {
    const big = planKit(tarts, { batch: 150, catalogue: CATALOGUE });
    const packs = Object.fromEntries(big.lines.map((l) => [l.ingredient, l.packs]));
    expect(packs).toMatchObject({ "Unsalted butter": 3, "Pineapple jam": 3, "Cookie jar 1 L": 3, "Pineapple tart mould": 1, "Plain flour": 1 });
  });
});

describe("availability: a kit is not offered when any item is below its availability buffer", () => {
  const plan = planKit(tarts, { batch: 100, catalogue: CATALOGUE });
  const plenty = plan.lines.map((l) => ({ productId: l.product.id, projected: 40, buffer: 4, held: 0 }));

  test("every item above its buffer by at least its packs: offered", () => {
    expect(kitAvailability(plan.lines, plenty)).toEqual({ offered: true, short: [] });
  });

  test("butter at 5 with a buffer of 4 (1 left, the kit needs 2): not offered, and butter is named", () => {
    const butter = id("SMP-Lembu Emas Unsalted butter 250 g");
    const rows = plenty.map((r) => (r.productId === butter ? { ...r, projected: 5 } : r));
    expect(kitAvailability(plan.lines, rows)).toEqual({ offered: false, short: [{ productId: butter, name: "SMP-Lembu Emas Unsalted butter 250 g" }] });
    // Exactly 2 above the buffer is enough; holds for other online orders count against it.
    expect(kitAvailability(plan.lines, plenty.map((r) => (r.productId === butter ? { ...r, projected: 6 } : r))).offered).toBe(true);
    expect(kitAvailability(plan.lines, plenty.map((r) => (r.productId === butter ? { ...r, projected: 6, held: 1 } : r))).offered).toBe(false);
  });

  test("an item with no availability figure at all is not offered", () => {
    expect(kitAvailability(plan.lines, plenty.slice(1)).offered).toBe(false);
  });
});

describe("recommending 3 kits for Chinese New Year from the library", () => {
  test("ranked in code by the share of lines the shop sells, then home-bakeability (popularity unknown)", () => {
    // Shares sold: tarts 8/9, kuih bangkit 5/6 (no eggs), peanut cookies 4/7 (no oil, salt, egg).
    const kits = recommendKits(STAND_IN_RECIPES, "cny", { catalogue: CATALOGUE });
    expect(kits.map((k) => k.plan.recipe)).toEqual(["pineapple-tarts", "kuih-bangkit", "peanut-cookies"]);
    expect(kits[1]!.plan.soldShare).toBeCloseTo(5 / 6, 10);
    expect(kits[2]!.plan.soldShare).toBeCloseTo(4 / 7, 10);
    // A recipe for another festival is not offered for CNY.
    expect(recommendKits(STAND_IN_RECIPES, "raya", { catalogue: CATALOGUE }).map((k) => k.plan.recipe)).not.toContain("kuih-bangkit");
  });

  test("a recipe the shop sells less than half of is not recommended", () => {
    const noTools = CATALOGUE.filter((p) => !/peanuts|jar|mould|icing|flour/i.test(p.name));
    expect(recommendKits(STAND_IN_RECIPES, "cny", { catalogue: noTools }).map((k) => k.plan.recipe)).not.toContain("peanut-cookies");
  });
});
