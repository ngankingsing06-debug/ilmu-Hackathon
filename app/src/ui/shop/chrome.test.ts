// Review r2 I-2: while the sample shop takes orders (the judges' copy), every customer page says no money is
// taken and nothing is sent; while it only shows the sample, it says so; the shop's own page says neither.
import { describe, expect, it, vi } from "vitest";
import { isTranslated } from "../locale";

vi.mock("../../app/language", () => ({ saveLanguage: async () => undefined, currentLanguage: async () => "en" }));
const { sampleLine } = await import("./chrome");

describe("the sample line on the customer pages", () => {
  it("says what a sample order is, in every language", () => {
    expect(sampleLine("orders")).toBe("Sample shop: you can try ordering, but nothing is charged or delivered");
    expect(sampleLine("look")).toBe("Sample data: a generated baking-supplies shop, not a real one");
    expect(sampleLine(false)).toBeNull();
    expect(isTranslated(sampleLine("orders")!)).toBe(true);
  });
});
