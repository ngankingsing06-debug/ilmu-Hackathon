// Ticket 17, criterion 1: the same seed gives the same files; the manifest lists counts and the ground truth.
import { createHash } from "node:crypto";
import { describe, expect, test } from "vitest";
import { generateSampleShop } from "../index.js";

const digest = (files: Record<string, string>) =>
  Object.fromEntries(Object.entries(files).map(([path, text]) => [path, createHash("sha256").update(text).digest("hex")]));

/** Data rows of a CSV file (header and blank lines not counted). */
const rows = (text: string) => text.split("\n").slice(1).filter((l) => l.trim() !== "");

describe("same seed, same files", () => {
  const a = generateSampleShop({ seed: 7 });
  const b = generateSampleShop({ seed: 7 });
  const c = generateSampleShop({ seed: 8 });

  test("two runs with one seed give byte-identical files", () => {
    expect(Object.keys(a.files).length).toBeGreaterThan(8);
    expect(digest(b.files)).toEqual(digest(a.files));
  });

  test("another seed gives other receipts (the seed is really used)", () => {
    const receiptsA = a.receiptParts.map((p) => a.files[p]).join("");
    const receiptsC = c.receiptParts.map((p) => c.files[p]).join("");
    expect(receiptsC).not.toBe(receiptsA);
  });

  test("the manifest's counts are the files' counts, and it lists every ground-truth item", () => {
    const manifest = JSON.parse(a.files["manifest.json"]!);
    const lines = a.receiptParts.flatMap((p) => rows(a.files[p]!));
    const receipts = new Set(lines.map((l) => l.split(",")[0]));
    expect(manifest.seed).toBe(7);
    expect(manifest.counts.receiptLines).toBe(lines.length);
    expect(manifest.counts.receipts).toBe(receipts.size);
    expect(manifest.counts.skus).toBe(rows(a.files["catalogue.csv"]!).length);
    expect(manifest.counts.suppliers).toBe(rows(a.files["suppliers.csv"]!).length);
    for (const part of manifest.receiptFiles) expect(rows(a.files[part.path]!).length).toBe(part.lines);
    const truth = JSON.parse(a.files["ground-truth.json"]!);
    expect(manifest.groundTruth.map((g: { id: string }) => g.id)).toEqual(truth.items.map((g: { id: string }) => g.id));
  });

  test("the shop is the one the research note describes: 26 months, 150-200 SKUs, 5-6 Suppliers, everything named SMP-", () => {
    const manifest = JSON.parse(a.files["manifest.json"]!);
    expect(manifest.period).toEqual({ from: "2024-10-01", to: "2026-12-04" });
    expect(manifest.counts.skus).toBeGreaterThanOrEqual(150);
    expect(manifest.counts.skus).toBeLessThanOrEqual(200);
    expect(manifest.counts.suppliers).toBeGreaterThanOrEqual(5);
    expect(manifest.counts.suppliers).toBeLessThanOrEqual(6);
    const lines = a.receiptParts.flatMap((p) => rows(a.files[p]!));
    expect(lines.every((l) => l.startsWith("SMP-"))).toBe(true);
    const products = new Set(lines.map((l) => l.split(",")[2]));
    expect([...products].every((p) => p!.startsWith("SMP-"))).toBe(true);
    for (const s of rows(a.files["suppliers.csv"]!)) expect(s).toMatch(/^SMP-/);
    expect(manifest.label).toMatch(/^Sample data/);
  });

  test("every receipt file stays under the 4 MB upload limit", () => {
    for (const path of a.receiptParts) expect(Buffer.byteLength(a.files[path]!, "utf8")).toBeLessThanOrEqual(4 * 1024 * 1024);
    expect(a.receiptParts.length).toBeGreaterThan(1);
  });
});

describe("product names", () => {
  test("say each size once: 'Mooncake box 4 pcs', never '… 4 pcs 4 pcs' (review r2 nit)", () => {
    const { products } = generateSampleShop({ seed: 7 });
    const repeated = products.map((p) => p.name).filter((name) => /\b(\d+(?:\.\d+)? ?[a-z]+)\s+\1$/i.test(name));
    expect(repeated).toEqual([]);
    expect(products.map((p) => p.name)).toContain("SMP-Ceria Mooncake box 4 pcs");
    // Names stay unique: the size was the only thing that told two variants apart.
    expect(new Set(products.map((p) => p.name)).size).toBe(products.length);
  });
});

describe("trade customers buy like a small shop's trade customers (owner/supplier session, task 1)", () => {
  // A 19-day quote request asked Kakao Prima for 348 × cocoa powder 1 kg (about RM 37k): trade lines drew
  // 6-48 units of any item, so 1.8 trade receipts a day were 83% of the shop's sales (RM 8,800 a day).
  const shop = generateSampleShop({ seed: 7 });
  const lines = shop.receiptParts.flatMap((p) => rows(shop.files[p]!)).map((l) => l.split(","));
  const byReceipt = new Map<string, string[][]>();
  for (const c of lines) byReceipt.set(c[0]!, [...(byReceipt.get(c[0]!) ?? []), c]);
  // The import's own rule: marked `trade`, or more than 15 lines.
  const isTrade = (cs: string[][]) => cs.some((c) => c[5] === "trade") || cs.length > 15;
  const value = (c: string[]) => Number(c[3]) * Number(c[4]);

  test("trade is 20-45% of sales, not most of them", () => {
    let trade = 0, all = 0;
    for (const cs of byReceipt.values()) {
      const v = cs.reduce((s, c) => s + value(c), 0);
      all += v;
      if (isTrade(cs)) trade += v;
    }
    expect(trade / all).toBeGreaterThanOrEqual(0.2);
    expect(trade / all).toBeLessThanOrEqual(0.45);
  });

  test("no trade line is worth more than RM 300 (48 × 1 kg cocoa powder was RM 2,400)", () => {
    const dearest = Math.max(...[...byReceipt.values()].filter(isTrade).flat().map(value));
    expect(dearest).toBeLessThanOrEqual(300);
  });
});
