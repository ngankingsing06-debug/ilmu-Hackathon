import { describe, expect, it } from "vitest";
import { promotionScenario } from "./promotion-simulator";

const primary = { units: 1, unitPrice: 10, unitCost: 5, eligibleStock: 12 };
const inputs = { items: [primary], exposedPrimaryUnits: 12, operatingCost: 0, minorUnits: 2 };

describe("promotion scenarios", () => {
  it("separates the cost of sold stock from potential write-off", () => {
    const base = promotionScenario({ ...inputs, price: 10, sold: 4 });
    const offer = promotionScenario({ ...inputs, price: 7, sold: 10 });
    expect(base).toMatchObject({ revenue: 40, cost: 20, profit: 20, writeOff: 40, contribution: -20 });
    expect(offer).toMatchObject({ revenue: 70, cost: 50, profit: 20, writeOff: 10, contribution: 10, breakEven: 9, remainingPrimaryUnits: 2, customerDiscount: 30 });
  });

  it("enforces offer capacity, discounts and sellable exposures", () => {
    const bundle = { ...inputs, items: [primary, { units: 2, unitPrice: 3, unitCost: 1, eligibleStock: 5 }] };
    expect(promotionScenario({ ...bundle, price: 14, sold: 2 })?.capacity).toBe(2);
    expect(promotionScenario({ ...bundle, price: 14, sold: 3 })).toBeUndefined();
    expect(promotionScenario({ ...bundle, price: 17, sold: 2 })).toBeUndefined();
    expect(promotionScenario({ ...inputs, exposedPrimaryUnits: 13, price: 7, sold: 2 })).toBeUndefined();
  });

  it("checks break-even before and after saleable expiry stock is depleted", () => {
    expect(promotionScenario({ ...inputs, exposedPrimaryUnits: 6, price: 4, sold: 6 })?.breakEven).toBeUndefined();
    expect(promotionScenario({ ...inputs, exposedPrimaryUnits: 6, operatingCost: 2, price: 9, sold: 6 })?.breakEven).toBe(4);
    expect(promotionScenario({ ...inputs, exposedPrimaryUnits: 0, operatingCost: 20, price: 7, sold: 10 })?.breakEven).toBe(10);
  });
});
