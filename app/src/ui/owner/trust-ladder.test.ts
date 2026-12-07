// The trust ladder's Owner views (ticket real-shop/19, code review r2 items 4, 9 and 11), rendered as the server does.
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { LanguageProvider } from "../language";
import { DeliveryCheckForm, type DeliveryLineView } from "./trust-actions";
import { TrackRecords, TrustCard, type TrustSupplierView } from "./trust-ladder";

const supplier = (over: Partial<TrustSupplierView>): TrustSupplierView => ({
  supplierId: 1, supplier: "Supplier B", inARow: 6, allowed: true, channel: "telegram", canAllow: false, nextYesCheckIn: 2, lastCheck: null, lastReset: null, items: ["butter"], ...over,
});
const render = (node: ReturnType<typeof h>) => renderToStaticMarkup(h(LanguageProvider, { locale: "en", children: node }));
const line: DeliveryLineView = { ingredientId: 7, item: "Milk chocolate 500 g", unit: "pack", orderedQuantity: 6, arrivedQuantity: 6, ordered: 16.8, written: 16.8, delivered: 16.8, verdict: null };
const noop = async () => null;

describe("trust ladder views", () => {
  it("an allowed Supplier whose channel became manual waits for Telegram, never 'Orders by itself' (r2, 9)", () => {
    const card = render(h(TrustCard, { s: supplier({ channel: "manual" }), locale: "en", stop: null }));
    expect(card).toContain("Allowed, waiting for Telegram");
    expect(card).not.toContain("Orders by itself");
    expect(card).not.toContain("cannot be allowed");
    const records = render(h(TrackRecords, { suppliers: [supplier({ channel: "manual" })], locale: "en" }));
    expect(records).toContain("Allowed, waiting for Telegram");
    expect(records).not.toContain("orders by itself");
    expect(render(h(TrustCard, { s: supplier({}), locale: "en", stop: null }))).toContain("Orders by itself");
  });

  it("the check has a field for what they wrote, filled with W (r2, 4)", () => {
    const form = render(h(DeliveryCheckForm, { orderId: 3, supplier: "Supplier B", lines: [line], counts: true, action: noop, send: noop }));
    expect(form).toMatch(/name="written-7"[^>]*value="16.80"/);
  });

  it("a match counts one more reading only on an order Stockvia placed by itself (r2, 11)", () => {
    const agent = render(h(DeliveryCheckForm, { orderId: 3, supplier: "Supplier B", lines: [line], counts: true, action: noop, send: noop }));
    const owner = render(h(DeliveryCheckForm, { orderId: 3, supplier: "Supplier B", lines: [line], counts: false, action: noop, send: noop }));
    expect(agent).toContain("one more reading right");
    expect(owner).toContain("Matches the order and what they wrote.");
    expect(owner).not.toContain("one more");
  });
});
