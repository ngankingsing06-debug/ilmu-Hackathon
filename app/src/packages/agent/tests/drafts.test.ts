// The AI Purchasing Assistant's message drafts (grilling-log Q39): the numbers come from code
// (decideNext, compareOrder); the drafts only put them into words. The Owner sends them.
import { describe, expect, test } from "vitest";
import { combinedOrderMessage, counterOfferMessage, counterOffersMessage, orderMessage, priceConfirmationMessage, quoteRequestMessage } from "../index.js";

const shop = "Stockvia Ingredients";
const penang = { name: "Penang Baking Supply", whatsapp: "60111000004" };

describe("message drafts", () => {
  test("a counter-offer names the item, the quantity, the price asked and the delivery day", () => {
    const { text, link } = counterOfferMessage({ shop, supplier: penang, item: "Cocoa House Dark Chocolate 500 g", unit: "pcs", quantity: 8, unitPrice: 17.2, deliverOn: "2026-12-01" });
    expect(text).toBe(
      "Hello Penang Baking Supply,\n\nThis is Stockvia Ingredients. Thank you for your quote. For 8 pcs of Cocoa House Dark Chocolate 500 g, could you do RM 17.20 each, for delivery on 1 Dec 2026?\n\nThank you.",
    );
    expect(link).toMatch(/^https:\/\/wa\.me\/60111000004\?text=/);
  });

  test("one counter-offer for several items lists each with the price code decided, in the shop's language", () => {
    const lines = [
      { item: "Butter 250 g", unit: "pcs", quantity: 24, unitPrice: 8.8 },
      { item: "Dark chocolate 500 g", unit: "pcs", quantity: 8, unitPrice: 17.2 },
    ];
    expect(counterOffersMessage({ shop, supplier: penang, deliverOn: "2026-12-10", lines }).text).toBe(
      "Hello Penang Baking Supply,\n\nThis is Stockvia Ingredients. Thank you for your quote. For delivery on 10 Dec 2026, could you do:\n\n"
      + "- Butter 250 g: 24 pcs at RM 8.80 each\n- Dark chocolate 500 g: 8 pcs at RM 17.20 each\n\nThank you.",
    );
    expect(counterOffersMessage({ shop, supplier: penang, deliverOn: "2026-12-10", lines, language: "ms" }).text).toContain("- Butter 250 g: 24 pcs pada RM 8.80 seunit");
    expect(counterOffersMessage({ shop, supplier: penang, deliverOn: "2026-12-10", lines, language: "zh" }).text).toContain("- Dark chocolate 500 g：8 pcs，每件 RM 17.20");
    // One item reads exactly like the single counter-offer.
    expect(counterOffersMessage({ shop, supplier: penang, deliverOn: "2026-12-01", lines: [{ item: "Cocoa House Dark Chocolate 500 g", unit: "pcs", quantity: 8, unitPrice: 17.2 }] }).text)
      .toBe(counterOfferMessage({ shop, supplier: penang, item: "Cocoa House Dark Chocolate 500 g", unit: "pcs", quantity: 8, unitPrice: 17.2, deliverOn: "2026-12-01" }).text);
  });

  test("a quote request asks for what the comparison needs: unit price, delivery fee, minimum order, arrival, how long the price holds", () => {
    const { text } = quoteRequestMessage({ shop, supplier: { name: "Dairy Segar", whatsapp: "60111000002" }, deliverOn: "2026-12-01", items: [{ item: "Sweet Mill Caster Sugar 1 kg", quantity: 12, unit: "pcs" }] });
    expect(text).toContain("- Sweet Mill Caster Sugar 1 kg: 12 pcs");
    for (const ask of ["price per unit", "delivery fee", "minimum order", "arrive", "how long the price holds"]) expect(text).toContain(ask);
  });

  test("a combined order asks for free delivery or a discount on the whole order, with its total", () => {
    const free = combinedOrderMessage({ shop, supplier: penang, deliverOn: "2026-12-01", items: 3, total: 312.4, ask: "free_delivery" });
    expect(free.text).toContain("We plan to order 3 items from you, RM 312.40 in total, for delivery on 1 Dec 2026.");
    expect(free.text).toContain("Could you deliver this order free of charge?");
    const discount = combinedOrderMessage({ shop, supplier: penang, deliverOn: "2026-12-01", items: 3, total: 312.4, ask: "discount" });
    expect(discount.text).toContain("Could you offer a discount for the combined order?");
  });

  test("an order confirms the prices agreed in a negotiation, and only those", () => {
    const { text } = orderMessage({
      bakery: shop, supplier: penang, deliverOn: "2026-12-01",
      lines: [{ ingredient: "Cocoa House Dark Chocolate 500 g", quantity: 8, unit: "pcs" }, { ingredient: "Sweet Mill Caster Sugar 1 kg", quantity: 12, unit: "pcs" }],
      agreed: [{ ingredient: "Cocoa House Dark Chocolate 500 g", unitPrice: 17.3, unit: "pcs" }],
    });
    expect(text).toContain("As agreed today: Cocoa House Dark Chocolate 500 g at RM 17.30 each.");
    expect(text).not.toContain("RM 4.60");
  });

  test("a shop that buys from quotes shows each line's quoted price, in every language (review r4)", () => {
    const lines = [{ ingredient: "Cocoa House Dark Chocolate 500 g", quantity: 8, unit: "pcs", unitPrice: 17.3 }, { ingredient: "Sweet Mill Caster Sugar 1 kg", quantity: 12, unit: "pcs", unitPrice: 4.6 }];
    const en = orderMessage({ bakery: shop, supplier: penang, deliverOn: "2026-12-01", lines, withPrices: true }).text;
    expect(en).toContain("- Cocoa House Dark Chocolate 500 g: 8 pcs × RM 17.30");
    expect(en).toContain("- Sweet Mill Caster Sugar 1 kg: 12 pcs × RM 4.60");
    expect(orderMessage({ bakery: shop, supplier: penang, deliverOn: "2026-12-01", lines, withPrices: true, language: "zh" }).text).toContain("- Sweet Mill Caster Sugar 1 kg: 12 pcs × RM 4.60");
    // Without withPrices (the bakery's orders) the lines carry no prices.
    expect(orderMessage({ bakery: shop, supplier: penang, deliverOn: "2026-12-01", lines }).text).not.toContain("RM 4.60");
  });

  test("a price agreed after the order went out: a short note to invoice it at that price, in every language (review r6, F1)", () => {
    const input = { shop, supplier: penang, order: "PO-0004", item: "Cocoa House Dark Chocolate 500 g", unit: "pcs", unitPrice: 17.3 };
    const en = priceConfirmationMessage(input);
    expect(en.text).toContain("About our order PO-0004, sent earlier today: please invoice Cocoa House Dark Chocolate 500 g at RM 17.30 each, as agreed today.");
    expect(en.link).toMatch(/^https:\/\/wa\.me\//);
    expect(priceConfirmationMessage({ ...input, language: "ms" }).text).toContain("sila invois Cocoa House Dark Chocolate 500 g pada RM 17.30 seunit");
    expect(priceConfirmationMessage({ ...input, language: "zh" }).text).toContain("PO-0004");
  });
});
