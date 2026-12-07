import { beforeEach, describe, expect, it } from "vitest";
import { openDemoStore, type DemoStore } from "../demo-store.js";

// Seeding 8 weeks of sample sales takes over 10 s when the whole suite runs in parallel.
const SEED_TIMEOUT = 60_000;

let store: DemoStore;
beforeEach(async () => {
  store = await openDemoStore();
}, SEED_TIMEOUT);

describe("Staff: today's Bake Plan", () => {
  it("lists every product at its planned number, with no price", async () => {
    const plan = await store.staff("Aina").bakePlan();

    expect(plan.confirmed).toBe(false);
    expect(plan.items.map((i) => i.product)).toContain("Kaya roll");
    expect(plan.items).toHaveLength(6);
    expect(plan.items.every((i) => i.planned > 0)).toBe(true);
    expect(JSON.stringify(plan)).not.toMatch(/price|RM\s?\d/i);
  });

  it("refuses a changed number without a reason, and keeps the plan unconfirmed", async () => {
    const staff = store.staff("Aina");
    const kaya = (await staff.bakePlan()).items.find((i) => i.product === "Kaya roll")!;

    await expect(staff.confirmBakePlan({ "Kaya roll": { actual: kaya.planned - 5, reason: "" } })).rejects.toThrow(/reason/i);
    expect((await staff.bakePlan()).confirmed).toBe(false);
  });

  it("records what was really baked: planned for the rest, the changed number where it differed", async () => {
    const staff = store.staff("Aina");
    const before = await staff.bakePlan();
    const kaya = before.items.find((i) => i.product === "Kaya roll")!;

    await staff.confirmBakePlan({ "Kaya roll": { actual: kaya.planned - 5, reason: "Ran out" } });

    const after = await staff.bakePlan();
    expect(after.confirmed).toBe(true);
    expect(after.items.find((i) => i.product === "Kaya roll")!.actual).toBe(kaya.planned - 5);
    const tart = after.items.find((i) => i.product === "Egg tart")!;
    expect(tart.actual).toBe(tart.planned);
    expect((await staff.home()).bakePlan.confirmed).toBe(true);
  });
});
