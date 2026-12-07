// Ticket real-shop/20 through the database, with an injected clock: the design's worked example (screens 48–52).
// Butter 250 g: 12 came in 13 Nov at RM 7.60, shelf RM 10.50, 2 a week, dated Fri 11 Dec. Cream 1 L: 4 at
// RM 12.00, shelf RM 30.00, 1 a week, dated Thu 10 Dec. Plain flour 1 kg: 2 at RM 3.20, dated Sun 6 Dec.
import { describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF, type Db } from "../../db/index.js";
import { saveForecastRun } from "../../monthly-forecast/index.js";
import { stockFor } from "../../stock/index.js";
import { webSetsFor } from "../../web-sets/index.js";
import { wasteFor } from "../index.js";

const PAIRS = { weeks: 8, rules: [{ from: "Cream 1 L", to: "Dark chocolate 500 g", both: 6, score: 0.2 }] };

async function shop() {
  const db = await openDb();
  const o = db.as(OWNER);
  const [s] = await o.query<{ id: number }>(`insert into suppliers (name, whatsapp) values ('Supplier B', '60100000102') returning id`);
  const items: [string, number, number, number, string][] = [
    // name, shelf price, cost, units in, date
    ["Butter 250 g", 10.5, 7.6, 12, "2026-12-11"],
    ["Cream 1 L", 30, 12, 4, "2026-12-10"],
    ["Dark chocolate 500 g", 7.8, 17.3, 9, "2027-06-01"],
    ["Plain flour 1 kg", 4.2, 3.2, 2, "2026-12-06"],
  ];
  const [d] = await o.query<{ id: number }>(`insert into deliveries (supplier_id, received_at, received_by) values ($1, '2026-11-13T10:00:00+08:00', 'Aina') returning id`, [s!.id]);
  for (const [name, price, cost, units, date] of items) {
    const [i] = await o.query<{ id: number }>(`insert into ingredients (name, unit) values ($1, 'pcs') returning id`, [name]);
    await o.query(`insert into products (name, category, price, stock_item_id, stock_started_on) values ($1, 'Baking', $2, $3, '2026-11-01')`, [name, price, i!.id]);
    const [l] = await o.query<{ id: number }>(
      `insert into delivery_lines (delivery_id, ingredient_id, delivered_quantity, accepted_quantity, rejected_quantity, unit_price, expiry_date)
       values ($1, $2, $3, $3, 0, $4, $5) returning id`, [d!.id, i!.id, units, cost, date]);
    await o.query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at, delivery_line_id, expiry_date) values ($1, $2, 'received', '2026-11-13T10:00:00+08:00', $3, $4)`, [i!.id, units, l!.id, date]);
  }
  await o.query(`insert into web_products (product_id, chilled) select id, name = 'Cream 1 L' from products where name in ('Cream 1 L', 'Butter 250 g')`);
  // The monthly forecast: butter 2 a week, cream 1 a week, in December (31 days).
  await saveForecastRun(o, {
    asOf: "2026-11-30", source: "test", method: {}, backtest: {},
    lines: [["Butter 250 g", 2], ["Cream 1 L", 1], ["Dark chocolate 500 g", 3], ["Plain flour 1 kg", 1]].map(([product, perWeek]) => ({
      product: product as string, month: "2026-12", p50: (Number(perWeek) / 7) * 31, retailP50: (Number(perWeek) / 7) * 31,
      safetyStock: 0, orderUpTo: 0, serviceLevel: 0.9, why: "test",
    })),
  });
  // 6 butter sold at full price before Mon 7 Dec.
  await sell(db, "Butter 250 g", 6, "2026-11-28T11:00:00+08:00", 10.5);
  return db;
}

let receipt = 0;
async function sell(db: Db, product: string, quantity: number, at: string, price: number) {
  const o = db.as(OWNER);
  const [r] = await o.query<{ id: number }>(`insert into sales_receipts (pos_receipt_id, sold_at) values ($1, $2) returning id`, [`R${++receipt}`, at]);
  const [p] = await o.query<{ id: number; stock_item_id: number }>(`select id, stock_item_id from products where name = $1`, [product]);
  const [l] = await o.query<{ id: number }>(`insert into sales_lines (receipt_id, product_id, quantity, unit_price) values ($1, $2, $3, $4) returning id`, [r!.id, p!.id, quantity, price]);
  await o.query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at, sale_line_id) values ($1, $2, 'sold', $3, $4)`, [p!.stock_item_id, -quantity, at, l!.id]);
}

const on = (db: Db, day: string, time = "09:00:00") =>
  wasteFor(db, { now: () => `${day}T${time}+08:00`, today: () => day, shop: "Bakeware Corner SS2", partners: async () => PAIRS });
const id = async (db: Db, name: string) => Number((await db.as(OWNER).query<{ id: number }>(`select id from products where name = $1`, [name]))[0]!.id);

describe("Sell before it expires (screen 48), Mon 7 Dec", () => {
  test("butter: clearance of all 6 at RM 8.40, above the RM 7.60 paid; cream: a set with chocolate and a donation; flour past its date only for Staff to pull", async () => {
    const db = await shop();
    const cards = await on(db, "2026-12-07").owner.nearDate();
    const butter = cards.find((c) => c.product === "Butter 250 g")!;
    expect(butter).toMatchObject({ daysLeft: 4, expiryDate: "2026-12-11", left: 6, ratePerWeek: 2, unitCost: 7.6, shelfPrice: 10.5, boughtOn: "2026-11-13" });
    expect(butter.suggestion).toMatchObject({ expectedSold: 1, expectedLeft: 5, clearance: { price: 8.4 }, set: null, donate: false });
    const cream = cards.find((c) => c.product === "Cream 1 L")!;
    expect(cream.suggestion).toMatchObject({ expectedSold: 0, expectedLeft: 4, clearance: null, donate: true });
    expect(cream.suggestion.set).toMatchObject({ partner: "Dark chocolate 500 g", total: 37.8, price: 31.8, cost: 29.3, keep: 2.5, together: 6, weeks: 8 });
    expect(cream).toMatchObject({ partnerInStock: 9, chilled: true });
    const flour = cards.find((c) => c.product === "Plain flour 1 kg")!;
    expect(flour.daysLeft).toBe(-1);
    expect(flour.suggestion).toMatchObject({ clearance: null, set: null, donate: false, pull: true });
    expect(cards.map((c) => c.product)).not.toContain("Dark chocolate 500 g");
  });

  test("10 days out nothing is offered yet; Not now keeps a batch from being offered again", async () => {
    const db = await shop();
    expect((await on(db, "2026-12-01").owner.nearDate()).map((c) => c.product)).toEqual(["Plain flour 1 kg"]);
    const w = on(db, "2026-12-07").owner;
    await w.notNow(await id(db, "Butter 250 g"), "2026-12-11");
    expect((await w.nearDate()).find((c) => c.product === "Butter 250 g")).toMatchObject({ dismissed: true });
    await expect(w.clear(await id(db, "Butter 250 g"), "2026-12-11")).rejects.toThrow(/Not now/);
  });
});

describe("outcomes add up (screens 50–52), the design's example through 21 Dec", () => {
  test("clearance, donation and Staff's waste give the Less waste card: 5.0 kg and RM 78.40 fewer thrown than expected", async () => {
    const db = await shop();
    const butter = await id(db, "Butter 250 g"), cream = await id(db, "Cream 1 L");
    const mon = on(db, "2026-12-07");
    // Clear all 6: one price, the POS key, the labels.
    expect(await mon.owner.clear(butter, "2026-12-11")).toMatchObject({ price: 8.4, posKey: "CLR-BUTTER", labels: 6 });
    await expect(mon.owner.clear(butter, "2026-12-11")).rejects.toThrow(/already/);
    // Staff see the task with a date and the key, never how many or a price.
    const tasks = await mon.staff("Aina").tasks();
    expect(tasks).toContainEqual({ id: expect.any(Number), kind: "move", product: "Butter 250 g", expiryDate: "2026-12-11", posKey: "CLR-BUTTER", foodBank: null, pickupBy: null, chilled: false });
    expect(JSON.stringify(tasks)).not.toMatch(/8\.4|10\.5|"left"|units/);
    await mon.staff("Aina").done(tasks.find((t) => t.kind === "move")!.id!);
    expect((await mon.staff("Aina").tasks()).filter((t) => t.kind === "move")).toEqual([]);

    // The food bank, added once; the prepared message; the Owner sends it, Staff hand it over, the Owner records 4 of 4.
    await mon.owner.saveFoodBank({ name: "Food Aid Foundation", whatsapp: "+60 12-345 6789", leadDays: 2 });
    const draft = await mon.owner.donation(cream, "2026-12-10");
    expect(draft).toMatchObject({ offered: 4, kg: 4, rm: 48, pickupBy: "2026-12-08T18:00:00+08:00", foodBank: { name: "Food Aid Foundation" } });
    expect(draft.message).toBe("Hi, this is Bakeware Corner SS2. We can give 4 × Cream 1 L (about 4 kg), sealed, kept chilled, expires Thu 10 Dec. Pickup by Tue 8 Dec, 6 pm, or we drop it off chilled. Can you take it?");
    expect(draft.link).toBe(`https://wa.me/60123456789?text=${encodeURIComponent(draft.message)}`);
    await mon.owner.offerDonation(cream, "2026-12-10");
    const pickup = (await mon.staff("Aina").tasks()).find((t) => t.kind === "pickup")!;
    expect(pickup).toMatchObject({ product: "Cream 1 L", expiryDate: "2026-12-10", foodBank: "Food Aid Foundation", pickupBy: "2026-12-08T18:00:00+08:00", chilled: true });
    const tue = on(db, "2026-12-08", "17:30:00");
    await tue.staff("Aina").done(pickup.id!);
    await expect(tue.owner.recordDonation(cream, "2026-12-10", 5)).rejects.toThrow(/offered/);
    await tue.owner.recordDonation(cream, "2026-12-10", 4);

    // Flour: Staff pull it the day after its date and record it thrown away (the existing Waste record).
    expect((await mon.staff("Aina").tasks()).filter((t) => t.kind === "pull").map((t) => t.product)).toEqual(["Plain flour 1 kg"]);
    const staffStock = stockFor(db.as(STAFF), db.as(OWNER));
    await staffStock.waste({ ingredientId: Number((await db.as(OWNER).query<{ id: number }>(`select stock_item_id as id from products where id = $1`, [await id(db, "Plain flour 1 kg")]))[0]!.id), quantity: 2, at: "2026-12-07T09:30:00+08:00", reason: "Expired", expiryDate: "2026-12-06" });

    // 5 butter sold on the clearance key from Tue to Fri; Sat 12 Dec Staff pull 1 and record it thrown away.
    for (const day of ["08", "09", "10", "11"]) await sell(db, "Butter 250 g", day === "11" ? 2 : 1, `2026-12-${day}T12:00:00+08:00`, 8.4);
    const sat = on(db, "2026-12-12");
    expect((await sat.staff("Aina").tasks()).find((t) => t.kind === "pull")).toMatchObject({ product: "Butter 250 g", expiryDate: "2026-12-11", posKey: "CLR-BUTTER" });
    await staffStock.waste({ ingredientId: Number((await db.as(OWNER).query<{ id: number }>(`select stock_item_id as id from products where id = $1`, [butter]))[0]!.id), quantity: 1, at: "2026-12-12T09:00:00+08:00", reason: "Expired", expiryDate: "2026-12-11" });

    // Screen 50: what happened to the butter batch.
    const story = await on(db, "2026-12-21").owner.batch(butter, "2026-12-11");
    expect(story).toMatchObject({
      product: "Butter 250 g", cameIn: 12, boughtOn: "2026-11-13", unitCost: 7.6, soldFullPrice: 6, rescueSold: 5, thrown: 1, donated: 0,
      expectedLeft: 5, expectedOn: "2026-12-07", ended: true,
      outcome: { fewerThrown: { units: 4, kg: 1, rm: 30.4 }, wasted: { units: 1, kg: 0.25, rm: 7.6 }, clearanceSold: 5, wouldHaveSoldAnyway: 1, priceGivenUp: 10.5 },
    });

    // Screen 51 on Mon 21 Dec: 1–20 Dec.
    const card = await on(db, "2026-12-21").owner.lessWaste();
    expect(card).toMatchObject({
      from: "2026-12-01", to: "2026-12-20",
      fewerThrown: { kg: 5, rm: 78.4 },
      clearance: { units: 4, kg: 1, rm: 30.4 },
      sets: { units: 0, kg: 0, rm: 0 },
      donated: { units: 4, kg: 4, rm: 48 },
      thrown: { kg: 2.25, rm: 14 },
      priceGivenUp: 10.5,
      clearanceSold: 5,
    });
    expect(card.batches.map((b) => [b.product, b.expiryDate])).toEqual([["Cream 1 L", "2026-12-10"], ["Butter 250 g", "2026-12-11"]]);
    // Kilograms and RM saved equal the recorded outcomes.
    expect(card.fewerThrown.kg).toBeCloseTo(card.clearance.kg! + card.sets.kg! + card.donated.kg!, 6);
    expect(card.fewerThrown.rm).toBeCloseTo(card.clearance.rm! + card.sets.rm! + card.donated.rm!, 6);

    // The ESG export: clearance sales and fewer thrown in separate columns, each donation with its food bank, no CO2e made up.
    const csv = await on(db, "2026-12-21").owner.esgCsv();
    const [header, december] = csv.split("\n");
    expect(header).toBe("month,sold_on_clearance_units,sold_on_clearance_kg,fewer_thrown_than_expected_kg,fewer_thrown_than_expected_rm_at_cost,of_which_clearance_kg,of_which_sets_kg,of_which_donated_kg,thrown_away_kg,thrown_away_rm_at_cost,price_given_up_rm,co2e_kg");
    expect(december).toBe("2026-12,5,1.25,5,78.4,1,0,4,2.25,14,10.5,");
    expect(csv).toContain("donated_on,food_bank,product,expiry_date,units,kg,rm_at_cost");
    expect(csv).toContain("2026-12-08,Food Aid Foundation,Cream 1 L,2026-12-10,4,4,48");
    expect(csv).toMatch(/co2e_kg is left empty: no Malaysian per-kg factor for food waste was found/);
  });
});

describe("nothing past its date is ever offered for sale or donation", () => {
  test("after the date: no clearance, set or donation, in code and in the table", async () => {
    const db = await shop();
    const butter = await id(db, "Butter 250 g"), cream = await id(db, "Cream 1 L"), flour = await id(db, "Plain flour 1 kg");
    const mon = on(db, "2026-12-07");
    await mon.owner.saveFoodBank({ name: "Food Aid Foundation", whatsapp: null, leadDays: 2 });
    await expect(mon.owner.clear(flour, "2026-12-06")).rejects.toThrow(/past its date/);
    await expect(mon.owner.donation(flour, "2026-12-06")).rejects.toThrow(/past its date/);
    await expect(mon.owner.makeSet(flour, "2026-12-06")).rejects.toThrow(/past its date/);
    // Donation only while 3 days or more remain, and only if the food bank can still collect.
    const wed = on(db, "2026-12-09");
    await expect(wed.owner.donation(cream, "2026-12-10")).rejects.toThrow(/3 days/);
    await mon.owner.offerDonation(cream, "2026-12-10");
    // The table refuses a donation after the batch's date, whatever the code does.
    const [{ item }] = await db.as(OWNER).query<{ item: number }>(`select stock_item_id as item from products where id = $1`, [butter]) as [{ item: number }];
    await expect(db.as(OWNER).query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at, expiry_date) values ($1, -1, 'donated', '2026-12-12T09:00:00+08:00', '2026-12-11')`, [item]))
      .rejects.toThrow(/stock_movements_donated_within_date/);
    await expect(db.as(OWNER).query(
      `insert into waste_rescues (stock_item_id, product_id, expiry_date, kind, started_at, started_by, units_at_start, expected_left, rate_per_week, shelf_price, unit_cost, clearance_price, pos_key)
       values ($1, $2, '2026-12-11', 'clearance', '2026-12-12T09:00:00+08:00', 'Owner', 1, 1, 1, 10.5, 7.6, 8.4, 'CLR-BUTTER')`, [item, butter])).rejects.toThrow(/waste_rescues_within_date/);
    // Nor below cost.
    await expect(db.as(OWNER).query(
      `insert into waste_rescues (stock_item_id, product_id, expiry_date, kind, started_at, started_by, units_at_start, expected_left, rate_per_week, shelf_price, unit_cost, clearance_price, pos_key)
       values ($1, $2, '2026-12-11', 'clearance', '2026-12-07T09:00:00+08:00', 'Owner', 1, 1, 1, 10.5, 7.6, 7.5, 'CLR-BUTTER')`, [item, butter])).rejects.toThrow(/waste_rescues_clearance_above_cost/);
  });

  test("a clearance set passes the 5% set limit, never below cost, and leaves the shop the day after its date", async () => {
    const db = await shop();
    const cream = await id(db, "Cream 1 L");
    const set = await on(db, "2026-12-07").owner.makeSet(cream, "2026-12-10");
    expect(set).toMatchObject({ a: "Cream 1 L", b: "Dark chocolate 500 g", itemsTotal: 37.8, price: 31.8, capPercent: 5, posKey: "CLR-SET-CREAM", clearance: { itemsCost: 29.3, sellUntil: "2026-12-10" } });
    expect(set.discountPercent).toBeGreaterThan(5);
    expect((await on(db, "2026-12-08").owner.nearDate()).find((c) => c.product === "Cream 1 L")).toMatchObject({ set: { price: 31.8, posKey: "CLR-SET-CREAM" } });
    // Fri 11 Dec: the set is taken off the shop by itself.
    await on(db, "2026-12-11").owner.nearDate();
    expect(await webSetsFor(db.as(OWNER)).live()).toEqual([]);
  });

  test("Staff cannot read the waste records (costs and prices are the Owner's)", async () => {
    const db = await shop();
    for (const table of ["waste_rescues", "food_banks", "waste_dismissals"]) {
      await expect(db.as(STAFF).query(`select * from ${table}`)).rejects.toThrow(/permission denied/);
    }
  });
});

describe("review round 1 (ticket 20)", () => {
  test("N-1: before the date screen 50 counts nothing as fewer thrown; a donation batch counts only the donation, on 50 and 51 alike", async () => {
    const db = await shop();
    const butter = await id(db, "Butter 250 g"), cream = await id(db, "Cream 1 L");
    const mon = on(db, "2026-12-07");
    await mon.owner.clear(butter, "2026-12-11");
    const early = await mon.owner.batch(butter, "2026-12-11");
    expect(early).toMatchObject({ ended: false, rescueSold: 0, expectedLeft: 5 });
    expect(early.outcome.fewerThrown).toEqual({ units: 0, kg: 0, rm: 0 });
    expect(early.outcome.byClearance).toBe(0);

    // Cream: 4 offered, the food bank takes 2, and 2 sell at full price after all.
    await mon.owner.saveFoodBank({ name: "Food Aid Foundation", whatsapp: null, leadDays: 2 });
    await mon.owner.offerDonation(cream, "2026-12-10");
    await on(db, "2026-12-08", "17:00:00").owner.recordDonation(cream, "2026-12-10", 2);
    await sell(db, "Cream 1 L", 2, "2026-12-09T12:00:00+08:00", 30);
    const later = on(db, "2026-12-21").owner;
    const story = await later.batch(cream, "2026-12-10");
    expect(story).toMatchObject({ ended: true, donated: 2, remaining: 0, thrown: 0 });
    expect(story.outcome.fewerThrown.units).toBe(2);
    expect(story.outcome.byDonation).toBe(2);
    const card = await later.lessWaste();
    const creamRow = card.batches.find((b) => b.product === "Cream 1 L")!;
    expect(creamRow.outcome.fewerThrown).toEqual(story.outcome.fewerThrown);
    // The card's total is the sum of the batches' own figures.
    expect(card.fewerThrown.units).toBe(card.batches.reduce((n, b) => n + b.outcome.fewerThrown.units, 0));
    expect(card.donated.units).toBe(2);
  });

  test("N-2: a donation collected on time can be recorded after the date, on the day it left; Staff are not told to pull what is gone", async () => {
    const db = await shop();
    const cream = await id(db, "Cream 1 L");
    const mon = on(db, "2026-12-07");
    await mon.owner.saveFoodBank({ name: "Food Aid Foundation", whatsapp: null, leadDays: 2 });
    await mon.owner.offerDonation(cream, "2026-12-10");
    const tue = on(db, "2026-12-08", "17:30:00");
    const pickup = (await tue.staff("Aina").tasks()).find((t) => t.kind === "pickup")!;
    await tue.staff("Aina").done(pickup.id!);

    // Fri 11 Dec, the day after the date: the Owner has not recorded it yet.
    const fri = on(db, "2026-12-11");
    expect((await fri.staff("Aina").tasks()).filter((t) => t.product === "Cream 1 L")).toEqual([]);
    const card = (await fri.owner.nearDate()).find((c) => c.product === "Cream 1 L")!;
    expect(card).toMatchObject({ daysLeft: -1, donation: { offered: 4, staffDone: true } });
    expect((await fri.owner.donation(cream, "2026-12-10")).waiting).toBe(true);
    await fri.owner.recordDonation(cream, "2026-12-10", 4);

    const [move] = await db.as(OWNER).query<{ at: Date }>(`select occurred_at as at from stock_movements where kind = 'donated'`);
    expect(new Date(move!.at).toISOString()).toBe("2026-12-08T09:30:00.000Z");
    expect((await fri.owner.nearDate()).find((c) => c.product === "Cream 1 L")).toBeUndefined();
    const csv = await on(db, "2026-12-21").owner.esgCsv();
    expect(csv).toContain("2026-12-08,Food Aid Foundation,Cream 1 L,2026-12-10,4,4,48");
    // A new donation is still never offered after the date.
    await expect(fri.owner.offerDonation(cream, "2026-12-10")).rejects.toThrow(/past its date/);
  });

  test("N-2: with no Handed over tap, a late record counts the donation at the pickup time", async () => {
    const db = await shop();
    const cream = await id(db, "Cream 1 L");
    const mon = on(db, "2026-12-07");
    await mon.owner.saveFoodBank({ name: "Food Aid Foundation", whatsapp: null, leadDays: 2 });
    await mon.owner.offerDonation(cream, "2026-12-10");
    await on(db, "2026-12-12").owner.recordDonation(cream, "2026-12-10", 3);
    const [move] = await db.as(OWNER).query<{ at: Date; q: string }>(`select occurred_at as at, quantity as q from stock_movements where kind = 'donated'`);
    expect(new Date(move!.at).toISOString()).toBe("2026-12-08T10:00:00.000Z");
    expect(Number(move!.q)).toBe(-3);
  });

  test("one way per batch: a set or a waiting donation keeps a later clearance off it, and a clearance keeps the others off", async () => {
    const db = await shop();
    const cream = await id(db, "Cream 1 L"), butter = await id(db, "Butter 250 g");
    // Sat 5 Dec, 5 days out: cream is offered a set and a donation.
    const sat = on(db, "2026-12-05");
    await sat.owner.saveFoodBank({ name: "Food Aid Foundation", whatsapp: null, leadDays: 2 });
    const first = (await sat.owner.nearDate()).find((c) => c.product === "Cream 1 L")!;
    expect(first.suggestion.set).not.toBeNull();
    expect(first.suggestion.donate).toBe(true);
    expect(first.handledBy).toBeNull();
    await sat.owner.makeSet(cream, "2026-12-10");
    await expect(sat.owner.offerDonation(cream, "2026-12-10")).rejects.toThrow(/already/);
    // Sun 6 Dec, 4 days out: the set is on, so nothing else is offered or taken.
    const sun = on(db, "2026-12-06");
    const next = (await sun.owner.nearDate()).find((c) => c.product === "Cream 1 L")!;
    expect(next.suggestion.clearance).toBeNull();
    expect(next.handledBy).toBe("set");
    await expect(sun.owner.clear(cream, "2026-12-10")).rejects.toThrow(/already/);

    // Butter on clearance: no set or donation on top.
    const mon = on(db, "2026-12-07");
    await mon.owner.clear(butter, "2026-12-11");
    await expect(mon.owner.offerDonation(butter, "2026-12-11")).rejects.toThrow(/already/);
    expect((await mon.owner.nearDate()).find((c) => c.product === "Butter 250 g")!.handledBy).toBe("clearance");

    // The table refuses a second way too, whatever the code does.
    const [{ item }] = await db.as(OWNER).query<{ item: number }>(`select stock_item_id as item from products where id = $1`, [cream]) as [{ item: number }];
    await expect(db.as(OWNER).query(
      `insert into waste_rescues (stock_item_id, product_id, expiry_date, kind, started_at, started_by, units_at_start, expected_left, rate_per_week, shelf_price, unit_cost, clearance_price, pos_key)
       values ($1, $2, '2026-12-10', 'clearance', '2026-12-06T09:00:00+08:00', 'Owner', 4, 3, 1, 30, 12, 24, 'CLR-CREAM')`, [item, cream])).rejects.toThrow(/one way/);
  });

  test("a donation recorded puts the rest back on the list: it can be offered again", async () => {
    const db = await shop();
    const cream = await id(db, "Cream 1 L");
    const sat = on(db, "2026-12-05");
    await sat.owner.saveFoodBank({ name: "Food Aid Foundation", whatsapp: null, leadDays: 2 });
    await sat.owner.offerDonation(cream, "2026-12-10");
    await sat.owner.recordDonation(cream, "2026-12-10", 2);
    const sun = on(db, "2026-12-06");
    expect((await sun.owner.nearDate()).find((c) => c.product === "Cream 1 L")!.handledBy).toBeNull();
    await expect(sun.owner.offerDonation(cream, "2026-12-10")).resolves.toMatchObject({ offered: 2, waiting: true });
  });

  test("r2 #6: butter (it sells) is offered nothing 5 days out, then its clearance 4 days out; a donation is refused meanwhile", async () => {
    const db = await shop();
    const butter = await id(db, "Butter 250 g");
    const sun = on(db, "2026-12-06");
    await sun.owner.saveFoodBank({ name: "Food Aid Foundation", whatsapp: null, leadDays: 2 });
    expect((await sun.owner.nearDate()).find((c) => c.product === "Butter 250 g")).toBeUndefined();
    await expect(sun.owner.offerDonation(butter, "2026-12-11")).rejects.toThrow(/No donation for this batch now/);
    const mon = (await on(db, "2026-12-07").owner.nearDate()).find((c) => c.product === "Butter 250 g")!;
    expect(mon.suggestion).toMatchObject({ clearance: { price: 8.4 }, set: null, donate: false });
  });

  test("r2 #5: Donated ✓ twice at once records the donation once", async () => {
    const db = await shop();
    const cream = await id(db, "Cream 1 L");
    const mon = on(db, "2026-12-07");
    await mon.owner.saveFoodBank({ name: "Food Aid Foundation", whatsapp: null, leadDays: 2 });
    await mon.owner.offerDonation(cream, "2026-12-10");
    const tue = on(db, "2026-12-08", "17:00:00");
    const results = await Promise.allSettled([tue.owner.recordDonation(cream, "2026-12-10", 4), on(db, "2026-12-08", "17:00:01").owner.recordDonation(cream, "2026-12-10", 4)]);
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const moves = await db.as(OWNER).query<{ q: string }>(`select quantity as q from stock_movements where kind = 'donated'`);
    expect(moves.map((m) => Number(m.q))).toEqual([-4]);
  });

  test("r2 #14: a CSV cell that starts with = + - @ is never read as a formula", async () => {
    const db = await shop();
    const cream = await id(db, "Cream 1 L");
    const mon = on(db, "2026-12-07");
    await mon.owner.saveFoodBank({ name: "+SUM(1,2)", whatsapp: null, leadDays: 2 });
    await db.as(OWNER).query(`update products set name = '=HYPERLINK("x") Cream 1 L' where id = $1`, [cream]);
    await mon.owner.offerDonation(cream, "2026-12-10");
    await on(db, "2026-12-08").owner.recordDonation(cream, "2026-12-10", 4);
    const csv = await on(db, "2026-12-21").owner.esgCsv();
    const row = csv.split("\n").find((l) => l.startsWith("2026-12-08,"))!;
    expect(row).toBe(`2026-12-08,"'+SUM(1,2)","'=HYPERLINK(""x"") Cream 1 L",2026-12-10,4,4,48`);
  });
});
