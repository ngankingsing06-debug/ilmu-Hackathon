import { beforeEach, describe, expect, it } from "vitest";
import { openDemoStore, type DemoStore } from "../index.js";

// Seeding 8 weeks of sample sales takes over 10 s when the whole suite runs in parallel.
const SEED_TIMEOUT = 60_000;

let store: DemoStore;
beforeEach(async () => {
  store = await openDemoStore();
}, SEED_TIMEOUT);

/** Staff never see quantities (Q27): the test reads what is left as the Owner. */
const cream = async () => ({ remaining: (await store.owner().onHand()).Cream });

describe("Staff: throw away from the use-first list", () => {
  it("records the Waste: less left to use, and the Owner sees it with its reason", async () => {
    await store.staff("Aina").throwAway({ ingredient: "Cream", quantity: 1, reason: "Spoiled in shop" });

    expect((await cream())!.remaining).toBe(2);
    const waste = await store.owner().wasteToday();
    expect(waste).toContainEqual(expect.objectContaining({ ingredient: "Cream", quantity: 1, reasons: ["Spoiled in shop"] }));
  });

  it("refuses without a reason", async () => {
    await expect(store.staff("Aina").throwAway({ ingredient: "Cream", quantity: 1, reason: "" })).rejects.toThrow(/reason/i);
    expect((await cream())!.remaining).toBe(3);
  });

  it("refuses more than what is left", async () => {
    await expect(store.staff("Aina").throwAway({ ingredient: "Cream", quantity: 4, reason: "Expired" })).rejects.toThrow();
    expect((await cream())!.remaining).toBe(3);
  });
});
