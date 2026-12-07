import { beforeEach, describe, expect, it } from "vitest";
import { openDemoStore, type DemoStore } from "../demo-store.js";

// Seeding 8 weeks of sample sales takes over 10 s when the whole suite runs in parallel.
const SEED_TIMEOUT = 60_000;

let store: DemoStore;
beforeEach(async () => {
  store = await openDemoStore();
}, SEED_TIMEOUT);

/** Staff receive the eggs (6 cracked) and choose what happens to the rejected ones. */
async function receiveEggs(method: "driver" | "later") {
  const r = store.staff("Aina").receiving;
  await r.open("ladang-telur");
  await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
  const d = await r.photographGoods("ladang-telur", "eggs-goods.jpg");
  const line = d.lines[0]!;
  await r.decide("ladang-telur", line.id, 6);
  await r.setExpiry("ladang-telur", line.id, "2026-12-20");
  await r.close("ladang-telur", { [line.id]: method });
}

describe("Owner Today (ticket 08)", () => {
  it("before the POS export is in: no sales numbers, and last week's Sell-out stands in for today's", async () => {
    const today = await store.owner().today();

    expect(today.posSynced).toBe(false);
    expect(today.sales).toBeNull();
    expect(today.sellOuts.scope).toBe("recent");
    // The planted Tuesday Sell-out: 38 baked, gone at 15:42; about 56 wanted.
    expect(today.sellOuts.items).toContainEqual(
      expect.objectContaining({ product: "Kaya roll", date: "2026-11-24", soldOutAt: "15:42", sold: 38, missed: 18, missedValue: 50.4 }),
    );
    expect(today.checks).toEqual({ deliveries: 0, expected: 2, items: 0, byHand: 0, overruled: 0 });
  });

  it("the sample POS export syncs today's sales", async () => {
    const result = await store.owner().importSamplePos();
    expect(result.receipts).toBe(192);

    const today = await store.owner().today();
    expect(today.posSynced).toBe(true);
    expect(today.sales).toEqual({ revenue: 663.3, units: 216, baked: null });
  });

  it("an uploaded file without the POS columns is refused in words", async () => {
    await expect(store.owner().importPos("name,amount\nx,1\n")).rejects.toThrow(/missing the columns/);
    expect((await store.owner().today()).posSynced).toBe(false);
  });

  it("an uploaded export with a refund row imports the rest and says which row was skipped", async () => {
    const csv = "receipt_id,sold_at,product,quantity,unit_price\nA1,2026-11-30T09:00:00+08:00,Kaya roll,2,2.80\nA2,2026-11-30T09:05:00+08:00,Kaya roll,-1,2.80\n";
    const result = await store.owner().importPos(csv);
    expect(result.receipts).toBe(1);
    expect(result.skipped).toEqual([expect.objectContaining({ line: 3 })]);
    expect((await store.owner().today()).sales).toMatchObject({ revenue: 5.6, units: 2 });
  });

  it("a Return to claim shows its value and window; one handed back to the driver does not", async () => {
    await receiveEggs("later");
    let today = await store.owner().today();
    expect(today.returnsToSend).toEqual([
      expect.objectContaining({ supplier: "Ladang Telur", ingredient: "Eggs", quantity: 6, value: 2.7, windowEnds: "1 Dec 07:30" }),
    ]);
    // GLOSSARY: the eggs line was decided by hand, and the decision followed the AI.
    expect(today.checks).toEqual({ deliveries: 1, expected: 2, items: 1, byHand: 1, overruled: 0 });

    await store.reset();
    await receiveEggs("driver");
    today = await store.owner().today();
    expect(today.returnsToSend).toEqual([]);
    expect(today.returnedOnDelivery).toEqual([{ supplier: "Ladang Telur", ingredient: "Eggs", quantity: 6, unit: "pcs" }]);
  });

  it("with today's production confirmed, sales show what was baked and what is left", async () => {
    await store.staff("Aina").confirmBakePlan({});
    await store.owner().importSamplePos();
    const today = await store.owner().today();
    expect(today.sales).toMatchObject({ units: 216, baked: 252 });
    expect(today.waste.unsold).toBe(36);
  });
});

describe("Sell-out card (ticket 08, pic/04 screen 2)", () => {
  it("estimates real demand as sold ÷ the share usually sold by then, with what customers bought instead", async () => {
    const card = (await store.owner().sellOut("Kaya roll", "2026-11-24"))!;

    expect(card).toMatchObject({ product: "Kaya roll", soldOutAt: "15:42", sold: 38, missed: 18, missedValue: 50.4 });
    expect(card.demand).toBeCloseTo(card.sold / card.usualShare, 0);
    expect(card.switchedTo).toMatchObject({ product: "Pandan roll", days: 4, sellOutDays: 4 });
    // The day's line reaches 100% at the Sell-out; the usual line is below it then.
    const at = card.curve.find((p) => p.minute >= 15 * 60 + 42)!;
    expect(at.day).toBe(1);
    expect(at.usual!).toBeLessThan(1);
    expect(card.tomorrow).toMatchObject({ date: "2026-12-01", planned: 46 });
  });

  it("is null for a product that did not sell out that day, and for names the bakery does not have", async () => {
    expect(await store.owner().sellOut("Egg tart", "2026-11-24")).toBeNull();
    expect(await store.owner().sellOut("toString", "2026-11-24")).toBeNull();
    await expect(store.owner().sellOut("Kaya roll", "not a date")).rejects.toThrow();
  });
});
