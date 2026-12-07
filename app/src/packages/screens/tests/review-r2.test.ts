import { beforeEach, describe, expect, it } from "vitest";
import { type StaffDelivery, type StaffReceiving } from "../index.js";
import { openDemoStore, type DemoStore } from "../demo-store.js";

// Seeding 8 weeks of sample sales takes over 10 s when the whole suite runs in parallel.
const SEED_TIMEOUT = 60_000;

let store: DemoStore;
let r: StaffReceiving;
beforeEach(async () => {
  store = await openDemoStore();
  r = store.staff("Aina").receiving;
}, SEED_TIMEOUT);

const line = (d: StaffDelivery, name: string) => d.lines.find((l) => l.ingredient === name)!;

describe("use-first after throwing away (review r2 I-B)", () => {
  it("a lot thrown away to nothing leaves the list, even after baking used part of it", async () => {
    const staff = store.staff("Aina");
    await staff.confirmBakePlan({});
    const left = (await store.owner().onHand()).Cream!;
    // Exactly what is left. (A crumb under 0.1 left by a rounder amount stays on the list: Staff
    // screens may not read quantities to hide it; backend gap in the r5 handoff, expiringSoon.)
    const lot = (await staff.home()).useFirst.find((l) => l.ingredient === "Cream")!;
    await staff.throwAway({ ingredient: "Cream", quantity: Math.round(left * 100) / 100, reason: "Spoiled in shop", expiryDate: lot.expiryDate });
    expect((await staff.home()).useFirst.find((l) => l.ingredient === "Cream")).toBeUndefined();
  });

  it("more than is there is refused in words, so Staff learn nothing but 'too much' (Q27)", async () => {
    const refused = await store.staff("Aina").throwAway({ ingredient: "Cream", quantity: 50, reason: "Expired" }).catch((e: Error) => e.message);
    expect(refused).toMatch(/more than the shop has/);
    expect(refused).not.toMatch(/\d/);
  });

  it("pieces are thrown away whole", async () => {
    await expect(store.staff("Aina").throwAway({ ingredient: "Eggs", quantity: 0.37, reason: "Dropped" })).rejects.toThrow(/whole/);
  });
});

describe("Owner sees units on Waste (review r2 nit 5)", () => {
  it("each Waste line carries its unit", async () => {
    await store.staff("Aina").throwAway({ ingredient: "Cream", quantity: 0.5, reason: "Expired" });
    expect((await store.owner().wasteToday())[0]).toMatchObject({ ingredient: "Cream", unit: "l" });
  });
});

describe("receiving refuses input no phone would send (review r2 I-E, nits 1–3)", () => {
  it("only this Delivery's sample photos or a camera photo name are accepted", async () => {
    await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    await expect(r.photographGoods("ladang-telur", "x".repeat(900_000))).rejects.toThrow(/photo/i);
    await expect(r.photographGoods("ladang-telur", "cream-goods.jpg")).rejects.toThrow(/photo/i);
    await expect(r.photographGoods("ladang-telur", "camera-1764400000000.jpg")).resolves.toBeTruthy();
  });

  it("keeps at most the last 5 goods photos", async () => {
    await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    let d!: StaffDelivery;
    for (let i = 0; i < 8; i++) d = await r.photographGoods("ladang-telur", `camera-${i}.jpg`);
    expect(d.goodsPhotos).toHaveLength(5);
    expect(d.goodsPhotos.at(-1)).toBe("camera-7.jpg");
  });

  it("an absurd quantity is refused in words, not a database error", async () => {
    await expect(r.addItem("ladang-telur", { ingredient: "Butter", quantity: 1e15 })).rejects.toThrow(/too many|at most/i);
    await expect(r.addItem("ladang-telur", { ingredient: "Eggs", quantity: 2.5 })).rejects.toThrow(/whole/i);
  });

  it("dates that do not exist or are years away are refused in words", async () => {
    const d = await r.readInvoice("dairy-segar", "cream-invoice.jpg");
    const id = line(d, "Cream").id;
    await expect(r.setExpiry("dairy-segar", id, "2026-02-31")).rejects.toThrow(/real date/);
    await expect(r.setExpiry("dairy-segar", id, "9999-12-31")).rejects.toThrow(/years/);
  });

  it("a Delivery with an item expired on arrival and accepted cannot be closed", async () => {
    let d = await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    const id = line(d, "Eggs").id;
    await r.photographGoods("ladang-telur", "eggs-goods.jpg");
    await r.decide("ladang-telur", id, 0);
    d = await r.setExpiry("ladang-telur", id, "2026-11-01");
    expect(line(d, "Eggs").expiredOnArrival).toBe(true);
    await r.decide("ladang-telur", id, 0);
    await expect(r.close("ladang-telur", {})).rejects.toThrow(/expired/i);
  });
});

describe("Bake Plan names what ran short (review r1 N11)", () => {
  it("after confirming, shortOf lists exactly the ingredients now below zero, names only", async () => {
    const staff = store.staff("Aina");
    expect((await staff.bakePlan()).shortOf).toEqual([]);
    const [first] = (await staff.bakePlan()).items;
    await staff.confirmBakePlan({ [first!.product]: { actual: first!.planned * 20, reason: "Ran out" } });
    const below = Object.entries(await store.owner().onHand()).filter(([, q]) => q < 0).map(([n]) => n).sort();
    const plan = await staff.bakePlan();
    expect(below.length).toBeGreaterThan(0);
    expect(plan.shortOf).toEqual(below);
    expect(JSON.stringify(plan.shortOf)).not.toMatch(/\d/);
  });
});
