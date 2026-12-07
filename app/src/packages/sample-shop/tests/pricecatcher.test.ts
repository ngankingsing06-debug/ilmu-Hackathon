// PriceCatcher calibration is optional: with the two files the user downloaded, price levels come
// from them (and the manifest credits KPDN, CC BY 4.0); without them the research note's fallback
// levels are used and the manifest says so. Fixtures are hand-written in PriceCatcher's columns.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { generateSampleShop } from "../index.js";

const read = (name: string) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8");
const priceCatcher = { lookupItemCsv: read("lookup_item.csv"), pricesCsv: read("pricecatcher_2026-10.csv"), pricesFileName: "pricecatcher_2026-10.csv" };

const priceOf = (files: Record<string, string>, product: string) => {
  const row = files["catalogue.csv"]!.split("\n").find((l) => l.split(",")[1] === product)!;
  return { price: Number(row.split(",")[9]), source: row.split(",").slice(17).join(",") };
};

describe("price levels", () => {
  test("without PriceCatcher: assumed levels, and the manifest says PriceCatcher was not supplied", () => {
    const shop = generateSampleShop({ seed: 1 });
    const manifest = JSON.parse(shop.files["manifest.json"]!);
    expect(manifest.prices.calibrated).toBe(false);
    expect(manifest.prices.source).toMatch(/PriceCatcher not supplied/);
    expect(manifest.credits.join(" ")).not.toMatch(/PriceCatcher/);
    // Cake flour = 3.00 RM/kg (fallback) × 1 kg × 1.6.
    expect(priceOf(shop.files, "SMP-Mawar Cake flour 1 kg")).toEqual({ price: 4.8, source: expect.stringMatching(/assumed/) });
  });

  test("with lookup_item.csv and a monthly file: medians per kg of the matching items, credited; uncovered items stay assumed", () => {
    const shop = generateSampleShop({ seed: 1, priceCatcher });
    const manifest = JSON.parse(shop.files["manifest.json"]!);
    expect(manifest.prices.calibrated).toBe(true);
    const anchor = (k: string) => manifest.prices.anchors.find((a: { anchor: string }) => a.anchor === k);
    // Flour 2.70, 2.80, 3.00 per 1 kg → 2.80; butter 11.00, 12.00 per 250 g → 44, 48 → 46.
    expect(anchor("flour")).toMatchObject({ rmPerKg: 2.8, observations: 3 });
    expect(anchor("butter")).toMatchObject({ rmPerKg: 46, observations: 2 });
    expect(anchor("sugar")).toMatchObject({ rmPerKg: 2.85, observations: 1 });
    // Glutinous rice flour is not rice flour; margarine sold "1 tin" has no weight.
    expect(anchor("rice-flour")).toMatchObject({ observations: 0, source: expect.stringMatching(/assumed/) });
    expect(anchor("margarine")).toMatchObject({ observations: 0 });
    expect(manifest.prices.skippedItems).toEqual(["MARJERIN (CAP CONTOH) (1 tin, code 6)"]);
    expect(manifest.credits).toContain("Source: KPDN PriceCatcher via data.gov.my, CC BY 4.0");
    expect(priceOf(shop.files, "SMP-Mawar Cake flour 1 kg")).toEqual({ price: 4.5, source: expect.stringMatching(/PriceCatcher/) });
    expect(priceOf(shop.files, "SMP-Lembu Emas Unsalted butter 250 g").price).toBe(11.5);
  });

  test("real item names: peanut butter is not butter; sweetened creamer and filled condensed milk are condensed milk", () => {
    // Names and units as in data.gov.my's lookup_item.csv (downloaded 2026-12-06).
    const lookupItemCsv = [
      "item_code,item,unit,item_group,item_category",
      "1615,MENTEGA ANCHOR (SALTED),227g,BARANGAN BERBUNGKUS,MENTEGA",
      "1144,MENTEGA KACANG HALUS LADY'S CHOICE,340 g,BARANGAN BERBUNGKUS,SAPUAN (SPREADS)",
      "1618,SUSU ISIAN PEKAT MANIS CAP F & N,500 g,BARANGAN BERBUNGKUS,KRIMER DAN SUSU TEPUNG",
      "884,KRIMER MANIS CAP GOLD COIN,500 g,BARANGAN BERBUNGKUS,KRIMER DAN SUSU TEPUNG",
      "1952,KRIMER SEJAT CAP F&N,390g,BARANGAN BERBUNGKUS,KRIMER DAN SUSU TEPUNG",
    ].join("\n");
    const pricesCsv = [
      "date,premise_code,item_code,price",
      "2026-11-01,1,1615,10.0", // 44.05 per kg
      "2026-11-01,1,1144,9.0", // peanut butter: 26.47 per kg, must not pull butter down
      "2026-11-01,1,1618,4.0", // 8.00 per kg
      "2026-11-01,1,884,3.0", // 6.00 per kg
      "2026-11-01,1,1952,3.9", // 10.00 per kg
    ].join("\n");
    const shop = generateSampleShop({ seed: 1, priceCatcher: { lookupItemCsv, pricesCsv, pricesFileName: "pricecatcher_2026-11.csv" } });
    const anchors = JSON.parse(shop.files["manifest.json"]!).prices.anchors as { anchor: string; rmPerKg: number; observations: number }[];
    const anchor = (k: string) => anchors.find((a) => a.anchor === k);
    expect(anchor("butter")).toMatchObject({ rmPerKg: 44.05, observations: 1 });
    expect(anchor("condensed")).toMatchObject({ rmPerKg: 7, observations: 2 });
    expect(anchor("evaporated")).toMatchObject({ rmPerKg: 10, observations: 1 });
  });

  test("a file in another shape is refused with what was expected", () => {
    expect(() => generateSampleShop({ priceCatcher: { ...priceCatcher, lookupItemCsv: "code,name\n1,x\n" } })).toThrow(/item_code/);
    expect(() => generateSampleShop({ priceCatcher: { ...priceCatcher, pricesCsv: "a,b\n" } })).toThrow(/item_code and price/);
  });
});
