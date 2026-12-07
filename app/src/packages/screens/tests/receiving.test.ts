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

describe("Staff receiving: today's Deliveries (ticket 05)", () => {
  it("lists what is expected today, not started, with no price anywhere", async () => {
    const today = await r.today();
    expect(today.map((d) => [d.supplier, d.state])).toEqual([
      ["Ladang Telur", "not_started"],
      ["Dairy Segar", "not_started"],
    ]);
    expect(JSON.stringify(today)).not.toMatch(/price|RM/i);
  });

  it("keeps an opened Delivery as a Draft: opening it again finds the same lines", async () => {
    await r.open("dairy-segar");
    await r.readInvoice("dairy-segar", "cream-invoice.jpg");
    const again = await store.staff("Hafiz").receiving.open("dairy-segar");
    expect(again.lines.map((l) => l.ingredient)).toEqual(["Cream"]);
    expect((await r.today()).find((d) => d.key === "dairy-segar")!.state).toBe("in_progress");
  });
});

describe("Staff receiving: invoice (ticket 05)", () => {
  it("compares the invoice with the order and asks Staff to pick when they differ", async () => {
    await r.open("dairy-segar");
    const d = await r.readInvoice("dairy-segar", "cream-invoice.jpg");
    const cream = line(d, "Cream");
    expect([cream.invoiceQuantity, cream.ordered, cream.arrived]).toEqual([6, 7, null]);
    expect(cream.choices).toEqual([6, 7]);
    expect(JSON.stringify(d)).not.toMatch(/price|RM/i);

    const chosen = await r.chooseArrived("dairy-segar", cream.id, 6);
    expect(line(chosen, "Cream").arrived).toBe(6);
  });

  it("takes a counted number that is neither the invoice's nor the order's (Other…, handoff 11), but not a forged one", async () => {
    const d = await r.readInvoice("dairy-segar", "cream-invoice.jpg");
    expect(line(await r.chooseArrived("dairy-segar", line(d, "Cream").id, 5.5), "Cream").arrived).toBe(5.5);
    await expect(r.chooseArrived("dairy-segar", line(d, "Cream").id, 1e9)).rejects.toThrow(/too many/);
    // r7 I-4: a typed count far above both papers is refused; twice the larger one is still allowed.
    await expect(r.chooseArrived("dairy-segar", line(d, "Cream").id, 99999)).rejects.toThrow(/more than twice/);
    expect(line(await r.chooseArrived("dairy-segar", line(d, "Cream").id, 14), "Cream").arrived).toBe(14);
  });

  it("an invoice matching the order needs no choice", async () => {
    const d = await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    expect(line(d, "Eggs")).toMatchObject({ invoiceQuantity: 300, ordered: 300, arrived: 300, choices: [] });
  });

  it("an unreadable photo says so and adds no lines", async () => {
    const d = await r.readInvoice("ladang-telur", "camera-1.jpg");
    expect(d.invoice.unreadable).toBeTruthy();
    expect(d.lines).toEqual([]);
  });

  it("no invoice: lines start from the order", async () => {
    const d = await r.skipInvoice("ladang-telur");
    expect(d.invoice.skipped).toBe(true);
    expect(line(d, "Eggs")).toMatchObject({ invoiceQuantity: null, ordered: 300, arrived: 300 });
  });

  it("an item not on the invoice can be added", async () => {
    await r.readInvoice("dairy-segar", "cream-invoice.jpg");
    const d = await r.addItem("dairy-segar", { ingredient: "Butter", quantity: 2 });
    expect(line(d, "Butter")).toMatchObject({ arrived: 2, ordered: null });
  });
});

describe("Staff receiving: goods and decisions (ticket 06)", () => {
  it("the goods photo gives each item its AI state; a spoiled item comes with the AI's count to reject", async () => {
    await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    const before = await r.open("ladang-telur");
    expect(line(before, "Eggs").aiState).toBe("waiting");

    const d = await r.photographGoods("ladang-telur", "eggs-goods.jpg");
    expect(line(d, "Eggs")).toMatchObject({ aiState: "ready", suggestion: "reject", ai: { status: "spoiled", defective: 6 } });
  });

  it("a photo the AI cannot read turns the item into a manual card", async () => {
    await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    const d = await r.photographGoods("ladang-telur", "eggs-goods-blurry.jpg");
    expect(line(d, "Eggs")).toMatchObject({ aiState: "failed", suggestion: "check", ai: null });
  });

  it("one fresh-looking item per Delivery is the Spot Check", async () => {
    const d0 = await r.readInvoice("dairy-segar", "cream-invoice.jpg");
    await r.chooseArrived("dairy-segar", line(d0, "Cream").id, 6);
    const d = await r.photographGoods("dairy-segar", "cream-goods.jpg");
    expect(line(d, "Cream")).toMatchObject({ suggestion: "accept", spotCheck: true });
  });

  it("deciding records accepted and rejected; an undecided quantity cannot be decided", async () => {
    const d0 = await r.readInvoice("dairy-segar", "cream-invoice.jpg");
    await expect(r.decide("dairy-segar", line(d0, "Cream").id, 0)).rejects.toThrow(/arrived/i);

    const e0 = await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    const e = await r.decide("ladang-telur", line(e0, "Eggs").id, 6);
    expect(line(e, "Eggs").decided).toEqual({ accepted: 294, rejected: 6 });
  });
});

describe("Staff receiving: labels, summary and close (ticket 07)", () => {
  async function creamDecided() {
    const d0 = await r.readInvoice("dairy-segar", "cream-invoice.jpg");
    const id = line(d0, "Cream").id;
    await r.chooseArrived("dairy-segar", id, 6);
    await r.photographGoods("dairy-segar", "cream-goods.jpg");
    await r.decide("dairy-segar", id, 0);
    return id;
  }

  it("reads the expiry label, or takes a typed date", async () => {
    const id = await creamDecided();
    const { legible, delivery } = await r.readLabel("dairy-segar", id, "cream-label.jpg");
    expect(legible).toBe(true);
    expect(line(delivery, "Cream").expiryDate).toBe("2026-12-06");

    const unreadable = await r.readLabel("dairy-segar", id, "camera-2.jpg");
    expect(unreadable.legible).toBe(false);
    const typed = await r.setExpiry("dairy-segar", id, "2026-12-07");
    expect(line(typed, "Cream").expiryDate).toBe("2026-12-07");
  });

  it("a date before today sends the item back to be decided again", async () => {
    const id = await creamDecided();
    const d = await r.setExpiry("dairy-segar", id, "2026-11-20");
    expect(line(d, "Cream")).toMatchObject({ expiredOnArrival: true, decided: null });
  });

  it("closing needs every item decided and a return method for each rejected item", async () => {
    const e0 = await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    const eggs = line(e0, "Eggs").id;
    await r.photographGoods("ladang-telur", "eggs-goods.jpg");
    await expect(r.close("ladang-telur", {})).rejects.toThrow(/decide/i);

    await r.decide("ladang-telur", eggs, 6);
    await expect(r.close("ladang-telur", {})).rejects.toThrow(/back to driver|claim later/i);

    const before = (await store.owner().home()).today;
    expect(before).toBe("2026-11-30");
    const done = await r.close("ladang-telur", { [eggs]: "later" });
    expect(done.closed).toBe(true);
    expect(done.operatingSeconds).toBeGreaterThanOrEqual(0);
    expect((await r.today()).find((d) => d.key === "ladang-telur")!.state).toBe("done");

    const drafts = await store.owner().returnDrafts();
    expect(drafts).toContainEqual(expect.objectContaining({ supplier: "Ladang Telur", ingredient: "Eggs", quantity: 6 }));
  });

  it("accepted goods go into stock with their expiry date", async () => {
    const id = await creamDecided();
    await r.setExpiry("dairy-segar", id, "2026-12-06");
    await r.close("dairy-segar", {});
    const cream = (await store.staff("Aina").home()).useFirst.filter((l) => l.ingredient === "Cream");
    // The 3 l opening lot still expires on 3 Dec; the new 6 l lot (6 Dec) is outside the 3-day use-first window.
    expect(cream.map((l) => l.expiryDate)).toEqual(["2026-12-03"]);
    expect(await store.owner().onHand()).toMatchObject({ Cream: 9 });
  });
});
