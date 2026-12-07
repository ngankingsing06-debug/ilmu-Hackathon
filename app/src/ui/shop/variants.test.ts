// Size variants on the customer shelves (pic/v3-customer/02, screens 5 and 6): products whose names differ only by
// a size token are one row, "4 sizes · from RM 12.90"; anything else stays a row of its own.
import { describe, expect, it } from "vitest";
import { groupVariants, sizeOf, sizesOf } from "./variants";

const p = (id: number, name: string, price: number, category: string | null = "Tins and trays") => ({ id, name, price, category });

describe("the size in a product's name", () => {
  it.each([
    ["SMP-Dapur Ayu Round cake tin 6-inch", "6 in", "SMP-Dapur Ayu Round cake tin"],
    ["Round cake tin 8 in", "8 in", "Round cake tin"],
    ['Round cake tin 9"', "9 in", "Round cake tin"],
    ["SMP-Ceria Cake board round 10-inch", "10 in", "SMP-Ceria Cake board round"],
    ["SMP-Manis Jaya Icing sugar 500 g", "500 g", "SMP-Manis Jaya Icing sugar"],
    ["SMP-Manis Jaya Icing sugar 1 kg", "1 kg", "SMP-Manis Jaya Icing sugar"],
    ["Whipping cream 1 L", "1 L", "Whipping cream"],
    ["SMP-Ceria Cookie jar 500 ml", "500 ml", "SMP-Ceria Cookie jar"],
    ["Loaf tin 2 lb", "2 lb", "Loaf tin"],
    ["Dark couverture 55% 1.5kg", "1.5 kg", "Dark couverture 55%"],
  ])("%s → %s", (name, label, rest) => {
    expect(sizeOf(name)).toMatchObject({ label, rest });
  });

  it("is null when the name has no size", () => {
    expect(sizeOf("SMP-Dapur Ayu Rolling pin 1 pc")).toBeNull();
    expect(sizeOf("Cupcake tray 12-hole")).toBeNull();
    expect(sizeOf("Pineapple jam (weighed) per kg")).toBeNull();
  });
});

describe("grouping a shelf into rows", () => {
  it("puts the sizes of one product in one row, smallest first, priced from the cheapest", () => {
    const rows = groupVariants([
      p(1, "SMP-Dapur Ayu Round cake tin 8-inch", 15.9),
      p(2, "SMP-Dapur Ayu Round cake tin 6-inch", 12.9),
      p(3, "SMP-Dapur Ayu Log cake tin 12-inch", 21),
      p(4, "SMP-Dapur Ayu Round cake tin 10-inch", 19.9),
      p(5, "SMP-Dapur Ayu Round cake tin 9-inch", 17.5),
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ kind: "sizes", name: "SMP-Dapur Ayu Round cake tin", from: 12.9 });
    expect(rows[0]!.kind === "sizes" && rows[0]!.sizes.map((s) => [s.label, s.product.id])).toEqual([["6 in", 2], ["8 in", 1], ["9 in", 5], ["10 in", 4]]);
    expect(rows[1]).toEqual({ kind: "one", product: p(3, "SMP-Dapur Ayu Log cake tin 12-inch", 21) });
  });

  it("orders grams with kilograms and millilitres with litres", () => {
    const [row] = groupVariants([p(1, "Icing sugar 1 kg", 7.9, "Sugar"), p(2, "Icing sugar 500 g", 4.2, "Sugar")]);
    expect(row!.kind === "sizes" && row!.sizes.map((s) => s.label)).toEqual(["500 g", "1 kg"]);
    const [jar] = groupVariants([p(1, "Cookie jar 1 L", 4, "Packaging"), p(2, "Cookie jar 500 ml", 3, "Packaging")]);
    expect(jar!.kind === "sizes" && jar!.sizes.map((s) => s.label)).toEqual(["500 ml", "1 L"]);
  });

  it("keeps the shelf's order: a group stands where its first size stood", () => {
    const rows = groupVariants([p(1, "Swiss roll tray", 18.9), p(2, "Square cake tin 8-inch", 15.5), p(3, "Loaf tin", 16.5), p(4, "Square cake tin 6-inch", 13)]);
    expect(rows.map((r) => (r.kind === "one" ? r.product.id : r.name))).toEqual([1, "Square cake tin", 3]);
  });

  it("never groups a size alone, nor names that differ by more than the size", () => {
    const rows = groupVariants([
      p(1, "SMP-Lembu Emas Unsalted butter 250 g", 9, "Butter and fats"),
      p(2, "SMP-Lembu Emas Unsalted butter block 1 kg", 30, "Butter and fats"),
      p(3, "SMP-Padang Hijau Unsalted butter 250 g", 9.5, "Butter and fats"),
    ]);
    expect(rows.every((r) => r.kind === "one")).toBe(true);
  });

  it("never groups across categories", () => {
    const rows = groupVariants([p(1, "Cake box 8-inch", 3, "Boards and boxes"), p(2, "Cake box 10-inch", 4, "Festive packaging")]);
    expect(rows.every((r) => r.kind === "one")).toBe(true);
  });

  it("is case- and spacing-blind when it compares the rest of the name", () => {
    const rows = groupVariants([p(1, "Round  Cake tin 6 in", 12.9), p(2, "round cake tin 8-inch", 15.9)]);
    expect(rows).toHaveLength(1);
  });
});

describe("the sizes of one product, for its page", () => {
  const shelf = [p(1, "Round cake tin 8-inch", 15.9), p(2, "Round cake tin 6-inch", 12.9), p(3, "Loaf tin 2 lb", 16.5)];

  it("lists every size of the product, the product itself included", () => {
    expect(sizesOf(shelf[0]!, shelf).map((s) => [s.label, s.product.id])).toEqual([["6 in", 2], ["8 in", 1]]);
  });

  it("is empty when the product comes in one size", () => {
    expect(sizesOf(shelf[2]!, shelf)).toEqual([]);
  });
});
