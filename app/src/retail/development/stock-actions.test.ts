import { describe, expect, it } from "vitest";
import { recoveryCase } from "../stock-optimization";
import { createDemoState, inventoryRows } from "./model";
import { sampleRecoveryCase, sampleStockActions } from "./stock-actions";
import { DEMO_TODAY, shiftDate } from "./retail-types";

describe("sample stock actions", () => {
  it("finds separate safety and expiry actions without requiring a selected SKU", () => {
    const state = createDemoState();
    const actions = sampleStockActions(state);
    const expired = state.batches.filter((batch) => batch.quantity > 0 && batch.expiry && batch.expiry < DEMO_TODAY);
    expect(expired.length).toBeGreaterThan(0);
    expect(actions.filter(({ problem }) => problem === "Expired").map(({ record }) => record.batchId).sort())
      .toEqual(expired.map(({ id }) => id).sort());
    expect(actions[0]?.problem).toBe("Expired");
    expect(actions.filter(({ problem }) => problem === "Expiring soon").length).toBeGreaterThan(0);
    expect(actions.every(({ record }) => recoveryCase.safeParse(record).success)).toBe(true);
  });

  it("allocates same-day demand across lots only once and keeps money distinct from quantity", () => {
    const state = createDemoState();
    const row = inventoryRows(state).find(({ batches }) => batches.length > 0)!;
    const initial = row.batches[0]!;
    const expiry = shiftDate(DEMO_TODAY, 2);
    const first = { ...initial, id: "a", expiry, quantity: 6 };
    const second = { ...initial, id: "b", expiry, quantity: 6 };
    const testRow = { ...row, batches: [second, first] };
    const a = sampleRecoveryCase(testRow, first.id, 4)!;
    const b = sampleRecoveryCase(testRow, second.id, 4)!;
    expect(a.forecastSellThrough).toBe(6);
    expect(b.forecastSellThrough).toBe(2);
    expect(b.recommendation?.estimated?.wasteAvoided).toBe(2);
    expect(b.recommendation?.baselineLoss).toBe(Math.round(4 * row.product.cost * 100) / 100);
    expect(sampleRecoveryCase(testRow, "missing", 4)).toBeUndefined();
  });
});
