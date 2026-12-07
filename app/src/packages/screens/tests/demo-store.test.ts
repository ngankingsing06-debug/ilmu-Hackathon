import { beforeAll, describe, expect, it } from "vitest";
import { openDemoStore, type DemoStore } from "../demo-store.js";

// Seeding 8 weeks of sample sales takes over 10 s when the whole suite runs in parallel.
const SEED_TIMEOUT = 60_000;

let store: DemoStore;
beforeAll(async () => {
  store = await openDemoStore();
}, SEED_TIMEOUT);

describe("demo store", () => {
  it("Staff home shows today's bake plan of the sample bakery and never a price", async () => {
    const home = await store.staff("Aina").home();

    expect(home.bakeryName).toBe("Roti Kita Bakery");
    expect(home.staffName).toBe("Aina");
    expect(home.today).toBe("2026-11-30");
    expect(home.bakePlan.products).toBe(6);
    expect(home.bakePlan.total).toBeGreaterThan(0);
    expect(home.useFirst).toContainEqual({ ingredient: "Cream", unit: "l", expiryDate: "2026-12-03", daysLeft: 3 });

    const json = JSON.stringify(home);
    expect(json).not.toMatch(/price|unitPrice|RM\s?\d/i);
  });

  it("Reset throws away what judges did and starts again from the sample data", async () => {
    await store.staff("Aina").confirmBakePlan({});
    expect((await store.staff("Aina").home()).bakePlan.confirmed).toBe(true);

    await store.reset();

    expect((await store.staff("Aina").home()).bakePlan.confirmed).toBe(false);
  });

  it("resets by itself once the data is an hour old, and not before", async () => {
    const seededAt = store.seededAt;
    await store.staff("Aina").confirmBakePlan({});

    expect(await store.resetIfOlderThan(60 * 60_000, seededAt + 59 * 60_000)).toBe(false);
    expect((await store.staff("Aina").home()).bakePlan.confirmed).toBe(true);

    expect(await store.resetIfOlderThan(60 * 60_000, seededAt + 61 * 60_000)).toBe(true);
    expect((await store.staff("Aina").home()).bakePlan.confirmed).toBe(false);
  });
});
