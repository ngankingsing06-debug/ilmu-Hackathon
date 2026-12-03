import { describe, expect, it } from "vitest";
import { calculatedExpiryReview, recoveryScenario, strategyOptions, type RecoveryAssumptions, type RecoveryCase } from "./stock-optimization";

const base: RecoveryAssumptions = { strategy: "regular", stock: 10, exposed: 4, cost: 5, quantity: 0, price: 9, cash: 0, credit: 0, retainedValue: 0, expense: 0, transport: 0, minorUnits: 2 };

describe("stock recovery projection", () => {
  it("compares expiry options using the same sales forecast and leaves missing evidence unresolved", () => {
    const record: RecoveryCase = { condition: "sellable", productId: "a", available: 10, exposed: 8, options: [] };
    expect(calculatedExpiryReview(record, 5, 10)).toBeUndefined();
    const computed = calculatedExpiryReview({ ...record, forecastSellThrough: 5 }, 5, 10);
    expect(computed).toMatchObject({ source: "analytics", status: "review", baselineLoss: 15, estimated: { revenue: 50, contribution: 10 } });
    expect(computed?.alternatives?.map((item) => item.contribution)).toEqual([10, 5]);
    expect(calculatedExpiryReview({ ...record, condition: "unsafe" }, 5, 10)).toMatchObject({ title: "Stock write-off" });
  });
  it("handles zero sales and a complete sale with the same carrying cost counted once", () => {
    expect(recoveryScenario(base)).toMatchObject({ revenue: 0, costOfGoods: 0, residualLoss: 20, remaining: 10, contribution: -20 });
    expect(recoveryScenario({ ...base, quantity: 10 })).toMatchObject({ revenue: 90, costOfGoods: 50, profit: 40, residualLoss: 0, remaining: 0, contribution: 40 });
  });

  it("separates partial return credit and cash and applies execution costs", () => {
    expect(recoveryScenario({ ...base, strategy: "return", quantity: 2, cash: 6, credit: 4, transport: 1.20, expense: 0.30 }))
      .toMatchObject({ revenue: 0, cash: 6, credit: 4, costOfGoods: 0, recovered: 10, expenses: 1.5, remaining: 8, residualLoss: 10, contribution: -11.5 });
  });

  it("counts disposal and the remaining exposure once, with zero waste saved", () => {
    expect(recoveryScenario({ ...base, strategy: "write-off", quantity: 2 }))
      .toMatchObject({ writeOff: 10, residualLoss: 10, wasteAvoided: 0, contribution: -20 });
  });

  it("finds a feasible break-even quantity only for sales alternatives", () => {
    const proposal = recoveryScenario({ ...base, strategy: "bulk", quantity: 5, price: 8, expense: 4 });
    expect(proposal?.breakEven).toBe(3);
    expect(recoveryScenario({ ...base, strategy: "bulk", quantity: 1, price: 1, expense: 50 })?.breakEven).toBeUndefined();
  });

  it("rejects overstock inputs and excludes sale and donation options for unsafe stock", () => {
    expect(recoveryScenario({ ...base, quantity: 11 })).toBeUndefined();
    expect(recoveryScenario({ ...base, strategy: "return", cash: 3 })).toBeUndefined();
    const record: RecoveryCase = { productId: "a", condition: "unsafe", available: 4, exposed: 4, options: [] };
    expect(strategyOptions(record).map(({ strategy }) => strategy)).toEqual(["write-off"]);
    expect(strategyOptions({ ...record, condition: "sellable", locationCount: 1 }).find(({ strategy }) => strategy === "transfer")?.status).toBe("unavailable");
  });
});
