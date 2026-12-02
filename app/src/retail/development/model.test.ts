import { describe, expect, it } from "vitest";
import { basketRules, compareQuotes, forecastProducts, replenishment } from "./analytics";
import {
  adjustStock, completeSale, createDemoState, createOrder, DEMO_TODAY, importSalesCsv,
  receiveOrder, setOrderStatus, shiftDate, stockOf,
} from "./model";

describe("retail demo transactions", () => {
  it("posts a sale, consumes the earliest usable batch and rejects an oversell atomically", () => {
    const opening = createDemoState();
    const cart = { lines: [{ productId: "cheese", quantity: 14 }], discount: 5 };
    const next = completeSale(opening, cart);
    expect(stockOf(next, "cheese")).toBe(21);
    expect(next.batches.filter((batch) => batch.productId === "cheese").map((batch) => batch.quantity)).toEqual([0, 21]);
    expect(next.sales[0]?.total).toBe(216.20);
    expect(next.movements[0]).toMatchObject({ productId: "cheese", type: "sale", quantity: -14 });
    expect(() => completeSale(next, { ...cart, lines: [...cart.lines, { productId: "flour", quantity: 500 }] })).toThrow("Not enough available stock");
    expect(stockOf(opening, "cheese")).toBe(35);
    expect(stockOf(next, "cheese")).toBe(21);
  });

  it("writes off expired batches outside the available-to-sell balance", () => {
    const opening = createDemoState();
    const next = adjustStock(opening, { productId: "cream", type: "expired", quantity: 4 });
    expect(stockOf(next, "cream")).toBe(16);
    expect(next.movements[0]).toMatchObject({ productId: "cream", quantity: -4, type: "expired" });
    expect(() => adjustStock(next, { productId: "cream", type: "expired", quantity: 1 })).toThrow("Not enough expired stock");
  });

  it("keeps stock unchanged until physical receipts and rejects receiving beyond the balance", () => {
    const opening = createDemoState();
    const draft = createOrder(opening, {
      supplierId: "harvest", lines: [{ productId: "flour", quantity: 40, unitCost: 3.4 }],
      expectedOn: shiftDate(DEMO_TODAY, 1), deliveryFee: 0, discount: 0,
    });
    const id = draft.orders[0]!.id;
    expect(() => receiveOrder(draft, id, [{ productId: "flour", quantity: 5 }])).toThrow("Confirm the order");
    const confirmed = setOrderStatus(setOrderStatus(draft, id, "Pending Confirmation"), id, "Confirmed");
    expect(stockOf(confirmed, "flour")).toBe(28);
    const partial = receiveOrder(confirmed, id, [{ productId: "flour", quantity: 15 }]);
    expect(partial.orders[0]?.status).toBe("Partially Received");
    expect(stockOf(partial, "flour")).toBe(43);
    expect(() => receiveOrder(partial, id, [{ productId: "flour", quantity: 26 }])).toThrow("outstanding");
    const received = receiveOrder(partial, id, [{ productId: "flour", quantity: 25 }]);
    expect(received.orders[0]?.status).toBe("Received");
    expect(stockOf(received, "flour")).toBe(68);
    expect(() => receiveOrder(received, id, [{ productId: "flour", quantity: 25 }])).toThrow();
  });

  it("groups imported receipt lines, avoids repeat imports and deducts only today's sales", () => {
    const opening = createDemoState();
    const historyDate = shiftDate(DEMO_TODAY, -3);
    const csv = `transaction_id,date,sku,quantity,unit_price
old,${historyDate},PAN-101,5,5.9
new,${DEMO_TODAY},PAN-101,3,5.9
new,${DEMO_TODAY},DAI-102,2,12.9`;
    const imported = importSalesCsv(opening, csv);
    expect(stockOf(imported, "flour")).toBe(25);
    expect(stockOf(imported, "butter")).toBe(16);
    expect(imported.sales.find((sale) => sale.id === "CSV-new")?.lines).toHaveLength(2);
    expect(() => importSalesCsv(imported, csv)).toThrow("already been imported");
  });
});

describe("retail demo analysis", () => {
  it("marks low-evidence products unavailable and computes association rules from receipts", () => {
    const state = createDemoState();
    const forecasts = forecastProducts(state);
    const butter = forecasts.find((item) => item.product.id === "butter");
    expect(butter?.change).toBeGreaterThan(0);
    expect(butter?.high).toBeGreaterThan(butter?.predictedDemand ?? 0);
    expect(forecasts.find((item) => item.product.id === "tools")?.predictedDemand).toBeNull();
    const cheesecake = basketRules(state).find((rule) => rule.antecedent.length === 2
      && [rule.consequent.id, ...rule.antecedent.map((product) => product.id)].sort().join() === "biscuits,cheese,cream");
    expect(cheesecake?.lift).toBeGreaterThan(1);
    expect(cheesecake?.support).toBe((cheesecake?.count ?? 0) / (cheesecake?.total ?? 1));
  });

  it("recommends the on-time landed cost and respects packaging on replenishment", () => {
    const state = createDemoState();
    const quotes = compareQuotes(state, "flour", 100);
    expect(quotes[0]).toMatchObject({ supplier: { id: "harvest" }, quantity: 100, total: 340, best: true, onTime: true });
    expect(quotes.find((quote) => quote.supplier.id === "mill-direct")?.total).toBe(350);
    expect(quotes.find((quote) => quote.supplier.id === "coast")?.onTime).toBe(false);
    const butter = replenishment(state).find((item) => item.product.id === "butter");
    expect(butter).toMatchObject({ stock: 18, incoming: 24, urgency: "Urgent" });
    expect((butter?.quantity ?? 0) % 12).toBe(0);
    expect(butter?.quantity).toBeGreaterThan(0);
  });

  it("excludes expiry before sale and only credits confirmed arrivals within the horizon", () => {
    const state = createDemoState();
    const batch = state.batches.find((row) => row.productId === "butter")!;
    const order = state.orders.find((row) => row.lines.some((line) => line.productId === "butter"))!;
    state.batches = [{ ...batch, expiry: DEMO_TODAY, quantity: 18 }];
    const lines = order.lines.filter((line) => line.productId === "butter").map((line) => ({ ...line, quantity: 12, received: 2 }));
    state.orders = [
      { ...order, id: "on-time", status: "Confirmed", expectedOn: shiftDate(DEMO_TODAY, 1), lines },
      { ...order, id: "draft", status: "Draft", expectedOn: shiftDate(DEMO_TODAY, 1), lines },
      { ...order, id: "overdue", status: "Ordered", expectedOn: shiftDate(DEMO_TODAY, -1), lines },
      { ...order, id: "after-horizon", status: "Ordered", expectedOn: shiftDate(DEMO_TODAY, 30), lines },
    ];
    const butter = replenishment(state).find((item) => item.product.id === "butter");
    expect(butter).toMatchObject({ stock: 18, usable: 0, expiryExcluded: 18, incoming: 10 });
    expect(butter!.safetyStock).toBeGreaterThan(0);
    expect(butter!.quantity % 12).toBe(0);
  });
});
