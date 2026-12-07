/**
 * Price levels from KPDN PriceCatcher (data.gov.my, CC BY 4.0), when the user has downloaded
 * `lookup_item.csv` and one monthly file `pricecatcher_YYYY-MM.csv`. Nothing is downloaded here.
 * Each anchor = the median RM per kg over every price of the items whose name matches it.
 */
import type { AnchorKey } from "./catalogue.js";
import { FALLBACK_ANCHORS } from "./catalogue.js";
import { readCsv, splitCsvLine } from "./csv.js";

/** Official Malay item names (PriceCatcher `item`) for each anchor. */
const MATCH: Record<AnchorKey, RegExp> = {
  flour: /^TEPUNG GANDUM\b/i,
  sugar: /^GULA (PASIR|PUTIH)\b/i,
  // "MENTEGA KACANG" is peanut butter.
  butter: /^MENTEGA\b(?!\s+KACANG)/i,
  margarine: /^MAR(JERIN|GARIN)\b/i,
  // Shops sell sweetened creamer ("KRIMER MANIS") and filled condensed milk ("SUSU ISIAN PEKAT MANIS") as condensed milk.
  condensed: /^(SUSU (ISIAN )?PEKAT|KRIMER MANIS)\b/i,
  evaporated: /^(SUSU|KRIMER) SEJAT\b/i,
  "rice-flour": /^TEPUNG BERAS\b(?!.*PULUT)/i,
  "corn-flour": /^TEPUNG JAGUNG\b/i,
};

/** "1kg", "500 g", "397gm", "1 kilogram", "2.5 KG" → kg; null when the unit is not a weight. */
export function kgOf(unit: string): number | null {
  const m = unit.trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(kg|kilogram|g|gm|gram)$/);
  if (!m) return null;
  const n = Number(m[1]);
  return m[2]!.startsWith("k") ? n : n / 1000;
}

export interface AnchorSource {
  rmPerKg: number;
  source: string;
}

export interface Calibration {
  anchors: Record<AnchorKey, AnchorSource>;
  calibrated: boolean;
  /** One line per anchor: where its price level came from. */
  notes: { anchor: AnchorKey; rmPerKg: number; source: string; items: string[]; observations: number }[];
  /** Items matched by name whose unit is not a weight (not used). */
  skippedItems: string[];
}

export function fallbackCalibration(): Calibration {
  const anchors = Object.fromEntries(
    Object.entries(FALLBACK_ANCHORS).map(([k, rmPerKg]) => [k, { rmPerKg, source: "assumed (PriceCatcher not supplied)" }]),
  ) as Record<AnchorKey, AnchorSource>;
  return {
    anchors,
    calibrated: false,
    notes: Object.entries(anchors).map(([anchor, a]) => ({ anchor: anchor as AnchorKey, rmPerKg: a.rmPerKg, source: a.source, items: [], observations: 0 })),
    skippedItems: [],
  };
}

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
};

export function calibrateFromPriceCatcher(input: { lookupItemCsv: string; pricesCsv: string; pricesFileName: string }): Calibration {
  const lookup = readCsv(input.lookupItemCsv);
  for (const column of ["item_code", "item", "unit"]) {
    if (!lookup.header.includes(column)) throw new Error(`lookup_item.csv has no "${column}" column (expected item_code, item, unit, item_group, item_category)`);
  }
  const anchorOf = new Map<string, { anchor: AnchorKey; kg: number; label: string }>();
  const skippedItems: string[] = [];
  for (const { values } of lookup.rows) {
    const anchor = (Object.keys(MATCH) as AnchorKey[]).find((k) => MATCH[k].test(values.item ?? ""));
    if (!anchor) continue;
    const kg = kgOf(values.unit ?? "");
    const label = `${values.item} (${values.unit}, code ${values.item_code})`;
    if (kg === null) skippedItems.push(label);
    else anchorOf.set(values.item_code!, { anchor, kg, label });
  }

  const lines = input.pricesCsv.replace(/^﻿/, "").split(/\r?\n/);
  const header = splitCsvLine(lines[0] ?? "").map((h) => h.trim().toLowerCase());
  const codeAt = header.indexOf("item_code");
  const priceAt = header.indexOf("price");
  if (codeAt < 0 || priceAt < 0) throw new Error(`${input.pricesFileName} has no item_code and price columns (expected date, premise_code, item_code, price)`);
  const perKg = new Map<AnchorKey, number[]>();
  const used = new Map<AnchorKey, Set<string>>();
  for (let i = 1; i < lines.length; i++) {
    if (!lines[i]) continue;
    const cells = lines[i]!.split(",");
    const hit = anchorOf.get((cells[codeAt] ?? "").trim());
    const price = Number(cells[priceAt]);
    if (!hit || !(price > 0)) continue;
    if (!perKg.has(hit.anchor)) {
      perKg.set(hit.anchor, []);
      used.set(hit.anchor, new Set());
    }
    perKg.get(hit.anchor)!.push(price / hit.kg);
    used.get(hit.anchor)!.add(hit.label);
  }

  const base = fallbackCalibration();
  const notes: Calibration["notes"] = [];
  for (const anchor of Object.keys(FALLBACK_ANCHORS) as AnchorKey[]) {
    const prices = perKg.get(anchor);
    if (prices?.length) {
      const rmPerKg = Math.round(median(prices) * 100) / 100;
      const source = `KPDN PriceCatcher via data.gov.my (CC BY 4.0), ${input.pricesFileName}: median of ${prices.length} prices`;
      base.anchors[anchor] = { rmPerKg, source };
      notes.push({ anchor, rmPerKg, source, items: [...used.get(anchor)!].sort(), observations: prices.length });
    } else {
      notes.push({ anchor, rmPerKg: base.anchors[anchor].rmPerKg, source: "assumed (no matching PriceCatcher item with a weight unit in this file)", items: [], observations: 0 });
      base.anchors[anchor] = { rmPerKg: base.anchors[anchor].rmPerKg, source: "assumed (not in PriceCatcher's file)" };
    }
  }
  return { anchors: base.anchors, calibrated: notes.some((n) => n.observations > 0), notes, skippedItems: skippedItems.sort() };
}
