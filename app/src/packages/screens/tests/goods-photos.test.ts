import { beforeEach, describe, expect, it } from "vitest";
import { type StaffDelivery, type StaffReceiving } from "../index.js";
import { openDemoStore } from "../demo-store.js";

// Seeding 8 weeks of sample sales takes over 10 s when the whole suite runs in parallel.
const SEED_TIMEOUT = 60_000;

let r: StaffReceiving;
beforeEach(async () => {
  r = (await openDemoStore()).staff("Aina").receiving;
}, SEED_TIMEOUT);

const eggs = (d: StaffDelivery) => d.lines.find((l) => l.ingredient === "Eggs")!;

// Several goods photos per Delivery (2026-12-08): one is taken off, the lines show what the others show.
describe("taking a goods photo off", () => {
  it("keeps what the other photo found", async () => {
    await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    const cracked = eggs(await r.photographGoods("ladang-telur", "eggs-goods.jpg"));
    await r.photographGoods("ladang-telur", "eggs-goods-blurry.jpg");
    const d = await r.removeGoodsPhoto("ladang-telur", "eggs-goods-blurry.jpg");
    expect(d.goodsPhotos).toEqual(["eggs-goods.jpg"]);
    expect(eggs(d).aiState).toBe("ready");
    expect(eggs(d).ai?.status).toBe(cracked.ai?.status);
  });

  it("forgets what the removed photo found", async () => {
    await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    await r.photographGoods("ladang-telur", "eggs-goods.jpg");
    const d = await r.removeGoodsPhoto("ladang-telur", "eggs-goods.jpg");
    expect(d.goodsPhotos).toEqual([]);
    expect(eggs(d).aiState).toBe("waiting");
    expect(eggs(d).ai).toBeNull();
  });

  it("a photo the Delivery does not have changes nothing", async () => {
    await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    const before = await r.photographGoods("ladang-telur", "eggs-goods.jpg");
    const d = await r.removeGoodsPhoto("ladang-telur", "camera-1.jpg");
    expect(d.goodsPhotos).toEqual(before.goodsPhotos);
    expect(eggs(d).ai).toEqual(eggs(before).ai);
  });
});

describe("how many the goods photos show", () => {
  it("a line sold by the piece gets the photo's count", async () => {
    await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    const d = await r.photographGoods("ladang-telur", "eggs-goods.jpg");
    expect(eggs(d).counted).toEqual({ packs: 300, cases: null, perCase: null });
  });

  it("no photo, no count", async () => {
    const d = await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    expect(eggs(d).counted).toBeNull();
  });

  it("a line sold by the litre gets none: packs are not litres", async () => {
    await r.readInvoice("dairy-segar", "cream-invoice.jpg");
    const d = await r.photographGoods("dairy-segar", "cream-goods.jpg");
    expect(d.lines.find((l) => l.ingredient === "Cream")!.counted).toBeNull();
  });
});

describe("what the AI saw, photo by photo", () => {
  it("each photo carries its own reading, and a later photo does not hide the damage an earlier one showed", async () => {
    await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    await r.photographGoods("ladang-telur", "eggs-goods.jpg");
    const d = await r.photographGoods("ladang-telur", "eggs-goods-blurry.jpg");
    expect(d.photoReadings.map((p) => p.ref)).toEqual(["eggs-goods.jpg", "eggs-goods-blurry.jpg"]);
    expect(d.photoReadings[0]!.items[0]).toMatchObject({ name: "Eggs", onDelivery: true, count: 300, defective: 6, status: "spoiled" });
    expect(eggs(d).ai).toMatchObject({ status: "spoiled", defective: 6 });
  });
});
