// Replenishment shows a sample item's brand on its own line above the item (user, 2026-12-07).
import { describe, expect, it } from "vitest";
import { generateSampleShop, sampleCatalogDetails, splitSampleName } from "../index.js";

describe("splitSampleName", () => {
  it("splits a two-word brand from the item and its size", () => {
    expect(splitSampleName("SMP-Bintang Gandum Tapioca starch 1 kg")).toEqual({ brand: "SMP-Bintang Gandum", item: "Tapioca starch 1 kg" });
    expect(splitSampleName("SMP-BND Kuih Bangkit Set (mould + tapioca 1 kg) set")).toEqual({ brand: "SMP-BND", item: "Kuih Bangkit Set (mould + tapioca 1 kg) set" });
  });

  it("leaves a name that is not a sample item's whole", () => {
    expect(splitSampleName("Cake flour 1 kg")).toBeNull();
    expect(splitSampleName("SMP-Unknown Thing")).toBeNull();
  });

  it("splits every item in the sample catalogue", () => {
    const csv = generateSampleShop().files["receipts/receipts-2026-05-01_to_2026-12-04.csv"]!;
    const [head, ...lines] = csv.split(/\r?\n/).filter(Boolean);
    const at = head!.split(",").indexOf("product");
    // Product names hold no comma or quote in the sample shop, so a plain split is enough here.
    const names = [...new Set(lines.map((line) => line.split(",")[at]!))];
    expect(names.length).toBeGreaterThan(20);
    for (const name of names) expect(splitSampleName(name), name).not.toBeNull();
  });
});

it.each([
  ["SMP-Awan Putih Full cream milk powder 500 g", "Awan Putih", "Full cream milk powder", "500 g"],
  ["SMP-Bintang Gandum Plain flour 25 kg sack", "Bintang Gandum", "Plain flour", "25 kg sack"],
  ["SMP-Ceria Cake board round 8-inch", "Ceria", "Cake board round", "8-inch"],
  ["SMP-Ceria Mooncake box 4 pcs", "Ceria", "Mooncake box", "4 pcs"],
])("reads the retail label for %s", (name, brand, variant, packaging) => {
  expect(sampleCatalogDetails(name)).toEqual({ brand, variant, packaging });
});
