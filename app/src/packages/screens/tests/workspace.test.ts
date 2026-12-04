import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDemoStore, type DemoStore } from "../index.js";

describe("Owner Manage workspace", () => {
  let store: DemoStore;
  beforeAll(async () => { store = await openDemoStore({ retail: true }); });
  afterAll(async () => { await store?.close(); });

  it("reads the actual merchandise and remaining expiry batches from the retail ledger", async () => {
    const owner = store.owner();
    const catalog = await owner.workspace.catalog();
    const cream = catalog.find((item) => item.name.includes("Whipping Cream"))!;
    expect(cream.brand).toBe("Dairy Segar");
    expect(cream.packaging).toBe("1 L");
    expect(cream.onHand).toBe((await owner.onHand())[cream.item]);
    expect(cream.batches[0]).toMatchObject({ date: "2026-12-03", count: cream.onHand });
    expect(catalog.filter((item) => item.variant === "Cake flour")).toHaveLength(2);
    expect((await owner.workspace.alerts()).some((alert) => alert.kind === "expiry" && alert.subject === cream.name)).toBe(true);
    // The demo shop opens with today's sales in (review 2026-12-04 r3, I1): nothing to sync.
    expect((await owner.workspace.alerts()).some((alert) => alert.kind === "sync")).toBe(false);
  });

  it("reports recorded sales, existing insights, and prior CSV attempts without reposting stock", async () => {
    const owner = store.owner();
    const at = "2026-12-02T12:30:00Z";
    expect((await owner.workspace.integration()).products).toContainEqual({
      posName: "Dairy Segar Whipping Cream 1 L", stockName: "Dairy Segar Whipping Cream 1 L",
    });
    await expect(owner.importPos("product,quantity\nCream,42", undefined, at)).rejects.toThrow();
    expect((await owner.workspace.integration()).attempts[0]).toMatchObject({ at, source: "csv", error: expect.any(String) });
    const sales = await owner.importSamplePos(at);
    const stock = await owner.onHand();
    const report = await owner.workspace.reports(28);
    // Today's sample export is already in at open: importing it again adds nothing.
    expect([sales.receipts, sales.duplicates]).toEqual([0, 192]);
    expect(report.daily.find((line) => line.date === store.today)?.receipts).toBe(192);
    expect(report.insights.bundles.length).toBeGreaterThan(0);
    expect(report.insights.substitutions.length).toBeGreaterThan(0);
    expect(report.insights.declines.length).toBeGreaterThan(0);
    expect(report.losses.length).toBeGreaterThan(0);
    expect(await owner.onHand()).toEqual(stock);
    expect((await owner.workspace.integration()).attempts[0]).toMatchObject({ at, source: "sample", result: { receipts: sales.receipts } });
  });
});
