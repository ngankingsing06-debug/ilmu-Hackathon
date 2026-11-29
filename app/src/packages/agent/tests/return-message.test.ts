import { describe, expect, test } from "vitest";
import { returnMessage } from "../index.js";

const claim = {
  bakery: "Roti Kita Bakery",
  supplier: { name: "Golden Wheat Trading", whatsapp: "60123456789" },
  ingredient: "Butter",
  quantity: 3,
  unit: "kg",
  reason: "packaging torn and butter melted",
  deliveredOn: "2026-12-02",
  remedy: "replace" as const,
};

describe("returnMessage: the Return the agent prepares for a Supplier", () => {
  test("states the ingredient, quantity, reason and delivery date", () => {
    const rows = returnMessage(claim).text.split("\n");
    expect(rows).toContain("Item: Butter");
    expect(rows).toContain("Quantity: 3 kg");
    expect(rows).toContain("Reason: packaging torn and butter melted");
    expect(rows.join(" ")).toContain("2 Dec 2026");
  });

  test("says a photo follows separately, because the link cannot carry one", () => {
    expect(returnMessage(claim).text).toContain("I will send a photo in a separate message.");
  });

  test("remedy 'replace' asks for a replacement", () => {
    const { text } = returnMessage({ ...claim, remedy: "replace" });
    expect(text).toContain("Please send a replacement for this quantity.");
    expect(text).not.toContain("refund");
    expect(text).not.toContain("credit");
  });

  test("remedy 'refund' asks for a refund", () => {
    const { text } = returnMessage({ ...claim, remedy: "refund" });
    expect(text).toContain("Please arrange a refund for this quantity.");
    expect(text).not.toContain("replacement");
    expect(text).not.toContain("credit");
  });

  test("remedy 'credit' asks for a credit against the next invoice", () => {
    const { text } = returnMessage({ ...claim, remedy: "credit" });
    expect(text).toContain("Please give us a credit against the next invoice for this quantity.");
    expect(text).not.toContain("replacement");
    expect(text).not.toContain("refund");
  });

  test("reads as a short plain message, with the invoice reference when there is one", () => {
    expect(returnMessage({ ...claim, quantity: 2.5, invoiceRef: "INV-1042" }).text).toBe(
      [
        "Hello Golden Wheat Trading,",
        "",
        "This is Roti Kita Bakery. Some items from your delivery on 2 Dec 2026 (invoice INV-1042) were not in good condition, and we would like to return them.",
        "",
        "Item: Butter",
        "Quantity: 2.5 kg",
        "Reason: packaging torn and butter melted",
        "",
        "I will send a photo in a separate message.",
        "",
        "Please send a replacement for this quantity. Thank you.",
      ].join("\n"),
    );
  });

  test("leaves the invoice reference out when there is none or it is blank", () => {
    expect(returnMessage(claim).text).toContain("your delivery on 2 Dec 2026 were not in good condition");
    expect(returnMessage({ ...claim, invoiceRef: "  " }).text).toContain(
      "your delivery on 2 Dec 2026 were not in good condition",
    );
  });

  test("the link opens the Supplier's chat and decodes back to exactly the text", () => {
    const { text, link } = returnMessage(claim);
    const url = new URL(link);
    expect(url.origin + url.pathname).toBe("https://wa.me/60123456789");
    expect(url.searchParams.get("text")).toBe(text);
  });

  test("a zero, negative or non-numeric quantity throws", () => {
    for (const quantity of [0, -2, Number.NaN]) {
      expect(() => returnMessage({ ...claim, quantity })).toThrow();
    }
  });

  test("a delivery date that is not a real YYYY-MM-DD date throws", () => {
    expect(() => returnMessage({ ...claim, deliveredOn: "02-12-2026" })).toThrow();
  });
});
