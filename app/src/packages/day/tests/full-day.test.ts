import { beforeAll, describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF, type Db } from "../../db/index.js";
import { DEMO, DEMO_PHOTOS, demoPosCsvForToday, seedDemoBakery, type DemoBakeryIds } from "../../demo-bakery/index.js";
import { mockVision } from "../../vision/mock.js";
import { openBakery, type Bakery, type PlannedProduct } from "../index.js";

let db: Db;
let bakery: Bakery;
let ids: DemoBakeryIds;
let planned: PlannedProduct[];
let suggestion: Awaited<ReturnType<ReturnType<Bakery["orders"]>["suggest"]>>;

/** Monday 30 Nov 2026 at Roti Kita Bakery, from the morning bake to the evening orders. */
beforeAll(async () => {
  db = await openDb();
  ids = await seedDemoBakery(db);
  bakery = openBakery({ db, vision: mockVision(DEMO_PHOTOS), name: DEMO.bakeryName });

  // 06:30 the baker taps "done as planned"
  await bakery.bakePlan(STAFF).confirm(DEMO.today, { at: `${DEMO.today}T06:30:00+08:00` });

  // 09:10 eggs arrive: 300 on the invoice, the photo shows 6 cracked
  const r = bakery.receiving(STAFF);
  const eggs = await r.start({ supplierId: ids.supplierId["Ladang Telur"]!, receivedAt: `${DEMO.today}T09:10:00+08:00` });
  await r.readInvoice(eggs, { ref: "eggs-invoice.jpg" });
  await r.inspectGoods(eggs, { ref: "eggs-goods.jpg" });
  await r.confirmLine((await r.get(eggs)).lines[0]!.id, { rejectedQuantity: 6 });
  await r.close(eggs);

  // 10:30 cream arrives: fresh, label says 6 Dec
  const cream = await r.start({ supplierId: ids.supplierId["Dairy Segar"]!, receivedAt: `${DEMO.today}T10:30:00+08:00` });
  await r.readInvoice(cream, { ref: "cream-invoice.jpg" });
  await r.inspectGoods(cream, { ref: "cream-goods.jpg" });
  const creamLine = (await r.get(cream)).lines[0]!;
  await r.readExpiry(creamLine.id, { ref: "cream-label.jpg" });
  await r.confirmLine(creamLine.id, { rejectedQuantity: 0 });
  await r.close(cream);

  // 20:00 closing: today's POS export
  await bakery.sales(OWNER).importPosCsv(demoPosCsvForToday());

  // evening: tomorrow's Bake Plan and what to buy for it
  planned = await bakery.planning(OWNER).planBakeDay(DEMO.tomorrow);
  suggestion = await bakery.orders(OWNER).suggest({ from: DEMO.tomorrow, to: DEMO.tomorrow, deliverOn: DEMO.tomorrow });
}, 180_000);

describe("a full day at the demo bakery (S1)", () => {
  test("tomorrow's bake starts before the orders arrive, so the Owner is told what stock cannot cover (review B16)", () => {
    // Butter: need 3.545 kg − 0.975 kg in stock = 2.57 kg short; Flour: 11.89 kg − 6.15 kg = 5.74 kg short.
    expect(suggestion.shortBeforeDelivery).toEqual([
      { ingredient: "Butter", unit: "kg", short: 2.57, firstShortOn: DEMO.tomorrow },
      { ingredient: "Flour", unit: "kg", short: 5.74, firstShortOn: DEMO.tomorrow },
    ]);
  });

  test("stock reflects the morning bake and only the accepted part of each Delivery", async () => {
    const onHand = await bakery.stock(OWNER).onHand();
    // Baked today: Kaya 60, Pandan 46, Coffee bun 44, Egg tart 49, Croissant 29, Muffin 24.
    // Eggs used: 60×0.2 + 46×0.2 + 44×0.1 + 49×1 + 29×0.1 + 24×0.5 = 89.5 → 120 − 89.5 + (300 − 6) = 324.5
    expect(onHand.Eggs).toBe(324.5);
    // Cream used: 49 × 0.02 = 0.98 → 3 − 0.98 + 6 = 8.02
    expect(onHand.Cream).toBe(8.02);
    // Flour used: 60×0.06 + 46×0.06 + 44×0.07 + 49×0.03 + 29×0.06 + 24×0.05 = 13.85 → 20 − 13.85 = 6.15
    expect(onHand.Flour).toBe(6.15);
  });

  test("the cracked eggs wait as a Return draft against the right Supplier", async () => {
    const returns = await bakery.returns(OWNER).list();
    expect(returns.map((x) => [x.supplier, x.ingredient, x.quantity, x.status])).toEqual([["Ladang Telur", "Eggs", 6, "draft"]]);
  });

  test("the use-first list shows the cream that expires soonest, with what is left of it", async () => {
    const list = await bakery.stock(OWNER).useFirst({ today: DEMO.today, withinDays: 7 });
    expect(list.map((l) => [l.ingredient, l.remaining, l.expiryDate])).toEqual([
      ["Cream", 2.02, "2026-12-03"], // opening 3 l minus the 0.98 l baked today
      ["Cream", 6, "2026-12-06"], // today's Delivery, date read from the label
    ]);
  });

  test("the day summary adds up", async () => {
    const day = await bakery.sales(OWNER).daySummary(DEMO.today);
    // Units: 56 + 30 + 40 + 45 + 25 + 20 = 216
    // Revenue: 56×2.80 + 30×2.50 + 40×3.50 + 45×2.20 + 25×4.50 + 20×4.00 = 663.30
    expect([day.units, day.revenue]).toEqual([216, 663.3]);
    expect(day.products[0]).toEqual({ product: "Kaya roll", sold: 56, revenue: 156.8, produced: 60, left: 4, soldOutAt: null });
  });

  test("tomorrow's Bake Plan raises Kaya roll, by no more than 20%, and says why", async () => {
    const kaya = planned.find((p) => p.product === "Kaya roll")!;
    // Usual Tuesday production (last 4 Tuesdays: 38, 38, 60, 38) = 38; demand is about 55; cap 38 × 1.2 = 45.6 → 46
    expect(kaya.planned).toBe(46);
    expect(kaya.forecast.earlySellOuts).toEqual({ count: 3, of: 4 });
    expect(kaya.forecast.reasons.join(" ")).toMatch(/3 of the last 4 Tuesdays/);
    const saved = await bakery.bakePlan(STAFF).get(DEMO.tomorrow);
    expect(saved.find((p) => p.product === "Kaya roll")!.planned).toBe(46);
    expect(saved.every((p) => !p.confirmed)).toBe(true);
  });

  test("the planted patterns are found: Substitution, decline and bundle", async () => {
    const report = await bakery.insights(OWNER).report({ asOf: DEMO.today });
    expect(report.substitutions.map((s) => [s.from, s.to, s.days])).toEqual([["Kaya roll", "Pandan roll", 4]]);
    // Chocolate muffin: 4 weeks at 20/day (26 at weekends) = 608 against 4 weeks at 30/day (39) = 912 → down one third
    expect(report.declines.map((d) => d.product)).toEqual(["Chocolate muffin"]);
    expect(report.declines[0]!.drop).toBeCloseTo(1 / 3, 5);
    expect(report.bundles.map((b) => [b.a, b.b])).toEqual([["Coffee bun", "Egg tart"]]);
  });

  test("draft purchase orders round up to packs and are grouped per Supplier", async () => {
    const orders = await bakery.orders(OWNER).list();
    const line = (supplier: string, ingredient: string) => orders.find((o) => o.supplier === supplier)?.lines.find((l) => l.ingredient === ingredient);
    // Flour: about 11.7 kg needed + 5 buffer − 6.15 in stock ≈ 10.5 kg → one 25 kg bag
    expect(line("Kilang Tepung Maju", "Flour")!.quantity).toBe(25);
    // Butter: 5 − 4.025 baked today = 0.975 kg left; about 3.5 needed + 2 buffer − 0.975 ≈ 4.5 → 5 × 1 kg
    expect(line("Dairy Segar", "Butter")!.quantity).toBe(5);
    expect(orders.every((o) => o.status === "draft" && o.paymentStatus === "unpaid")).toBe(true);
  });

  test("the agent prepares the order for WhatsApp and negotiates only where there is no contract", async () => {
    const agent = bakery.agent(OWNER);
    const dairy = (await agent.orderMessages()).find((m) => m.supplier === "Dairy Segar")!;
    expect(dairy.text).toContain("Roti Kita Bakery");
    expect(dairy.text).toContain("- Butter: 5 kg");
    expect(dairy.text).not.toContain("RM");
    expect(dairy.link.startsWith("https://wa.me/60111000002?text=")).toBe(true);

    // Flour also has a cheaper quote (RM 2.90 against 3.20), but Kilang Tepung Maju is a Contract Supplier.
    const asks = await agent.negotiationMessages({ today: DEMO.today });
    expect(asks.map((m) => [m.supplier, m.ingredient, m.savingPerUnit])).toEqual([["Dairy Segar", "Butter", 1.3]]); // 18.50 − 17.20
    expect(asks[0]!.text).not.toContain("Kedai Runcit Hock");
  });

  test("the agent prepares the Return claim for the cracked eggs", async () => {
    const [draft] = await bakery.returns(OWNER).list();
    const message = await bakery.agent(OWNER).returnMessage(draft!.id, { at: `${DEMO.today}T21:00:00+08:00` });
    expect(message.text).toContain("Quantity: 6 pcs");
    expect(message.text).toContain("cracked shells");
    expect(message.text).toContain("30 Nov 2026");
    expect(message.link.startsWith("https://wa.me/60111000003?text=")).toBe(true);
  });

  test("Staff cannot plan, see orders or prepare Supplier messages, even straight in the database", async () => {
    await expect(bakery.planning(STAFF).planBakeDay(DEMO.tomorrow)).rejects.toThrow(/Only the Owner/);
    await expect(bakery.orders(STAFF).list()).rejects.toThrow(/Only the Owner/);
    await expect(bakery.agent(STAFF).orderMessages()).rejects.toThrow(/Only the Owner/);
    await expect(db.as(STAFF).query(`select * from purchase_orders`)).rejects.toThrow(/permission denied/);
    await expect(db.as(STAFF).query(`select * from festive_days`)).rejects.toThrow(/permission denied/);
  });

  test("the Owner edits a quantity and the total follows; payment is recorded, never made", async () => {
    const orders = bakery.orders(OWNER);
    const dairy = (await orders.list()).find((o) => o.supplier === "Dairy Segar")!;
    const butter = dairy.lines.find((l) => l.ingredient === "Butter")!;
    // The draft holds only Butter: 5 kg × RM 18.50 = RM 92.50
    expect(dairy.total).toBe(92.5);
    const edited = await orders.editLine(butter.id, 6);
    // 6 kg × RM 18.50 = RM 111.00
    expect(edited.total).toBe(111);

    await orders.confirm(dairy.id, { at: `${DEMO.today}T21:05:00+08:00` });
    await orders.recordPayment(dairy.id, { status: "monthly_terms", dueOn: "2026-12-31" });
    const after = (await orders.list()).find((o) => o.id === dairy.id)!;
    expect([after.status, after.paymentStatus, after.paymentDueOn]).toEqual(["confirmed", "monthly_terms", "2026-12-31"]);
    await expect(orders.editLine(butter.id, 7)).rejects.toThrow(/only a draft can be edited/);
  });
});
