import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDemoStore, type DemoStore } from "../demo-store.js";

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

  it("uses date and product scopes without changing established insight windows", async () => {
    const owner = store.owner();
    const date = { range: "custom", from: "2026-11-26", to: "2026-11-29" };
    const all = await owner.workspace.reports(date);
    expect(all.period).toEqual({ from: date.from, to: date.to });
    expect(all.previousPeriod).toEqual({ from: "2026-11-22", to: "2026-11-25" });
    const sku = all.products.find(({ name }) => name.startsWith("Baker's Choice"))!;
    const one = await owner.workspace.reports({ ...date, scope: "product:" + sku.id });
    const category = await owner.workspace.reports({ ...date, scope: "category:" + sku.category });
    expect(one.daily.map(day => day.date)).toEqual(all.daily.map(day => day.date));
    expect(one.daily[0]!.units).toBeGreaterThan(0);
    expect(one.daily[0]!.units).toBeLessThan(category.daily[0]!.units);
    expect(category.daily[0]!.units).toBeLessThan(all.daily[0]!.units);
    expect(one.insights).toEqual(all.insights);
    expect((await owner.workspace.reports({ range: "custom", from: "2026-02-30", to: date.to })).selection.error).toBeTruthy();
  });

  it("offers 7 days, 1 month, 6 months and 1 year, counted back from today by the calendar; 1 month by default (pic/reports-trend/06)", async () => {
    const owner = store.owner();
    const period = async (range?: string) => {
      const report = await owner.workspace.reports(range ? { range } : {});
      return [report.selection.range, report.period.from, report.period.to];
    };
    // The demo's today is Mon 30 Nov 2026.
    expect(await period()).toEqual(["1m", "2026-10-31", "2026-11-30"]);
    expect(await period("1m")).toEqual(["1m", "2026-10-31", "2026-11-30"]);
    expect(await period("6m")).toEqual(["6m", "2026-05-31", "2026-11-30"]);
    expect(await period("1y")).toEqual(["1y", "2025-12-01", "2026-11-30"]);
    const week = await owner.workspace.reports({ days: "7" });
    expect([week.selection.range, week.period.from]).toEqual(["7", "2026-11-24"]);
    // The previous period is as long as the chosen one: last year for 1 year.
    expect((await owner.workspace.reports({ range: "1y" })).previousPeriod).toEqual({ from: "2024-12-01", to: "2025-11-30" });
  });
});
