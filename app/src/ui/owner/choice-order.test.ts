// Review 2026-12-04 r4, B2: after "Decide myself", a reply cheaper than their price list puts "Agree"
// first; a dearer one puts the price list first. Both pages render buttons in this order.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { choiceOrder } from "./choice-order";

describe("choiceOrder", () => {
  it("a cheaper reply: Agree first", () => {
    expect(choiceOrder({ choice: { primary: "agree", difference: -2.4, late: null }, hasFallback: true, canAgree: true })).toEqual(["agree", "fallback"]);
  });
  it("a dearer reply: the fallback first", () => {
    expect(choiceOrder({ choice: { primary: "fallback", difference: 2.4, late: null }, hasFallback: true, canAgree: true })).toEqual(["fallback", "agree"]);
  });
  it("no fallback: Agree only; cannot agree: the fallback only", () => {
    expect(choiceOrder({ choice: { primary: "agree", difference: null, late: null }, hasFallback: false, canAgree: true })).toEqual(["agree"]);
    expect(choiceOrder({ choice: { primary: "fallback", difference: null, late: null }, hasFallback: true, canAgree: false })).toEqual(["fallback"]);
  });
  it("both pages use the shared order, not their own", () => {
    const view = readFileSync(join(__dirname, "negotiation-view.tsx"), "utf8");
    expect(view).toContain("choiceOrder(");
    for (const page of ["negotiation-view.tsx", "needs-you.tsx"]) {
      const src = readFileSync(join(__dirname, page), "utf8");
      // The old rule: the fallback always primary.
      expect(src).not.toMatch(/className=\{`btn\$\{f \? "" : " primary"\}`\}/);
      expect(src).not.toMatch(/className=\{`btn\$\{n\.fallback \? "" : " primary"\}`\}/);
    }
    expect(readFileSync(join(__dirname, "needs-you.tsx"), "utf8")).toContain("<ChoiceButtons");
  });
});
