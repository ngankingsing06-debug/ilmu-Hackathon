// Amounts the Owner types on the quote entry (review 2026-12-04 r2, n3).
import { describe, expect, it } from "vitest";
import { parseAmount } from "./quote-format";

describe("reading a typed amount", () => {
  it("takes thousands commas, a decimal comma and RM", () => {
    expect(parseAmount("1,234.50")).toBe(1234.5);
    expect(parseAmount("16,90")).toBe(16.9);
    expect(parseAmount("RM 15")).toBe(15);
    expect(parseAmount("")).toBeNull();
  });
  it("refuses what is not an amount", () => {
    expect(parseAmount("abc")).toBeNaN();
    expect(parseAmount("1.2.3")).toBeNaN();
  });
});
