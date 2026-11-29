import { describe, expect, test } from "vitest";
import { suggestVerdict } from "../index.js";

const base = { status: "fresh" as const, confidence: 0.9, hiddenOrUnclear: "" };

describe("inspection rules (S2, proposal 6.4)", () => {
  test("fresh with confidence 0.7 or more is accepted by default", () => {
    expect(suggestVerdict({ ...base, confidence: 0.7 })).toBe("accept_suggested");
  });
  test("fresh but low confidence needs a person", () => {
    expect(suggestVerdict({ ...base, confidence: 0.69 })).toBe("needs_inspection");
  });
  test("questionable needs a person", () => {
    expect(suggestVerdict({ ...base, status: "questionable" })).toBe("needs_inspection");
  });
  test("anything hidden or unclear needs a person even when it looks fresh", () => {
    expect(suggestVerdict({ ...base, hiddenOrUnclear: "bottom layer of the tray not visible" })).toBe("needs_inspection");
  });
  test("spoiled is a suggested rejection", () => {
    expect(suggestVerdict({ ...base, status: "spoiled" })).toBe("reject_suggested");
  });
  test("no AI reading at all needs a person", () => {
    expect(suggestVerdict(null)).toBe("needs_inspection");
  });
});
