import { beforeEach, describe, expect, it } from "vitest";
import { openDemoStore, type DemoStore } from "../demo-store.js";

// Seeding 8 weeks of sample sales takes over 10 s when the whole suite runs in parallel.
const SEED_TIMEOUT = 60_000;

let store: DemoStore;
beforeEach(async () => {
  store = await openDemoStore();
}, SEED_TIMEOUT);

describe("what Staff see matches across screens (review r1 I4, I5)", () => {
  it("after confirming, the home total is what was baked, the same as the Bake Plan screen", async () => {
    const staff = store.staff("Aina");
    const [first] = (await staff.bakePlan()).items;
    await staff.confirmBakePlan({ [first!.product]: { actual: first!.planned - 1, reason: "Ran out" } });

    const plan = await staff.bakePlan();
    const baked = plan.items.reduce((s, i) => s + (i.actual ?? i.planned), 0);
    expect((await staff.home()).bakePlan.total).toBe(baked);
  });

  it("use-first carries the unit for the Throw away step, and no quantity at all (Q27)", async () => {
    const staff = store.staff("Aina");
    await staff.confirmBakePlan({});
    const home = await staff.home();
    const cream = home.useFirst.find((l) => l.ingredient === "Cream")!;
    expect(cream.unit).toBe("l");
    for (const l of home.useFirst) expect(Object.keys(l).sort()).toEqual(["daysLeft", "expiryDate", "ingredient", "unit"]);
  });
});

describe("forged Server Action input is refused in plain words (review r1 N7)", () => {
  it("an ingredient name from the prototype chain is unknown, not a database error", async () => {
    await expect(store.staff("Aina").throwAway({ ingredient: "toString", quantity: 1, reason: "Expired" })).rejects.toThrow(/Unknown ingredient/);
  });

  it("a quantity sent as text is refused", async () => {
    await expect(store.staff("Aina").throwAway({ ingredient: "Cream", quantity: "1" as never, reason: "Expired" })).rejects.toThrow(/at least/);
    const [first] = (await store.staff("Aina").bakePlan()).items;
    await expect(store.staff("Aina").confirmBakePlan({ [first!.product]: { actual: "1" as never, reason: "Ran out" } })).rejects.toThrow(/whole number/);
  });
});

describe("Reset (review r1 I3)", () => {
  it(
    "two Resets at the same time share one: the store works afterwards and the old data is gone",
    async () => {
      await store.staff("Aina").throwAway({ ingredient: "Cream", quantity: 1, reason: "Expired" });
      await Promise.all([store.reset(), store.reset(), store.resetIfOlderThan(-1)]);
      expect(await store.owner().wasteToday()).toEqual([]);
      expect((await store.owner().onHand()).Cream).toBe(3);
    },
    SEED_TIMEOUT,
  );
});
