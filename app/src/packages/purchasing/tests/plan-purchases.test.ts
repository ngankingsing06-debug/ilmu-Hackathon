import { describe, expect, test } from "vitest";
import { planPurchases, type PurchaseInput } from "../index.js";

type Ingredient = PurchaseInput["ingredients"][number];

/** An ingredient with nothing in stock, nothing on the way, no buffer, sold by the single unit. */
function ingredient(overrides: Partial<Ingredient> & { name: string }): Ingredient {
  return { unit: "kg", packSize: 1, buffer: 0, usable: 0, incoming: 0, supplier: null, unitPrice: null, ...overrides };
}

describe("purchase suggestions (S9, proposal 7 ⑦)", () => {
  test("flour worked example: need 38 kg + buffer 5 − 12 in stock − 0 on the way = 31 kg, ordered as 2 × 25 kg", () => {
    const { lines } = planPurchases({
      production: [
        { product: "Kaya roll", quantity: 200 },
        { product: "Sourdough loaf", quantity: 30 },
        { product: "Butter bun", quantity: 60 },
      ],
      recipes: [
        { product: "Kaya roll", ingredient: "Flour", quantityPerUnit: 0.1 },
        { product: "Sourdough loaf", ingredient: "Flour", quantityPerUnit: 0.5 },
        { product: "Butter bun", ingredient: "Flour", quantityPerUnit: 0.05 },
      ],
      ingredients: [
        ingredient({ name: "Flour", packSize: 25, buffer: 5, usable: 12, incoming: 0, supplier: "Tepung Jaya", unitPrice: 3.2 }),
      ],
    });

    // need: 200 × 0.1 + 30 × 0.5 + 60 × 0.05 = 20 + 15 + 3 = 38 kg
    // shortfall: 38 + 5 − 12 − 0 = 31 kg
    // packs: 31 ÷ 25 = 1.24 → 2 bags; order quantity: 2 × 25 = 50 kg
    // line total: 50 kg × RM 3.20 = RM 160.00
    expect(lines).toEqual([
      {
        ingredient: "Flour",
        unit: "kg",
        need: 38,
        buffer: 5,
        usable: 12,
        incoming: 0,
        shortfall: 31,
        packs: 2,
        orderQuantity: 50,
        supplier: "Tepung Jaya",
        unitPrice: 3.2,
        lineTotal: 160,
        explanation: "Need 38 kg + buffer 5 kg − 12 kg in stock − 0 kg on the way = 31 kg → 2 × 25 kg",
      },
    ]);
  });

  test("enough stock means no line for that ingredient", () => {
    const { lines } = planPurchases({
      production: [{ product: "Kaya roll", quantity: 200 }],
      recipes: [{ product: "Kaya roll", ingredient: "Sugar", quantityPerUnit: 0.02 }],
      ingredients: [ingredient({ name: "Sugar", packSize: 10, buffer: 2, usable: 10 })],
    });

    // need 200 × 0.02 = 4 kg; 4 + 2 − 10 − 0 = −4 kg → nothing to order
    expect(lines).toEqual([]);
  });

  test("stock that exactly covers need plus buffer orders nothing", () => {
    const { lines } = planPurchases({
      production: [{ product: "Kaya roll", quantity: 200 }],
      recipes: [{ product: "Kaya roll", ingredient: "Sugar", quantityPerUnit: 0.02 }],
      ingredients: [ingredient({ name: "Sugar", packSize: 10, buffer: 2, usable: 6 })],
    });

    // need 200 × 0.02 = 4 kg; 4 + 2 − 6 − 0 = 0 kg → nothing to order
    expect(lines).toEqual([]);
  });

  test("incoming deliveries reduce the order", () => {
    const { lines } = planPurchases({
      production: [{ product: "Croissant", quantity: 100 }],
      recipes: [{ product: "Croissant", ingredient: "Butter", quantityPerUnit: 0.25 }],
      ingredients: [ingredient({ name: "Butter", packSize: 5, buffer: 5, usable: 4, incoming: 20 })],
    });

    // need 100 × 0.25 = 25 kg; 25 + 5 − 4 − 20 = 6 kg; 6 ÷ 5 = 1.2 → 2 packs = 10 kg
    // (without the 20 kg on the way it would be 26 kg → 6 packs = 30 kg)
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      need: 25,
      incoming: 20,
      shortfall: 6,
      packs: 2,
      orderQuantity: 10,
      explanation: "Need 25 kg + buffer 5 kg − 4 kg in stock − 20 kg on the way = 6 kg → 2 × 5 kg",
    });
  });

  test("an incoming delivery that covers the rest means no line", () => {
    const { lines } = planPurchases({
      production: [{ product: "Croissant", quantity: 100 }],
      recipes: [{ product: "Croissant", ingredient: "Butter", quantityPerUnit: 0.25 }],
      ingredients: [ingredient({ name: "Butter", packSize: 5, buffer: 5, usable: 4, incoming: 30 })],
    });

    // need 25 kg; 25 + 5 − 4 − 30 = −4 kg → nothing to order
    expect(lines).toEqual([]);
  });

  test("an exact multiple of the pack size is not rounded up further", () => {
    const { lines } = planPurchases({
      production: [{ product: "Sourdough loaf", quantity: 100 }],
      recipes: [{ product: "Sourdough loaf", ingredient: "Flour", quantityPerUnit: 0.5 }],
      ingredients: [ingredient({ name: "Flour", packSize: 25 })],
    });

    // need 100 × 0.5 = 50 kg; 50 + 0 − 0 − 0 = 50 kg; 50 ÷ 25 = 2 packs exactly, not 3
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ shortfall: 50, packs: 2, orderQuantity: 50 });
  });

  test("an ingredient no Recipe uses is still ordered when the buffer is not covered", () => {
    const { lines } = planPurchases({
      production: [],
      recipes: [],
      ingredients: [ingredient({ name: "Baking paper", unit: "roll", packSize: 6, buffer: 4, usable: 1 })],
    });

    // need 0; 0 + 4 − 1 − 0 = 3 rolls; 3 ÷ 6 = 0.5 → 1 pack = 6 rolls
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      ingredient: "Baking paper",
      need: 0,
      shortfall: 3,
      packs: 1,
      orderQuantity: 6,
      explanation: "Need 0 roll + buffer 4 roll − 1 roll in stock − 0 roll on the way = 3 roll → 1 × 6 roll",
    });
  });

  test("a product without a Recipe contributes nothing to the need", () => {
    const { lines } = planPurchases({
      production: [
        { product: "Kaya roll", quantity: 200 },
        { product: "Mystery cake", quantity: 50 },
      ],
      recipes: [{ product: "Kaya roll", ingredient: "Flour", quantityPerUnit: 0.1 }],
      ingredients: [ingredient({ name: "Flour", packSize: 25 })],
    });

    // need 200 × 0.1 = 20 kg (Mystery cake has no Recipe); 20 ÷ 25 = 0.8 → 1 pack = 25 kg
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ need: 20, shortfall: 20, packs: 1, orderQuantity: 25 });
  });

  test("float noise never shows in quantities, pack counts or money", () => {
    const { lines } = planPurchases({
      production: [
        { product: "Kaya roll", quantity: 1 },
        { product: "Butter bun", quantity: 1 },
      ],
      recipes: [
        { product: "Kaya roll", ingredient: "Yeast", quantityPerUnit: 0.1 },
        { product: "Butter bun", ingredient: "Yeast", quantityPerUnit: 0.2 },
      ],
      ingredients: [ingredient({ name: "Yeast", packSize: 0.7, buffer: 1.8, unitPrice: 1.1 })],
    });

    // need 0.1 + 0.2 = 0.3 kg (not 0.30000000000000004)
    // shortfall 0.3 + 1.8 = 2.1 kg; 2.1 ÷ 0.7 = 3 packs exactly (floats say 3.0000000000000004, which would ceil to 4)
    // order quantity 3 × 0.7 = 2.1 kg (not 2.0999999999999996); 2.1 kg × RM 1.10 = RM 2.31
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      need: 0.3,
      shortfall: 2.1,
      packs: 3,
      orderQuantity: 2.1,
      lineTotal: 2.31,
      explanation: "Need 0.3 kg + buffer 1.8 kg − 0 kg in stock − 0 kg on the way = 2.1 kg → 3 × 0.7 kg",
    });
  });

  test("quantities are rounded to 3 decimals", () => {
    const { lines } = planPurchases({
      production: [{ product: "Kaya roll", quantity: 3 }],
      recipes: [{ product: "Kaya roll", ingredient: "Vanilla", quantityPerUnit: 0.0004 }],
      ingredients: [ingredient({ name: "Vanilla", unit: "l", packSize: 0.5, buffer: 0.25 })],
    });

    // need 3 × 0.0004 = 0.0012 l → 0.001 l; shortfall 0.001 + 0.25 = 0.251 l; 0.251 ÷ 0.5 → 1 pack = 0.5 l
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ need: 0.001, shortfall: 0.251, packs: 1, orderQuantity: 0.5 });
  });

  test("lines are sorted by ingredient name, whatever the letter case", () => {
    const { lines } = planPurchases({
      production: [],
      recipes: [],
      ingredients: [
        ingredient({ name: "Sugar", buffer: 1 }),
        ingredient({ name: "butter", buffer: 1 }),
        ingredient({ name: "Flour", buffer: 1 }),
      ],
    });

    // alphabetical: b < F < S (a plain code-point sort would put "butter" last)
    expect(lines.map((line) => line.ingredient)).toEqual(["butter", "Flour", "Sugar"]);
  });

  describe("input that would give a silently wrong order is refused", () => {
    test("a Recipe ingredient missing from the ingredient list throws, naming it", () => {
      const plan = () =>
        planPurchases({
          production: [{ product: "Kaya roll", quantity: 100 }],
          recipes: [
            { product: "Kaya roll", ingredient: "Flour", quantityPerUnit: 0.2 },
            { product: "Kaya roll", ingredient: "Pandan paste", quantityPerUnit: 0.01 },
          ],
          ingredients: [ingredient({ name: "Flour", packSize: 25 })],
        });

      expect(plan).toThrow(/Pandan paste/);
    });

    test("every missing Recipe ingredient is named, even one whose product is not planned", () => {
      const plan = () =>
        planPurchases({
          production: [{ product: "Kaya roll", quantity: 100 }],
          recipes: [
            { product: "Kaya roll", ingredient: "Pandan paste", quantityPerUnit: 0.01 },
            { product: "Mooncake", ingredient: "Lotus paste", quantityPerUnit: 0.12 },
          ],
          ingredients: [],
        });

      expect(plan).toThrow(/Lotus paste.*Pandan paste/);
    });

    test("an ingredient listed twice throws, naming it", () => {
      const plan = () =>
        planPurchases({
          production: [],
          recipes: [],
          ingredients: [ingredient({ name: "Flour", usable: 12 }), ingredient({ name: "Flour", usable: 3 })],
        });

      expect(plan).toThrow(/Flour/);
    });

    test("an ingredient to order with a pack size of zero throws, naming it", () => {
      const plan = () =>
        planPurchases({
          production: [],
          recipes: [],
          ingredients: [ingredient({ name: "Salt", packSize: 0, buffer: 2 })],
        });

      expect(plan).toThrow(/Salt/);
    });
  });

  describe("draft orders per Supplier", () => {
    const production = [{ product: "Kaya roll", quantity: 100 }];
    const recipes = [
      { product: "Kaya roll", ingredient: "Flour", quantityPerUnit: 0.2 },
      { product: "Kaya roll", ingredient: "Butter", quantityPerUnit: 0.05 },
      { product: "Kaya roll", ingredient: "Egg", quantityPerUnit: 0.5 },
      { product: "Kaya roll", ingredient: "Kaya", quantityPerUnit: 0.03 },
    ];
    // Flour:  need 100 × 0.2  = 20 kg  → 1 × 25 kg  = 25 kg  × RM 3.20  = RM  80.00  (Tepung Jaya)
    // Butter: need 100 × 0.05 =  5 kg  → 3 ×  2 kg  =  6 kg  × RM 28.50 = RM 171.00  (Dairy Fresh)
    // Egg:    need 100 × 0.5  = 50 pcs → 2 × 30 pcs = 60 pcs × RM 0.45  = RM  27.00  (Dairy Fresh)
    // Kaya:   need 100 × 0.03 =  3 kg  → 3 ×  1 kg  =  3 kg  × RM 12.00 = RM  36.00  (no Supplier yet)
    const kaya = ingredient({ name: "Kaya", packSize: 1, supplier: null, unitPrice: 12 });
    const flour = ingredient({ name: "Flour", packSize: 25, supplier: "Tepung Jaya", unitPrice: 3.2 });
    const egg = ingredient({ name: "Egg", unit: "pcs", packSize: 30, supplier: "Dairy Fresh", unitPrice: 0.45 });
    const butter = ingredient({ name: "Butter", packSize: 2, supplier: "Dairy Fresh", unitPrice: 28.5 });

    const summary = (orders: ReturnType<typeof planPurchases>["bySupplier"]) =>
      orders.map((order) => ({
        supplier: order.supplier,
        ingredients: order.lines.map((line) => line.ingredient),
        lineTotals: order.lines.map((line) => line.lineTotal),
        total: order.total,
      }));

    test("lines are grouped per Supplier with totals, Suppliers by name and the missing Supplier last", () => {
      const { bySupplier } = planPurchases({ production, recipes, ingredients: [kaya, flour, egg, butter] });

      // Dairy Fresh total: 171.00 + 27.00 = RM 198.00
      expect(summary(bySupplier)).toEqual([
        { supplier: "Dairy Fresh", ingredients: ["Butter", "Egg"], lineTotals: [171, 27], total: 198 },
        { supplier: "Tepung Jaya", ingredients: ["Flour"], lineTotals: [80], total: 80 },
        { supplier: null, ingredients: ["Kaya"], lineTotals: [36], total: 36 },
      ]);
    });

    test("a line without a price makes that Supplier's total null, and only that Supplier's", () => {
      const eggWithoutPrice = { ...egg, unitPrice: null };
      const { bySupplier } = planPurchases({ production, recipes, ingredients: [kaya, flour, eggWithoutPrice, butter] });

      expect(summary(bySupplier)).toEqual([
        { supplier: "Dairy Fresh", ingredients: ["Butter", "Egg"], lineTotals: [171, null], total: null },
        { supplier: "Tepung Jaya", ingredients: ["Flour"], lineTotals: [80], total: 80 },
        { supplier: null, ingredients: ["Kaya"], lineTotals: [36], total: 36 },
      ]);
    });

    test("every line appears in exactly one Supplier's order", () => {
      const { lines, bySupplier } = planPurchases({ production, recipes, ingredients: [kaya, flour, egg, butter] });

      expect(lines.map((line) => line.ingredient)).toEqual(["Butter", "Egg", "Flour", "Kaya"]);
      expect(bySupplier.flatMap((order) => order.lines)).toHaveLength(4);
    });

    test("a Supplier with nothing to order gets no draft order", () => {
      const butterInStock = { ...butter, usable: 5 };
      const eggInStock = { ...egg, usable: 50 };
      const { bySupplier } = planPurchases({ production, recipes, ingredients: [kaya, flour, eggInStock, butterInStock] });

      // Butter 5 − 5 = 0 kg and Egg 50 − 50 = 0 pcs → Dairy Fresh has no lines
      expect(bySupplier.map((order) => order.supplier)).toEqual(["Tepung Jaya", null]);
    });
  });
});
