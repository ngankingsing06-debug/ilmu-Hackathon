// Build review round 1 nit: one Supplier is "1 Supplier", never "1 Suppliers".
import { describe, expect, it } from "vitest";
import { noteWords } from "./ready-to-order";

const asked = (suppliers: number) => ({ id: 1, at: "2026-12-04T01:02:00.000Z", kind: "asked" as const, detail: { suppliers, items: [{ quantity: 24, item: "Butter 250 g" }] }, afterMessageId: 0 });

describe("counting Suppliers", () => {
  it("says 1 Supplier and 2 Suppliers", () => {
    expect(noteWords(asked(1), "en", "code")).toMatch(/asked 1 Supplier for 24 × Butter 250 g$/);
    expect(noteWords(asked(2), "en", "code")).toMatch(/asked 2 Suppliers for 24 × Butter 250 g$/);
  });
});
