// Messages to Suppliers in the shop's language (review 2026-12-04 r2, n6): Malay and Chinese as well as
// English (the default). The numbers are the same; only the words change.
import { describe, expect, test } from "vitest";
import { combinedOrderMessage, counterOfferMessage, orderMessage, quoteRequestMessage } from "../index.js";

const shop = "Stockvia Ingredients";
const penang = { name: "Penang Baking Supply", whatsapp: "60111000004" };
const offer = { shop, supplier: penang, item: "Cocoa House Dark Chocolate 500 g", unit: "pcs", quantity: 8, unitPrice: 17.2, deliverOn: "2026-12-01" };

describe("Malay", () => {
  test("counter-offer, order, quote request and whole-order ask", () => {
    expect(counterOfferMessage({ ...offer, language: "ms" }).text).toBe(
      "Salam Penang Baking Supply,\n\nIni Stockvia Ingredients. Terima kasih atas sebut harga anda. Untuk 8 pcs Cocoa House Dark Chocolate 500 g, boleh beri RM 17.20 seunit, untuk penghantaran pada 1 Dis 2026?\n\nTerima kasih.",
    );
    const order = orderMessage({ bakery: shop, supplier: penang, deliverOn: "2026-12-01", lines: [{ ingredient: offer.item, quantity: 8, unit: "pcs" }], agreed: [{ ingredient: offer.item, unitPrice: 17.3, unit: "pcs" }], language: "ms" });
    expect(order.text).toContain("Kami ingin memesan barang berikut untuk penghantaran pada 1 Dis 2026:");
    expect(order.text).toContain("Seperti dipersetujui hari ini: Cocoa House Dark Chocolate 500 g pada RM 17.30 seunit.");
    expect(order.text.endsWith("Sila sahkan anda boleh menghantar. Terima kasih.")).toBe(true);
    expect(quoteRequestMessage({ shop, supplier: penang, deliverOn: "2026-12-01", items: [{ item: offer.item, quantity: 8, unit: "pcs" }], language: "ms" }).text).toContain("caj penghantaran");
    expect(combinedOrderMessage({ shop, supplier: penang, deliverOn: "2026-12-01", items: 3, total: 314.8, ask: "discount", language: "ms" }).text).toContain("RM 314.80");
  });
});

describe("Chinese", () => {
  test("counter-offer, order, quote request and whole-order ask", () => {
    expect(counterOfferMessage({ ...offer, language: "zh" }).text).toBe(
      "Penang Baking Supply 您好，\n\n这里是 Stockvia Ingredients。谢谢您的报价。Cocoa House Dark Chocolate 500 g 8 pcs，能否按每件 RM 17.20，于 2026年12月1日 送货？\n\n谢谢。",
    );
    const order = orderMessage({ bakery: shop, supplier: penang, deliverOn: "2026-12-01", lines: [{ ingredient: offer.item, quantity: 8, unit: "pcs" }], agreed: [{ ingredient: offer.item, unitPrice: 17.3, unit: "pcs" }], language: "zh" });
    expect(order.text).toContain("今天已谈定：Cocoa House Dark Chocolate 500 g 每件 RM 17.30。");
    expect(order.text.endsWith("请确认能否送货。谢谢。")).toBe(true);
    expect(quoteRequestMessage({ shop, supplier: penang, deliverOn: "2026-12-01", items: [{ item: offer.item, quantity: 8, unit: "pcs" }], language: "zh" }).text).toContain("运费");
    expect(combinedOrderMessage({ shop, supplier: penang, deliverOn: "2026-12-01", items: 3, total: 314.8, ask: "free_delivery", language: "zh" }).text).toContain("免运费");
  });

  test("English stays the default", () => {
    expect(counterOfferMessage(offer).text.startsWith("Hello Penang Baking Supply,")).toBe(true);
  });
});
