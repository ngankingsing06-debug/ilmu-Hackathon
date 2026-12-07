import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import { openDemoStore, type DemoStore } from "../demo-store.js";

describe("Staff screens never read as the Owner (Q27, handoff 1–2)", () => {
  // A source check, not an import: tests may not import lib/. dependency-cruiser cannot see which
  // Actor a call uses, so this is where the rule is enforced.
  for (const file of ["staff.ts", "receiving.ts"]) {
    it(`lib/${file} does not use the OWNER actor`, () => {
      const source = readFileSync(new URL(`../lib/${file}`, import.meta.url), "utf8");
      expect(
        source.match(/\bOWNER\b/g),
        `lib/${file} uses OWNER. Staff screens must read and write as the Staff Actor, or two readings of stock give a Recipe away (Q27). Use a Staff-safe backend call (stock(actor).expiringSoon, confirm's shortOf), or remember the answer in StaffMemory, and write the gap into the handoff.`,
      ).toBeNull();
    });
  }
});

// Seeding 8 weeks of sample sales takes over 10 s when the whole suite runs in parallel.
const SEED_TIMEOUT = 60_000;

let store: DemoStore;
beforeEach(async () => {
  store = await openDemoStore();
}, SEED_TIMEOUT);

/** Staff receive the eggs (6 cracked) and claim them later. */
async function receiveEggs() {
  const r = store.staff("Aina").receiving;
  await r.open("ladang-telur");
  await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
  const d = await r.photographGoods("ladang-telur", "eggs-goods.jpg");
  const line = d.lines[0]!;
  await r.decide("ladang-telur", line.id, 6);
  await r.setExpiry("ladang-telur", line.id, "2026-12-20");
  await r.close("ladang-telur", { [line.id]: "later" });
}

describe("Front-end review round 5: the loop the Owner sees", () => {
  it("the reason Staff picked for a changed number reaches Owner Today, with who changed it (I-F, handoff 9)", async () => {
    const staff = store.staff("Aina");
    const kaya = (await staff.bakePlan()).items.find((i) => i.product === "Kaya roll")!;
    await staff.confirmBakePlan({ "Kaya roll": { actual: kaya.planned - 5, reason: "Machine" } });

    const today = await store.owner().today();
    expect(today.staffChanges).toEqual([{ product: "Kaya roll", planned: kaya.planned, actual: kaya.planned - 5, reason: "Machine", by: "Aina" }]);
  });

  it("Staff's use-first list comes from the Staff-safe expiringSoon: dates, no quantity (handoff 1)", async () => {
    const home = await store.staff("Aina").home();
    const lots = await store.owner().onHand(); // the test may look; Staff screens may not
    expect(home.useFirst.length).toBeGreaterThan(0);
    for (const row of home.useFirst) {
      expect(Object.keys(row).sort()).toEqual(["daysLeft", "expiryDate", "ingredient", "unit"]);
      expect(lots[row.ingredient]).toBeGreaterThan(0);
    }
  });

  it("after confirming, Running short is what confirm answered, and no Owner stock read is needed (handoff 2)", async () => {
    const staff = store.staff("Aina");
    const answer = await staff.confirmBakePlan({});
    const plan = await staff.bakePlan();
    expect(plan.confirmed).toBe(true);
    expect(plan.shortOf).toEqual([...answer.shortOf].sort());
  });

  it("an oversized bake that runs stock below zero is named on the Staff Bake Plan after confirming", async () => {
    const staff = store.staff("Aina");
    const kaya = (await staff.bakePlan()).items.find((i) => i.product === "Kaya roll")!;
    const answer = await staff.confirmBakePlan({ "Kaya roll": { actual: kaya.planned * 40, reason: "Other" } });
    expect(answer.shortOf.length).toBeGreaterThan(0);
    expect((await staff.bakePlan()).shortOf).toEqual([...answer.shortOf].sort());
  });

  it("Throw away takes the lot Staff picked: its expiry date goes with the Waste (handoff 3)", async () => {
    const staff = store.staff("Aina");
    const lot = (await staff.home()).useFirst.find((l) => l.ingredient === "Cream")!;
    const before = (await store.owner().onHand()).Cream!;
    await staff.throwAway({ ingredient: "Cream", quantity: 1, reason: "Spoiled in shop", expiryDate: lot.expiryDate });
    expect((await store.owner().onHand()).Cream).toBe(before - 1);
  });

  it("Throw away refuses a lot that never came in, and a date that is not one", async () => {
    const staff = store.staff("Aina");
    await expect(staff.throwAway({ ingredient: "Cream", quantity: 1, reason: "Expired", expiryDate: "2030-01-01" })).rejects.toThrow(/use-first/i);
    await expect(staff.throwAway({ ingredient: "Cream", quantity: 1, reason: "Expired", expiryDate: "soon" })).rejects.toThrow(/lot/i);
  });

  it("a day baked as planned shows no Staff changes", async () => {
    await store.staff("Aina").confirmBakePlan({});
    expect((await store.owner().today()).staffChanges).toEqual([]);
  });

  it("a read label shows the text the AI saw on it; a date typed by hand shows none (nit 9)", async () => {
    const r = store.staff("Aina").receiving;
    await r.readInvoice("dairy-segar", "cream-invoice.jpg");
    let d = await r.open("dairy-segar");
    const cream = d.lines.find((l) => l.ingredient === "Cream")!;
    if (cream.arrived === null) await r.chooseArrived("dairy-segar", cream.id, cream.invoiceQuantity ?? cream.choices[0]!);
    const read = await r.readLabel("dairy-segar", cream.id, "cream-label.jpg");
    expect(read.legible).toBe(true);
    expect(read.delivery.lines.find((l) => l.id === cream.id)!.textSeen).toBe("EXP 06/12/26"); // the label's own words (r6 nit 7)

    d = await r.setExpiry("dairy-segar", cream.id, "2026-12-07");
    expect(d.lines.find((l) => l.id === cream.id)!.textSeen).toBeNull();
  });

  it("What to buy names what was rejected at receiving today, not counted in stock (closed loop)", async () => {
    await receiveEggs();
    const buy = await store.owner().whatToBuy();
    expect(buy.rejectedToday).toEqual([{ supplier: "Ladang Telur", ingredient: "Eggs", quantity: 6, unit: "pcs" }]);
  });

  it("nothing rejected today: What to buy has no rejected list", async () => {
    expect((await store.owner().whatToBuy()).rejectedToday).toEqual([]);
  });

  it("Owner Today keeps the last POS import result, so skipped rows and unknown products stay visible (handoff 10)", async () => {
    expect((await store.owner().today()).posImport).toBeNull();
    const csv = [
      "receipt_id,sold_at,product,quantity,unit_price",
      "A1,2026-11-30T09:00:00+08:00,Kaya roll,2,2.80",
      "A2,2026-11-30T09:05:00+08:00,Kaya roll,-1,2.80",
      "A3,2026-11-30T09:06:00+08:00,Durian puff,1,4.00",
      "",
    ].join("\n");
    const result = await store.owner().importPos(csv);
    const today = await store.owner().today();
    expect(today.posImport).toEqual(result);
    expect(today.posImport!.skipped.length + today.posImport!.unknownProducts.length).toBeGreaterThan(0);
  });

  it("Tomorrow is ready turns into a wrap-up once every message is sent or skipped", async () => {
    const owner = store.owner();
    expect((await owner.today()).evening).toEqual({ sent: 0, skipped: 0, done: false });
    const { messages } = await owner.messages();
    expect(messages.length).toBeGreaterThan(1);
    await owner.skipMessage(messages[0]!.id);
    for (const m of messages.slice(1)) await owner.markSent(m.id);
    const evening = (await owner.today()).evening;
    expect(evening).toEqual({ sent: messages.length - 1, skipped: 1, done: true });
  });

  it("half way through sending, the evening is not done", async () => {
    const owner = store.owner();
    const { messages } = await owner.messages();
    await owner.markSent(messages[0]!.id);
    expect((await owner.today()).evening).toEqual({ sent: 1, skipped: 0, done: false });
  });

  it("tracked orders say whether the Supplier is on contract (no New price for them)", async () => {
    const owner = store.owner();
    const { messages } = await owner.messages();
    for (const m of messages.filter((x) => x.kind === "order")) await owner.markSent(m.id);
    const orders = (await owner.tracking()).orders;
    expect(orders.some((o) => o.contract)).toBe(true);
    expect(orders.some((o) => !o.contract)).toBe(true);
    const contract = orders.find((o) => o.contract)!;
    await expect(owner.recordReply(contract.id, "changed")).rejects.toThrow(/contract/);
  });
});
