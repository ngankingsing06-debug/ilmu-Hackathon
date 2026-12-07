// The Shop tab's two sides (pic/v3-customer/02, screen 4): each category is a shelf on the Ingredients side or the
// Bakeware & tools side, read from its name; anything unknown is Ingredients.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { productIcon, shelfSide, shelvesOf } from "./shelves";

// The sample shop's categories, read from the catalogue the sample shop is generated from.
const CATALOGUE = join(import.meta.dirname, "..", "..", "..", "..", "data", "sample-shop", "catalogue.csv");
const categories = [...new Set(readFileSync(CATALOGUE, "utf8").trim().split(/\r?\n/).slice(1).map((line) => line.split(",")[2]!))];

describe("which side a shelf is on", () => {
  it("puts the sample shop's tins, tools, boards, packaging and decorating on the bakeware side, the rest on ingredients", () => {
    expect(categories).toHaveLength(16);
    const bakeware = categories.filter((c) => shelfSide(c) === "bakeware").sort();
    expect(bakeware).toEqual(["Boards and boxes", "Decorating", "Festive packaging", "Packaging", "Tins and trays", "Tools"]);
    expect(categories.filter((c) => shelfSide(c) === "ingredients").sort()).toEqual([
      "Bundles", "Butter and fats", "Chocolate and cocoa", "Dairy and cream", "Essences and colours", "Fillings and pastes",
      "Flour", "Leavening and additives", "Nuts and dried fruit", "Sugar",
    ]);
  });

  it.each([
    ["Baking tools", "bakeware"], ["Cake pans", "bakeware"], ["Moulds", "bakeware"], ["Cookie cutters", "bakeware"], ["Piping bags and nozzles", "bakeware"],
    ["Jars", "bakeware"], ["Cake molds", "bakeware"],
    ["Alat membakar", "bakeware"], ["Acuan kuih", "bakeware"], ["Loyang", "bakeware"], ["Kotak kek", "bakeware"], ["Bekas plastik", "bakeware"],
    ["烘焙工具", "bakeware"], ["蛋糕模具", "bakeware"], ["蛋糕盒", "bakeware"], ["包装材料", "bakeware"],
  ] as const)("%s → %s", (category, side) => {
    expect(shelfSide(category)).toBe(side);
  });

  it("reads whole words, so pandan, Japanese and boxed-in letters stay ingredients", () => {
    expect(shelfSide("Pandan and essences")).toBe("ingredients");
    expect(shelfSide("Japanese flour")).toBe("ingredients");
    expect(shelfSide("Tintura")).toBe("ingredients");
  });

  it("puts a shelf with no name, or an unknown one, on the ingredients side", () => {
    expect(shelfSide(null)).toBe("ingredients");
    expect(shelfSide("")).toBe("ingredients");
    expect(shelfSide("Seasonal specials")).toBe("ingredients");
  });
});

describe("the shelves of one side", () => {
  const p = (id: number, name: string, category: string | null) => ({ id, name, category, price: 1 });

  it("counts each shelf's products in the shop's order and names a few of them", () => {
    const shelves = shelvesOf([
      p(1, "Round cake tin 6-inch", "Tins and trays"), p(2, "Cake flour 1 kg", "Flour"), p(3, "Round cake tin 8-inch", "Tins and trays"),
      p(4, "Loaf tin 2 lb", "Tins and trays"), p(5, "Piping bags", "Tools"),
    ], "bakeware");
    expect(shelves).toEqual([
      { category: "Tins and trays", count: 3, names: ["Round cake tin", "Loaf tin 2 lb"] },
      { category: "Tools", count: 1, names: ["Piping bags"] },
    ]);
  });

  it("puts products with no category on an ingredients shelf of their own", () => {
    expect(shelvesOf([p(1, "Gift card", null)], "ingredients")).toEqual([{ category: "", count: 1, names: ["Gift card"] }]);
  });
});

describe("a product's picture tile", () => {
  it.each([
    ["SMP-Mawar Cake flour 1 kg", "Flour", "🌾"],
    ["SMP-Lembu Emas Unsalted butter 250 g", "Butter and fats", "🧈"],
    ["SMP-Dapur Ayu Round cake tin 6-inch", "Tins and trays", "⭕"],
    ["SMP-Ceria Cake box 8-inch", "Boards and boxes", "📦"],
    ["SMP-Mak Teh Pineapple jam 500 g tub", "Fillings and pastes", "🍍"],
  ])("%s → %s", (name, category, icon) => {
    expect(productIcon(name, category)).toBe(icon);
  });

  it("falls back to the shelf, then to a shopping bag", () => {
    expect(productIcon("Mystery 1 pc", "Tools")).toBe("🥄");
    expect(productIcon("Mystery 1 pc", null)).toBe("🛍️");
  });
});
