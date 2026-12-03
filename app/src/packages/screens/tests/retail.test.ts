import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openDemoStore, type DemoStore } from "../index.js";

const flour = "Baker's Choice Cake Flour 1 kg";
const cream = "Dairy Segar Whipping Cream 1 L";
const header = "receipt_id,sold_at,product,quantity,unit_price";
const receipt = (id: string, date: string, count: number) => `${id},${date}T09:15:00+08:00,${flour},${count},7.90`;

describe("Stockvia retail screens and stock ledger", () => {
  let store: DemoStore;
  beforeAll(async () => { store = await openDemoStore({ retail: true }); });
  afterAll(async () => { await store?.close(); });

  it("posts only newly imported sales after the stock count, including when retried concurrently", async () => {
    const owner = store.owner();
    const opening = (await owner.onHand())[flour]!;
    const csv = [header, receipt("history", "2026-11-29", 3), receipt("today", store.today, 4)].join("\n");
    const results = await Promise.all([owner.importPos(csv), owner.importPos(csv)]);
    expect(results.reduce((sum, result) => sum + result.receipts, 0)).toBe(2);
    expect((await owner.onHand())[flour]).toBe(opening - 4);

    const changed = await owner.importPos([header, receipt("today", store.today, 6)].join("\n"));
    expect(changed.changedReceipts).toEqual(["today"]);
    expect((await owner.onHand())[flour]).toBe(opening - 4);
  });

  it("uses retail demand and case sizes, and leaves stock alone when Owner edits or Staff counts", async () => {
    const owner = store.owner();
    const before = await owner.onHand();
    const plan = await owner.tomorrowPlan();
    expect(plan.items.find((line) => line.product === flour)?.planned).toBeGreaterThan(0);
    await owner.setPlanned(flour, 120);
    const buy = await owner.whatToBuy();
    const line = buy.orders.flatMap((order) => order.lines).find((line) => line.ingredient === flour)!;
    expect(line.quantity % line.packSize).toBe(0);
    expect(line.explanation).toContain("120");
    await expect(owner.setBuyQuantity(line.id, line.quantity + 1)).rejects.toThrow(/whole number of supplier cases/);
    await owner.setBuyQuantity(line.id, line.quantity + line.packSize);
    await store.staff("Aina").confirmBakePlan({ [flour]: { actual: 16, reason: "Shelf gap" } });
    expect(await owner.onHand()).toEqual(before);
    expect((await owner.today()).staffChanges).toContainEqual(expect.objectContaining({ product: flour, actual: 16, by: "Aina" }));
    expect((await owner.messages()).messages.find((message) => message.kind === "order")?.text).toContain("Stockvia Ingredients");
    expect((await owner.messages()).messages.some((message) => message.kind === "price" && message.supplier === "Kilang Tepung Maju")).toBe(false);
    const recent = (await owner.today()).sellOuts.items.find((item) => item.product === flour)!;
    expect(recent.missed).toBeGreaterThan(0);
    expect((await owner.sellOut(flour, recent.date))?.switchedTo?.product).toBe("Mill House Cake Flour 1 kg");
  });

  it("manually receives only accepted, dated packs and keeps rejected packs out of stock", async () => {
    const owner = store.owner();
    const staff = store.staff("Mei Ling");
    const receiving = staff.receiving;
    const before = (await owner.onHand())[flour]!;
    await expect(receiving.readInvoice("tepung-maju", "demo.jpg")).rejects.toThrow(/by hand/);
    const counted = await receiving.skipInvoice("tepung-maju");
    const line = counted.lines[0]!;
    expect(line.arrived).toBeNull();
    await receiving.chooseArrived("tepung-maju", line.id, 22);
    await receiving.decide("tepung-maju", line.id, 2);
    await expect(receiving.close("tepung-maju", { [line.id]: "later" })).rejects.toThrow(/expiry date/);
    await receiving.setExpiry("tepung-maju", line.id, "2026-11-29");
    await expect(receiving.close("tepung-maju", { [line.id]: "later" })).rejects.toThrow(/expired/);
    await receiving.setExpiry("tepung-maju", line.id, "2027-04-30");
    await receiving.close("tepung-maju", { [line.id]: "later" });
    await expect(receiving.close("tepung-maju", { [line.id]: "later" })).rejects.toThrow(/closed/i);
    expect((await owner.onHand())[flour]).toBe(before + 20);
    expect((await owner.today()).returnsToSend).toContainEqual(expect.objectContaining({ ingredient: flour, quantity: 2 }));
    expect((await staff.home()).useFirst.find((item) => item.ingredient === cream)).not.toHaveProperty("remaining");
  });

  it("recalculates replenishment after a supplier declines an inbound order", async () => {
    const owner = store.owner();
    await owner.setPlanned(flour, 160);
    const flourLine = async () => (await owner.whatToBuy()).orders.flatMap((order) => order.lines).find((line) => line.ingredient === flour);
    const quantity = (await flourLine())?.quantity;
    expect(quantity).toBeGreaterThan(0);
    const draft = (await owner.messages()).messages.find((message) => message.kind === "order" && message.supplier === "Kilang Tepung Maju")!;
    await owner.markSent(draft.id);
    await owner.setPlanned(flour, 160);
    expect(await flourLine()).toBeUndefined();
    await owner.recordReply(Number(draft.id.split(":")[1]), "declined");
    expect((await flourLine())?.quantity).toBe(quantity);
  });
});
