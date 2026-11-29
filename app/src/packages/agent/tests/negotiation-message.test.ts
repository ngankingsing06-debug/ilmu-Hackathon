import { describe, expect, test } from "vitest";
import { negotiationMessage } from "../index.js";

// today is 2026-11-28: 2026-11-25 is 3 days old, 2026-11-20 is 8, 2026-10-29 is 30, 2026-10-28 is 31.
const ask = {
  bakery: "Roti Kita Bakery",
  supplier: { name: "Golden Wheat Trading", whatsapp: "60123456789", isContract: false },
  ingredient: "Butter",
  unit: "kg",
  currentPrice: 18.5,
  today: "2026-11-28",
};
const cheaper = { supplier: "Kilang Mentega Jaya", unitPrice: 17.2, quotedOn: "2026-11-20" };

describe("negotiationMessage: asking a Supplier to match a cheaper recent quote", () => {
  test("returns null for a Contract Supplier even when a cheaper quote exists", () => {
    const contract = { ...ask.supplier, isContract: true };
    expect(negotiationMessage({ ...ask, supplier: contract, quotes: [cheaper] })).toBeNull();
  });

  test("returns null when the only cheaper quote is older than maxAgeDays", () => {
    expect(negotiationMessage({ ...ask, quotes: [{ ...cheaper, quotedOn: "2026-10-28" }] })).toBeNull();
  });

  test("returns null when the only cheaper quote comes from the same Supplier", () => {
    expect(negotiationMessage({ ...ask, quotes: [{ ...cheaper, supplier: "Golden Wheat Trading" }] })).toBeNull();
  });

  test("treats a differently cased or padded name as the same Supplier", () => {
    expect(negotiationMessage({ ...ask, quotes: [{ ...cheaper, supplier: " golden wheat trading " }] })).toBeNull();
  });

  test("returns null when there are no quotes, or none is cheaper than the current price", () => {
    expect(negotiationMessage({ ...ask, quotes: [] })).toBeNull();
    expect(
      negotiationMessage({
        ...ask,
        quotes: [
          { ...cheaper, unitPrice: 18.5 },
          { supplier: "Borong Sentosa", unitPrice: 19.9, quotedOn: "2026-11-25" },
        ],
      }),
    ).toBeNull();
  });

  test("cites the cheapest recent quote among several without naming the other Supplier", () => {
    const message = negotiationMessage({
      ...ask,
      quotes: [
        { supplier: "Borong Sentosa", unitPrice: 17.8, quotedOn: "2026-11-25" },
        cheaper,
        { supplier: "Syarikat Lama", unitPrice: 15, quotedOn: "2026-09-01" }, // cheaper still, but too old
        { supplier: "Golden Wheat Trading", unitPrice: 16, quotedOn: "2026-11-27" }, // their own quote
      ],
    });
    expect(message).not.toBeNull();
    expect(message?.evidence).toEqual({ supplier: "Kilang Mentega Jaya", unitPrice: 17.2, quotedOn: "2026-11-20" });
    expect(message?.savingPerUnit).toBe(1.3);
    expect(message?.text).toContain("RM 17.20");
    expect(message?.text).toContain("20 Nov 2026");
    expect(message?.text).not.toContain("Kilang Mentega Jaya");
    expect(message?.text).not.toContain("Borong Sentosa");
    expect(message?.text).not.toContain("Syarikat Lama");
  });

  test("reads as a short polite request", () => {
    expect(negotiationMessage({ ...ask, quotes: [cheaper] })?.text).toBe(
      [
        "Hello Golden Wheat Trading,",
        "",
        "This is Roti Kita Bakery. We currently buy Butter from you at RM 18.50 per kg.",
        "",
        "On 20 Nov 2026 another supplier quoted us RM 17.20 per kg for the same item. That is RM 1.30 less per kg.",
        "",
        "Could you match this price, or offer us a better one? We would be glad to keep ordering from you.",
        "",
        "Thank you.",
      ].join("\n"),
    );
  });

  test("the link opens the Supplier's chat and decodes back to exactly the text", () => {
    const message = negotiationMessage({ ...ask, quotes: [cheaper] });
    const url = new URL(message?.link ?? "");
    expect(url.origin + url.pathname).toBe("https://wa.me/60123456789");
    expect(url.searchParams.get("text")).toBe(message?.text);
  });

  test("a quote exactly maxAgeDays old still counts", () => {
    const message = negotiationMessage({ ...ask, quotes: [{ ...cheaper, quotedOn: "2026-10-29" }] });
    expect(message?.evidence.quotedOn).toBe("2026-10-29");
  });

  test("a shorter maxAgeDays drops quotes the default 30 days would keep", () => {
    const quotes = [cheaper, { supplier: "Borong Sentosa", unitPrice: 17.8, quotedOn: "2026-11-25" }];
    expect(negotiationMessage({ ...ask, quotes, maxAgeDays: 7 })?.evidence.supplier).toBe("Borong Sentosa");
    expect(negotiationMessage({ ...ask, quotes, maxAgeDays: 2 })).toBeNull();
  });

  test("a quote dated after today is ignored", () => {
    expect(negotiationMessage({ ...ask, quotes: [{ ...cheaper, quotedOn: "2026-11-29" }] })).toBeNull();
  });

  test("a quote with a zero or negative price is ignored", () => {
    expect(
      negotiationMessage({
        ...ask,
        quotes: [
          { ...cheaper, unitPrice: 0 },
          { ...cheaper, unitPrice: -5 },
        ],
      }),
    ).toBeNull();
  });

  test("when two Suppliers quote the same cheapest price, the more recent quote is cited", () => {
    const message = negotiationMessage({
      ...ask,
      quotes: [cheaper, { supplier: "Borong Sentosa", unitPrice: 17.2, quotedOn: "2026-11-25" }],
    });
    expect(message?.evidence).toEqual({ supplier: "Borong Sentosa", unitPrice: 17.2, quotedOn: "2026-11-25" });
  });

  test("savingPerUnit is exact to 2 decimals where plain subtraction is not", () => {
    // 3.2 - 2.9 is 0.30000000000000027 in floating point.
    const message = negotiationMessage({
      ...ask,
      ingredient: "Flour",
      currentPrice: 3.2,
      quotes: [{ ...cheaper, unitPrice: 2.9 }],
    });
    expect(message?.savingPerUnit).toBe(0.3);
    expect(message?.text).toContain("RM 3.20 per kg");
    expect(message?.text).toContain("RM 0.30 less per kg");
  });

  test("a quote less than one sen cheaper is not worth a message", () => {
    expect(negotiationMessage({ ...ask, quotes: [{ ...cheaper, unitPrice: 18.499 }] })).toBeNull();
  });

  test("a `today` or quote date that is not a real YYYY-MM-DD date throws", () => {
    expect(() => negotiationMessage({ ...ask, today: "28/11/2026", quotes: [cheaper] })).toThrow();
    expect(() => negotiationMessage({ ...ask, quotes: [{ ...cheaper, quotedOn: "2026-11-31" }] })).toThrow();
  });
});
