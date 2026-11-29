import { describe, expect, test } from "vitest";
import { orderMessage } from "../index.js";

const order = {
  bakery: "Roti Kita Bakery",
  supplier: { name: "Golden Wheat Trading", whatsapp: "60123456789" },
  deliverOn: "2026-12-02",
  lines: [
    { ingredient: "Flour", quantity: 50, unit: "kg" },
    { ingredient: "Butter", quantity: 12.5, unit: "kg" },
    { ingredient: "Eggs", quantity: 10, unit: "trays" },
  ],
};

describe("orderMessage: the order the agent prepares for one Supplier", () => {
  test("lists every line on its own line with quantity and unit", () => {
    const rows = orderMessage(order).text.split("\n");
    expect(rows).toContain("- Flour: 50 kg");
    expect(rows).toContain("- Butter: 12.5 kg");
    expect(rows).toContain("- Eggs: 10 trays");
  });

  test("names the bakery, the Supplier and the delivery date in words", () => {
    const { text } = orderMessage(order);
    expect(text).toContain("Roti Kita Bakery");
    expect(text).toContain("Golden Wheat Trading");
    expect(text).toContain("2 Dec 2026");
  });

  test("contains no prices", () => {
    expect(orderMessage(order).text).not.toContain("RM");
  });

  test("the link opens the Supplier's chat and decodes back to exactly the text", () => {
    const { text, link } = orderMessage(order);
    const url = new URL(link);
    expect(url.origin + url.pathname).toBe("https://wa.me/60123456789");
    expect(url.searchParams.get("text")).toBe(text);
  });

  test("reads as a short plain message without a note", () => {
    expect(orderMessage(order).text).toBe(
      [
        "Hello Golden Wheat Trading,",
        "",
        "This is Roti Kita Bakery. We would like to order the following for delivery on 2 Dec 2026:",
        "",
        "- Flour: 50 kg",
        "- Butter: 12.5 kg",
        "- Eggs: 10 trays",
        "",
        "Please confirm that you can deliver. Thank you.",
      ].join("\n"),
    );
  });

  test("puts the Owner's note after the lines when one is given", () => {
    const rows = orderMessage({ ...order, note: "Please deliver before 7 am." }).text.split("\n");
    expect(rows).toContain("Note: Please deliver before 7 am.");
    expect(rows.indexOf("Note: Please deliver before 7 am.")).toBeGreaterThan(rows.indexOf("- Eggs: 10 trays"));
  });

  test("a blank note is left out", () => {
    expect(orderMessage({ ...order, note: "   " }).text).not.toContain("Note");
  });

  test("an order with no lines throws", () => {
    expect(() => orderMessage({ ...order, lines: [] })).toThrow();
  });

  test("a line with a zero, negative or non-numeric quantity throws", () => {
    for (const quantity of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => orderMessage({ ...order, lines: [{ ingredient: "Flour", quantity, unit: "kg" }] })).toThrow();
    }
  });

  test("a delivery date that is not a real YYYY-MM-DD date throws", () => {
    expect(() => orderMessage({ ...order, deliverOn: "2 Dec 2026" })).toThrow();
    expect(() => orderMessage({ ...order, deliverOn: "2026-02-30" })).toThrow();
    expect(() => orderMessage({ ...order, deliverOn: "2026-13-01" })).toThrow();
  });

  test("a Supplier WhatsApp number that is not digits only throws", () => {
    expect(() => orderMessage({ ...order, supplier: { name: "Golden Wheat Trading", whatsapp: "+60123456789" } })).toThrow();
  });
});
