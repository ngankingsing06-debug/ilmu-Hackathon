import { beforeEach, describe, expect, it } from "vitest";
import { wasteReasonsFor } from "../index.js";
import { openDemoStore, type DemoStore } from "../demo-store.js";

// Front-end review round 6 (result/reviews/2026-11-29-frontend-r6.md): I-4 (backend handoff 11),
// handoff 12, and nits 1, 2, 3, 7, 9.

const SEED_TIMEOUT = 60_000;

let store: DemoStore;
beforeEach(async () => {
  store = await openDemoStore();
}, SEED_TIMEOUT);

/** Dairy Segar: the invoice says 6 l, the order said 7 l. */
async function creamMismatch() {
  const r = store.staff("Aina").receiving;
  const d = await r.readInvoice("dairy-segar", "cream-invoice.jpg");
  const cream = d.lines.find((l) => l.ingredient === "Cream")!;
  expect(cream.choices).toEqual([6, 7]);
  return { r, cream };
}

describe("Other… arrived: neither the invoice nor the order is right (I-4, handoff 11)", () => {
  it("Staff type what really arrived; it is what gets checked and goes into stock", async () => {
    const { r, cream } = await creamMismatch();
    let d = await r.chooseArrived("dairy-segar", cream.id, 5);
    expect(d.lines.find((l) => l.id === cream.id)!.arrived).toBe(5);
    d = await r.decide("dairy-segar", cream.id, 0);
    expect(d.lines.find((l) => l.id === cream.id)!.decided).toEqual({ accepted: 5, rejected: 0 });
  });

  it("refuses a number that cannot have arrived", async () => {
    const { r, cream } = await creamMismatch();
    for (const bad of [0, -1, Number.NaN, 1_000_000]) {
      await expect(r.chooseArrived("dairy-segar", cream.id, bad)).rejects.toThrow();
    }
  });

  it("only a line where invoice and order differ takes a typed number", async () => {
    const r = store.staff("Aina").receiving;
    const d = await r.skipInvoice("ladang-telur");
    await expect(r.chooseArrived("ladang-telur", d.lines[0]!.id, 280)).rejects.toThrow(/nothing to pick/i);
  });
});

describe("Remove a line the invoice read wrongly (I-4, handoff 11)", () => {
  it("an undecided line can be removed; it is gone from the Delivery", async () => {
    const r = store.staff("Aina").receiving;
    await r.readInvoice("dairy-segar", "cream-invoice.jpg");
    let d = await r.addItem("dairy-segar", { ingredient: "Eggs", quantity: 30 });
    const eggs = d.lines.find((l) => l.ingredient === "Eggs")!;
    d = await r.removeLine("dairy-segar", eggs.id);
    expect(d.lines.map((l) => l.ingredient)).toEqual(["Cream"]);
    expect(d.addable).toContain("Eggs");
  });

  it("a decided line stays: change the decision instead", async () => {
    const { r, cream } = await creamMismatch();
    await r.chooseArrived("dairy-segar", cream.id, 6);
    await r.decide("dairy-segar", cream.id, 0);
    await expect(r.removeLine("dairy-segar", cream.id)).rejects.toThrow(/decided/);
  });
});

describe("After the last Delivery there is no next one (nit 9)", () => {
  it("remaining counts the other Deliveries still to check today", async () => {
    const r = store.staff("Aina").receiving;
    let d = await r.skipInvoice("ladang-telur");
    expect(d.remaining).toBe(1);
    d = await r.decide("ladang-telur", d.lines[0]!.id, 0);
    d = await r.close("ladang-telur", {});
    expect(d.remaining).toBe(1);

    const { cream } = await creamMismatch();
    await r.chooseArrived("dairy-segar", cream.id, 6);
    await r.decide("dairy-segar", cream.id, 0);
    await r.setExpiry("dairy-segar", cream.id, "2026-12-06");
    d = await r.close("dairy-segar", {});
    expect(d.remaining).toBe(0);
  });
});

describe("Text seen is the label's own words (nit 7)", () => {
  it("the sample label prints a two-digit year, and that is what Staff see", async () => {
    const { r, cream } = await creamMismatch();
    await r.chooseArrived("dairy-segar", cream.id, 6);
    const read = await r.readLabel("dairy-segar", cream.id, "cream-label.jpg");
    expect(read.delivery.lines.find((l) => l.id === cream.id)!.textSeen).toBe("EXP 06/12/26");
  });
});

describe("Throw away (nits 2, 3)", () => {
  it("Expired is offered only once the lot's date has come", () => {
    expect(wasteReasonsFor("2026-12-03", "2026-11-30")).toEqual(["Spoiled in shop", "Dropped", "Other"]);
    expect(wasteReasonsFor("2026-11-30", "2026-11-30")).toContain("Expired");
    expect(wasteReasonsFor("2026-11-28", "2026-11-30")).toContain("Expired");
  });

  it("the server refuses Expired for a lot that has not expired", async () => {
    const staff = store.staff("Aina");
    const lot = (await staff.home()).useFirst.find((l) => l.daysLeft > 0)!;
    await expect(staff.throwAway({ ingredient: lot.ingredient, quantity: 0.5, reason: "Expired", expiryDate: lot.expiryDate })).rejects.toThrow(/not expired/);
  });

  it("Staff home remembers what this Staff threw away today, lot and reason, for every later read", async () => {
    const staff = store.staff("Aina");
    const lot = (await staff.home()).useFirst[0]!;
    await staff.throwAway({ ingredient: lot.ingredient, quantity: 0.5, reason: "Dropped", expiryDate: lot.expiryDate });
    expect((await store.staff("Aina").home()).thrownToday).toEqual([{ ingredient: lot.ingredient, expiryDate: lot.expiryDate, reason: "Dropped" }]);
    // Another Staff member did not throw anything away.
    expect((await store.staff("Ben").home()).thrownToday).toEqual([]);
  });
});

describe("Paid orders (nit 1)", () => {
  it("an order paid already cannot be recorded as Declined", async () => {
    const owner = store.owner();
    const { messages } = await owner.messages();
    const order = messages.find((m) => m.kind === "order")!;
    await owner.markSent(order.id);
    const id = Number(order.id.split(":")[1]);
    await owner.markPaid(id);
    await expect(owner.recordReply(id, "declined")).rejects.toThrow(/paid/);
    const tracked = (await owner.tracking()).orders.find((o) => o.id === id)!;
    expect([tracked.status, tracked.paid]).toEqual(["sent", true]);
  });
});

describe("POS export in the shop's own format (I-4, handoff 11–12)", () => {
  // A POS that writes Malay column names, DD/MM/YYYY dates, a separate time, RM line totals, semicolons.
  const SHOP_CSV = ["No Resit;Tarikh;Masa;Barang;Kuantiti;Jumlah (RM)", "T-001;30/11/2026;09:15;Kaya roll;2;RM5.60", "T-002;30/11/2026;3:05 PM;Egg tart;1;RM3.50", ""].join("\n");
  const FORMAT = {
    columns: { receipt_id: "No Resit", sold_at: "Tarikh", time: "Masa", product: "Barang", quantity: "Kuantiti", line_total: "Jumlah (RM)" },
    dates: "dmy" as const,
  };

  it("without the shop's columns the file is refused; with them it is read, and the format is kept for next time", async () => {
    const owner = store.owner();
    await expect(owner.importPos(SHOP_CSV)).rejects.toThrow(/missing the columns/);
    const first = await owner.importPos(SHOP_CSV, FORMAT);
    expect([first.receipts, first.lines, first.skipped]).toEqual([2, 2, []]);
    expect((await owner.today()).posFormat).toEqual(FORMAT);

    // The next day's file needs no picking: the saved format is used.
    const next = SHOP_CSV.replace("T-001", "T-003").replace("T-002", "T-004");
    expect((await owner.importPos(next)).receipts).toBe(2);
    // The sample export in the app's own columns still reads with a format saved.
    expect((await owner.importSamplePos()).receipts).toBeGreaterThan(0);
  });

  it("refuses a format that names a column the import does not know", async () => {
    await expect(store.owner().importPos(SHOP_CSV, { columns: { colour: "Warna" } as never, dates: "dmy" })).rejects.toThrow(/column/i);
    // A date order the import does not know is refused. ("mdy", month first, is known since ticket real-shop/18:
    // the Owner's wizard asks when 02/11 could be either and some POS write US dates.)
    await expect(store.owner().importPos(SHOP_CSV, { columns: FORMAT.columns, dates: "ymd" as never })).rejects.toThrow(/date/i);
  });

  it("says how many receipts changed in the POS since they were imported", async () => {
    const owner = store.owner();
    await owner.importPos(SHOP_CSV, FORMAT);
    const changed = await owner.importPos(SHOP_CSV.replace("Kaya roll;2;RM5.60", "Kaya roll;3;RM8.40"));
    expect(changed.changedReceipts).toEqual(["T-001"]);
    expect((await owner.today()).posImport!.changedReceipts).toEqual(["T-001"]);
  });
});

describe("Days without POS sales (handoff 12)", () => {
  it("lists the last 7 days with no imported receipts", async () => {
    // The sample bakery has every day up to yesterday.
    expect((await store.owner().today()).missingSalesDays).toEqual([]);
  });
});

describe("Return claims and photos (I-4, handoff 11)", () => {
  it("in the demo the claim has no photo link, and the Owner is told why", async () => {
    const r = store.staff("Aina").receiving;
    await r.readInvoice("ladang-telur", "eggs-invoice.jpg");
    const d = await r.photographGoods("ladang-telur", "eggs-goods.jpg");
    await r.decide("ladang-telur", d.lines[0]!.id, 6);
    await r.close("ladang-telur", { [d.lines[0]!.id]: "later" });
    const claim = (await store.owner().messages()).messages.find((m) => m.kind === "return")!;
    expect(claim.text).toMatch(/send a photo in a separate message/);
    expect(claim.note).toMatch(/no photo link/i);
  });
});
