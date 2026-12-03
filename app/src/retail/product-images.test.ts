import { describe, expect, it } from "vitest";
import { packshotMatch } from "./product-images";

describe("catalog packshot matching", () => {
  const product = { name: "Unsalted Butter", brand: "Corner Dairy", packaging: "250 g", barcode: "955001" };

  it("normalizes equivalent units and prioritizes a matching barcode", () => {
    expect(packshotMatch(product, { title: "Unsalted butter", brand: "Corner-Dairy", packaging: "0.25 kg", barcode: "955001" })).toBe("barcode");
    expect(packshotMatch(product, { brand: "Corner Dairy", packaging: "250g pack" })).toBe("brand-size");
  });

  it("detects conflicting variants, barcodes, and multipack counts", () => {
    expect(packshotMatch(product, { title: "Salted Butter", barcode: "955001" })).toBe("conflict");
    expect(packshotMatch(product, { packaging: "250 g", barcode: "955002" })).toBe("conflict");
    expect(packshotMatch(product, { packaging: "2 × 250 g" })).toBe("conflict");
    expect(packshotMatch(product, { packaging: "250 g x 2" })).toBe("conflict");
    expect(packshotMatch({ ...product, packaging: "2 packs of 250 g" }, { brand: "Corner Dairy", packaging: "2 × 0.25kg" })).toBe("brand-size");
  });

  it("requires review when a matching identity cannot be established", () => {
    expect(packshotMatch(product, { title: "Retail product", brand: "Corner Dairy" })).toBe("review");
  });
});
