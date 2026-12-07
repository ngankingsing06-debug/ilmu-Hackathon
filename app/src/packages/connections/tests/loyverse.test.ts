// The Loyverse POS feed (research 2026-12-06-pos-connectors §2.1; design 37–43): what it asks Loyverse for,
// checked against a recording HTTP stub, and how Loyverse's receipts become sale rows. Field names come from
// third-party copies of Loyverse's reference [S3]; a real account's answers may differ (fixtures to record).
import { describe, expect, test } from "vitest";
import { loyverseFeed } from "../index.js";
import { recordingFetch } from "./http-stub.js";

const KEY = "lv_secret_key_0123456789abcdef";

const line = (over: object = {}) => ({
  id: "l1", item_id: "i1", variant_id: "v1", item_name: "Butter 250 g", variant_name: null, sku: "10001",
  quantity: 2, price: 9.5, gross_total_money: 19, total_money: 18, cost: 7, cost_total: 14, total_discount: 1,
  line_taxes: [], line_discounts: [], line_modifiers: [], ...over,
});
const receipt = (over: object = {}) => ({
  receipt_number: "1-1001", receipt_type: "SALE", refund_for: null,
  created_at: "2026-12-07T02:07:14.000Z", receipt_date: "2026-12-07T02:07:14.000Z", updated_at: "2026-12-07T02:07:14.000Z",
  cancelled_at: null, source: "point of sale", total_money: 18, store_id: "store-ss2", pos_device_id: "d1",
  customer_id: "cust-9", line_items: [line()], payments: [], ...over,
});

describe("Loyverse feed", () => {
  test("checks the key by listing the account's stores", async () => {
    const http = recordingFetch({ json: { stores: [{ id: "store-ss2", name: "Bakeware Corner SS2" }, { id: "store-kp", name: "Bakeware Corner Kepong" }] } });
    const feed = loyverseFeed(KEY, http.fetch);
    expect(await feed.stores()).toEqual({ kind: "stores", stores: [{ id: "store-ss2", name: "Bakeware Corner SS2" }, { id: "store-kp", name: "Bakeware Corner Kepong" }] });
    expect(http.calls[0]).toMatchObject({ url: "https://api.loyverse.com/v1.0/stores", method: "GET" });
    expect(http.calls[0]!.headers.authorization).toBe(`Bearer ${KEY}`);
  });

  test("a refused key says access was removed, and never shows the key", async () => {
    const http = recordingFetch({ status: 401, json: { errors: [{ code: "UNAUTHORIZED", details: `bad token ${KEY}` }] } });
    const feed = loyverseFeed(KEY, http.fetch);
    const stores = await feed.stores();
    expect(stores).toMatchObject({ kind: "refused" });
    const receipts = await feed.receipts({ updatedSince: null, storeId: "store-ss2" });
    expect(receipts).toMatchObject({ kind: "refused" });
    expect(JSON.stringify([stores, receipts])).not.toContain(KEY);
  });

  test("a Loyverse that does not answer is a failure to try again, not a refusal", async () => {
    const http = recordingFetch({ status: 503, json: { errors: [{ code: "SERVICE_UNAVAILABLE", details: "Service unavailable" }] } });
    // Not "Loyverse refused: Service unavailable": refused is kept for the key (review r2 #6).
    expect(await loyverseFeed(KEY, http.fetch).receipts({ updatedSince: null, storeId: null })).toEqual({ kind: "failed", reason: "Loyverse is not answering right now (503)" });
  });

  test("pages through receipts changed since the last check, for one store", async () => {
    const http = recordingFetch(
      { json: { receipts: [receipt({ receipt_number: "1-1002" })], cursor: "next-page" } },
      { json: { receipts: [receipt()] } },
    );
    const got = await loyverseFeed(KEY, http.fetch).receipts({ updatedSince: "2026-12-07T01:00:00.000Z", storeId: "store-ss2" });
    expect(got).toMatchObject({ kind: "receipts" });
    if (got.kind !== "receipts") return;
    expect(got.receipts.map((r) => r.receiptId)).toEqual(["1-1002", "1-1001"]);
    const first = new URL(http.calls[0]!.url);
    expect(first.origin + first.pathname).toBe("https://api.loyverse.com/v1.0/receipts");
    expect(Object.fromEntries(first.searchParams)).toEqual({ updated_at_min: "2026-12-07T01:00:00.000Z", store_id: "store-ss2", limit: "250" });
    expect(new URL(http.calls[1]!.url).searchParams.get("cursor")).toBe("next-page");
  });

  test("a sale becomes rows in Malaysian time, paid price per unit, variant in the name, no customer kept", async () => {
    const http = recordingFetch({ json: { receipts: [receipt({ line_items: [line(), line({ id: "l2", item_name: "Piping bag", variant_name: "Large", sku: null, quantity: 0.5, price: 4, total_money: 2 })] })] } });
    const got = await loyverseFeed(KEY, http.fetch).receipts({ updatedSince: null, storeId: null });
    expect(got).toEqual({
      kind: "receipts",
      receipts: [{
        receiptId: "1-1001", kind: "sale", refundOf: null, cancelled: false, storeId: "store-ss2",
        soldAt: "2026-12-07T10:07:14+08:00", updatedAt: "2026-12-07T02:07:14.000Z",
        lines: [
          { product: "Butter 250 g", sku: "10001", quantity: 2, unitPrice: 9, lineTotal: 18 },
          { product: "Piping bag Large", sku: null, quantity: 0.5, unitPrice: 4, lineTotal: 2 },
        ],
      }],
    });
    expect(JSON.stringify(got)).not.toContain("cust-9");
  });

  test("a refund points to its sale and its quantities go back (negative), whatever sign Loyverse uses", async () => {
    const http = recordingFetch({ json: { receipts: [
      receipt({ receipt_number: "1-1003", receipt_type: "REFUND", refund_for: "1-1001", line_items: [line({ quantity: 1, total_money: 9 })] }),
      receipt({ receipt_number: "1-1004", receipt_type: "REFUND", refund_for: "1-1001", line_items: [line({ quantity: -1, total_money: -9 })] }),
    ] } });
    const got = await loyverseFeed(KEY, http.fetch).receipts({ updatedSince: null, storeId: null });
    if (got.kind !== "receipts") throw new Error(got.kind);
    expect(got.receipts.map((r) => [r.kind, r.refundOf, r.lines[0]])).toEqual([
      ["refund", "1-1001", { product: "Butter 250 g", sku: "10001", quantity: -1, unitPrice: 9, lineTotal: -9 }],
      ["refund", "1-1001", { product: "Butter 250 g", sku: "10001", quantity: -1, unitPrice: 9, lineTotal: -9 }],
    ]);
  });

  test("a cancelled receipt is marked cancelled; a line with no item (a custom amount) is left out", async () => {
    const http = recordingFetch({ json: { receipts: [
      receipt({ cancelled_at: "2026-12-07T02:08:03.000Z", updated_at: "2026-12-07T02:08:03.000Z" }),
      receipt({ receipt_number: "1-1005", line_items: [line({ item_id: null, item_name: "", quantity: 1, total_money: 5 })] }),
    ] } });
    const got = await loyverseFeed(KEY, http.fetch).receipts({ updatedSince: null, storeId: null });
    if (got.kind !== "receipts") throw new Error(got.kind);
    expect(got.receipts[0]).toMatchObject({ receiptId: "1-1001", cancelled: true });
    expect(got.receipts[1]).toMatchObject({ receiptId: "1-1005", lines: [], customAmounts: 1 });
  });

  test("fetches named receipts again (a sale notification is only a hint)", async () => {
    const http = recordingFetch({ json: { receipts: [receipt()] } });
    const got = await loyverseFeed(KEY, http.fetch).receiptsByNumber(["1-1001", "1-1002"]);
    expect(got).toMatchObject({ kind: "receipts", receipts: [{ receiptId: "1-1001" }] });
    expect(new URL(http.calls[0]!.url).searchParams.get("receipt_numbers")).toBe("1-1001,1-1002");
  });

  test("adds one sale notification, and removes it again", async () => {
    const http = recordingFetch({ json: { id: "wh-1", url: "https://shop.example/api/hooks/loyverse", type: "receipts.update", status: "ENABLED" } }, { status: 204, text: "" });
    const feed = loyverseFeed(KEY, http.fetch);
    expect(await feed.addSaleNotification("https://shop.example/api/hooks/loyverse")).toEqual({ ok: true, id: "wh-1" });
    expect(http.calls[0]).toMatchObject({ url: "https://api.loyverse.com/v1.0/webhooks", method: "POST" });
    expect(JSON.parse(http.calls[0]!.body)).toEqual({ url: "https://shop.example/api/hooks/loyverse", type: "receipts.update", status: "ENABLED" });
    expect(await feed.removeSaleNotification("wh-1")).toEqual({ ok: true });
    expect(http.calls[1]).toMatchObject({ url: "https://api.loyverse.com/v1.0/webhooks/wh-1", method: "DELETE" });
  });
});
