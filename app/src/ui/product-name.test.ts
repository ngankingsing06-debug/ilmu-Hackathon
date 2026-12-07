import { describe, expect, it } from "vitest";
import { productNames, productOneLine } from "./product-name";

const names = [
  "Awan Putih Full cream milk powder 500 g",
  "Awan Putih Evaporated milk 390 g",
  "Mawar Cake flour 1 kg",
  "Mawar Hong Kong flour 1 kg",
  "Mentari Margarine 1 kg",
  "Mentari Margarine 500 g",
  "Daun Hijau Matcha powder 100 g",
  "Susu Sejuk Whipping cream 1 L",
  "Mak Teh Pineapple jam (weighed) per kg",
  "Mak Teh Pandan kaya 500 g jar",
  "Kebun Raya Walnuts 100 g",
  "Kebun Raya Raisins 100 g",
  "Pelangi Edible gold leaf 10 sheets",
  "Sweet Mill Caster Sugar 1 kg",
  "Croissant",
  "Ceria Cake board round 8-inch",
  "Ceria Baking paper roll 10 m",
  "Dapur Ayu Cookie press 1 pc",
  "Dapur Ayu Log cake tin 12-inch",
];

describe("product labels: brand, product name, size", () => {
  const split = productNames(names);
  it.each([
    ["Awan Putih Full cream milk powder 500 g", "Awan Putih", "Full cream milk powder", "500 g"],
    ["Mawar Hong Kong flour 1 kg", "Mawar", "Hong Kong flour", "1 kg"],
    ["Mentari Margarine 500 g", "Mentari", "Margarine", "500 g"],
    ["Daun Hijau Matcha powder 100 g", "Daun Hijau", "Matcha powder", "100 g"],
    ["Susu Sejuk Whipping cream 1 L", "Susu Sejuk", "Whipping cream", "1 L"],
    ["Mak Teh Pineapple jam (weighed) per kg", "Mak Teh", "Pineapple jam (weighed)", "per kg"],
    ["Mak Teh Pandan kaya 500 g jar", "Mak Teh", "Pandan kaya", "500 g jar"],
    ["Kebun Raya Walnuts 100 g", "Kebun Raya", "Walnuts", "100 g"],
    ["Pelangi Edible gold leaf 10 sheets", "Pelangi", "Edible gold leaf", "10 sheets"],
    ["Croissant", "", "Croissant", ""],
    ["Ceria Cake board round 8-inch", "Ceria", "Cake board round", "8-inch"],
    ["Dapur Ayu Cookie press 1 pc", "Dapur Ayu", "Cookie press", "1 pc"],
  ])("%s", (name, brand, product, size) => {
    expect(split.get(name)).toEqual({ brand, product, size });
  });

  it("uses a known brand over the guess", () => {
    expect(productNames(["Sweet Mill Caster Sugar 1 kg"], { "Sweet Mill Caster Sugar 1 kg": "Sweet Mill" }).get("Sweet Mill Caster Sugar 1 kg"))
      .toEqual({ brand: "Sweet Mill", product: "Caster Sugar", size: "1 kg" });
  });

  it("writes units lowercase with a space", () => {
    expect(productNames(["Kristal Rock sugar 500G"]).get("Kristal Rock sugar 500G")!.size).toBe("500 g");
  });

  it("gives one line for dropdowns and messages", () => {
    expect(productOneLine(split.get("Awan Putih Full cream milk powder 500 g")!)).toBe("Awan Putih Full cream milk powder (500 g)");
  });
});
