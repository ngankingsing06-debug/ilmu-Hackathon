import { beforeEach, describe, expect, it } from "vitest";
import { openDemoStore, type DemoStore } from "../demo-store.js";

// Seeding 8 weeks of sample sales takes over 10 s when the whole suite runs in parallel.
const SEED_TIMEOUT = 60_000;

let store: DemoStore;
beforeEach(async () => {
  store = await openDemoStore();
  await store.owner().importSamplePos();
}, SEED_TIMEOUT);

describe("Tomorrow's Bake Plan (ticket 09, pic/05 screen 1)", () => {
  it("is planned by the system with its reasons, next to last week's number", async () => {
    const plan = await store.owner().tomorrowPlan();
    const kaya = plan.items.find((i) => i.product === "Kaya roll")!;

    expect(plan.date).toBe("2026-12-01");
    expect(kaya).toMatchObject({ planned: 46, suggested: 46, lastWeek: 38 });
    expect(kaya.reason).toMatch(/Sold out early on 3 of the last 4 Tuesdays/);
  });

  it("the Owner's change is saved and keeps the suggestion and the cost of one, for the consequence line", async () => {
    const plan = await store.owner().setPlanned("Egg tart", 40);
    const tart = plan.items.find((i) => i.product === "Egg tart")!;

    expect(tart).toMatchObject({ planned: 40, suggested: 45 });
    // Flour .03×3.20 + Butter .015×18.50 + Eggs 1×0.45 + Sugar .01×2.80 + Cream .02×12.50
    expect(tart.costPerUnit).toBeCloseTo(1.1015, 4);
    expect((await store.owner().tomorrowPlan()).items.find((i) => i.product === "Egg tart")!.planned).toBe(40);
  });

  it("refuses a number that is not whole or a product not on the plan", async () => {
    await expect(store.owner().setPlanned("Egg tart", 2.5)).rejects.toThrow(/whole number/);
    await expect(store.owner().setPlanned("toString", 4)).rejects.toThrow(/not on tomorrow/);
  });
});

describe("What to buy (ticket 09, pic/05 screen 2)", () => {
  it("one draft order per Supplier, each line with its formula, and a total", async () => {
    const buy = await store.owner().whatToBuy();
    const dairy = buy.orders.find((o) => o.supplier === "Dairy Segar")!;

    expect(buy.orders.map((o) => o.supplier)).toEqual(["Dairy Segar", "Kedai Runcit Hock", "Kilang Tepung Maju", "Ladang Telur"]);
    expect(dairy.lines).toEqual([expect.objectContaining({ ingredient: "Butter", quantity: 5, suggested: 5, packSize: 1, unitPrice: 18.5 })]);
    expect(dairy.lines[0]!.explanation).toMatch(/buffer 2 kg .* in stock .* on the way = .* → 5 × 1 kg/);
    expect(buy.total).toBe(244);
    expect(buy.orders.find((o) => o.supplier === "Kilang Tepung Maju")!.contract).toBe(true);
    expect(buy.short.map((s) => s.ingredient).sort()).toEqual(["Butter", "Eggs", "Flour"]);
  });

  it("changing a quantity changes the total; the suggestion stays for 'you changed'", async () => {
    const butter = (await store.owner().whatToBuy()).orders[0]!.lines[0]!;
    const buy = await store.owner().setBuyQuantity(butter.id, 6);

    expect(buy.orders[0]!.lines[0]).toMatchObject({ quantity: 6, suggested: 5 });
    expect(buy.total).toBe(262.5);
    // Opening it again keeps the edit (nothing in the plan changed).
    expect((await store.owner().whatToBuy()).total).toBe(262.5);
  });

  it("a change to tomorrow's plan suggests the orders again", async () => {
    const before = (await store.owner().whatToBuy()).total!;
    await store.owner().setPlanned("Kaya roll", 200);
    expect((await store.owner().whatToBuy()).total!).toBeGreaterThan(before);
  });

  it("refuses a negative quantity or a line that is not in tonight's orders", async () => {
    const butter = (await store.owner().whatToBuy()).orders[0]!.lines[0]!;
    await expect(store.owner().setBuyQuantity(butter.id, -1)).rejects.toThrow();
    await expect(store.owner().setBuyQuantity(999_999, 1)).rejects.toThrow(/no longer/);
  });
});

describe("Messages, send, tracking (ticket 09, pic/05 screen 3, pic/06)", () => {
  it("drafts an order per Supplier and a price request, never to the Contract Supplier", async () => {
    const { messages, demo } = await store.owner().messages();

    expect(demo).toBe(true);
    expect(messages.map((m) => `${m.kind} ${m.supplier}`)).toEqual([
      "order Dairy Segar",
      "order Kedai Runcit Hock",
      "order Kilang Tepung Maju",
      "order Ladang Telur",
      "price Dairy Segar",
    ]);
    const price = messages.find((m) => m.kind === "price")!;
    expect(price.note).toMatch(/Kedai Runcit Hock quoted RM 17.20/);
    expect(price.text).not.toMatch(/Kedai Runcit Hock/);
    expect(messages.every((m) => m.link.startsWith("https://wa.me/6011100000") && m.on && !m.skipped)).toBe(true);
  });

  it("an edited text goes into the WhatsApp link, encoded; a switched-off message stays off", async () => {
    const order = (await store.owner().messages()).messages[0]!;
    const edited = (await store.owner().editMessage(order.id, "Hi & thanks: 5 kg butter?")).messages[0]!;
    expect(edited.text).toBe("Hi & thanks: 5 kg butter?");
    expect(edited.link).toBe("https://wa.me/60111000002?text=Hi%20%26%20thanks%3A%205%20kg%20butter%3F");

    const off = (await store.owner().switchMessage(order.id, false)).messages[0]!;
    expect(off.on).toBe(false);
    await expect(store.owner().editMessage(order.id, "   ")).rejects.toThrow(/words/);
    await expect(store.owner().switchMessage("order:999999", true)).rejects.toThrow(/no longer/);
  });

  it("Mark as sent makes the order sent; a skipped one stays a draft marked Not sent; tracking counts both", async () => {
    const [first, second] = (await store.owner().messages()).messages;
    await store.owner().markSent(first!.id);
    await store.owner().skipMessage(second!.id);

    const left = (await store.owner().messages()).messages;
    expect(left.map((m) => m.id)).not.toContain(first!.id);
    expect(left.find((m) => m.id === second!.id)!.skipped).toBe(true);

    const tracking = await store.owner().tracking();
    expect(tracking).toMatchObject({ sentTonight: 1, skippedTonight: 1 });
    expect(tracking.orders).toEqual([expect.objectContaining({ supplier: "Dairy Segar", status: "sent", reply: null, paid: false })]);
    // A sent order is no longer in What to buy.
    expect((await store.owner().whatToBuy()).orders.map((o) => o.supplier)).not.toContain("Dairy Segar");
  });

  it("the price request survives sending the same Supplier's order first (the send flow goes in order)", async () => {
    const all = (await store.owner().messages()).messages;
    const price = all.find((m) => m.kind === "price")!;
    await store.owner().markSent(all.find((m) => m.kind === "order" && m.supplier === price.supplier)!.id);

    expect((await store.owner().messages()).messages.map((m) => m.id)).toContain(price.id);
    await store.owner().markSent(price.id);
    expect((await store.owner().messages()).messages.map((m) => m.id)).not.toContain(price.id);
    expect((await store.owner().tracking()).sentTonight).toBe(2);
  });

  it("the Supplier's reply is recorded; Declined cancels the order; a paid order shows paid", async () => {
    const ids = (await store.owner().messages()).messages.filter((m) => m.kind === "order").map((m) => m.id);
    for (const id of ids) await store.owner().markSent(id);
    let [a, b] = (await store.owner().tracking()).orders;
    await store.owner().recordReply(a!.id, "agreed");
    await store.owner().markPaid(a!.id);
    const tracking = await store.owner().recordReply(b!.id, "declined");
    [a, b] = tracking.orders;

    expect(a).toMatchObject({ reply: "agreed", paid: true });
    expect(b).toMatchObject({ reply: "declined", status: "cancelled" });
    await expect(store.owner().recordReply(a!.id, "nonsense" as never)).rejects.toThrow(/Pick/);
  });

  it("a Return claim is drafted, sent as requested, and its outcome recorded", async () => {
    const r = store.staff("Aina").receiving;
    await r.open("ladang-telur");
    await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    const line = (await r.photographGoods("ladang-telur", "eggs-goods.jpg")).lines[0]!;
    await r.decide("ladang-telur", line.id, 6);
    await r.close("ladang-telur", { [line.id]: "later" });

    const claim = (await store.owner().messages()).messages.find((m) => m.kind === "return")!;
    expect(claim).toMatchObject({ supplier: "Ladang Telur", amount: 2.7 });
    expect(claim.text).toMatch(/Quantity: 6 pcs/);

    await store.owner().markSent(claim.id);
    let ret = (await store.owner().tracking()).returns[0]!;
    expect(ret).toMatchObject({ status: "requested", onDelivery: false });
    await expect(store.owner().returnOutcome(ret.id, "credited")).resolves.toBeDefined(); // requested → credited is allowed
    ret = (await store.owner().tracking()).returns[0]!;
    expect(ret.status).toBe("credited");
    await expect(store.owner().returnOutcome(ret.id, "ok")).rejects.toThrow(/cannot become/);
  });

  it("owner screens show prices; the staff screens of the same store still do not", async () => {
    await store.owner().messages();
    expect(JSON.stringify(await store.staff("Aina").home())).not.toMatch(/price|RM\s?\d/i);
  });
});
