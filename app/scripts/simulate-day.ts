/**
 * `npm run simulate`: the real shop's week first (build review round 2: the sample shop set up through the
 * Owner's own steps, quotes on Telegram read by Stockvia's own reader, Yes, the 12-hour reminder, booking-in
 * and a customer's pickup), then the engine underneath on a full day (receiving with photos, POS, stock,
 * planning) on the backend's test bakery. Everything is invented sample data in an in-memory database; photos
 * are answered by the mock Vision (scripted replies), not by a model. Nothing is sent to anyone.
 */
import { openBakery } from "../src/packages/day/index.js";
import { openDb, OWNER, STAFF } from "../src/packages/db/index.js";
import { DEMO, DEMO_PHOTOS, demoPosCsvForToday, seedDemoBakery } from "../src/packages/demo-bakery/index.js";
import { mockVision } from "../src/packages/vision/mock.js";
import { runShopStory } from "../src/packages/screens/shop-story.js";

const title = (text: string) => console.log(`\n=== ${text} ===`);
const rm = (n: number | null) => (n === null ? "price unknown" : `RM ${n.toFixed(2)}`);

// The real shop's week: the same screens' functions the shop's pages call.
console.log("Stockvia real shop (the sample baking-supplies shop; no ILMU, Telegram and payments in memory)");
await runShopStory({ log: (line) => console.log(`  ${line}`) });

const db = await openDb();
const ids = await seedDemoBakery(db);
const bakery = openBakery({ db, vision: mockVision(DEMO_PHOTOS), name: DEMO.bakeryName });
console.log(`\n\n######## The engine underneath: a full day at ${DEMO.bakeryName}, ${DEMO.today} (the backend's test bakery; photos answered by the mock Vision)`);

title("06:30  Baker confirms today's Bake Plan");
await bakery.bakePlan(STAFF).confirm(DEMO.today, { at: `${DEMO.today}T06:30:00+08:00` });
for (const p of await bakery.bakePlan(STAFF).get(DEMO.today)) console.log(`  ${p.product}: baked ${p.actual}`);

title("09:10  Eggs arrive (Ladang Telur)");
const r = bakery.receiving(STAFF);
const eggs = await r.start({ supplierId: ids.supplierId["Ladang Telur"]!, receivedAt: `${DEMO.today}T09:10:00+08:00` });
await r.readInvoice(eggs, { ref: "eggs-invoice.jpg" });
await r.inspectGoods(eggs, { ref: "eggs-goods.jpg" });
for (const l of (await r.get(eggs)).lines) {
  console.log(`  ${l.ingredient}: ${l.deliveredQuantity} on the invoice, AI says ${l.aiStatus} (${l.aiDefects}) → ${l.status}`);
  await r.confirmLine(l.id, { rejectedQuantity: 6 });
}
await r.close(eggs);
console.log("  Staff confirm: 6 rejected, 294 accepted into stock");

title("10:30  Cream arrives (Dairy Segar)");
const cream = await r.start({ supplierId: ids.supplierId["Dairy Segar"]!, receivedAt: `${DEMO.today}T10:30:00+08:00` });
await r.readInvoice(cream, { ref: "cream-invoice.jpg" });
await r.inspectGoods(cream, { ref: "cream-goods.jpg" });
for (const l of (await r.get(cream)).lines) {
  const label = await r.readExpiry(l.id, { ref: "cream-label.jpg" });
  console.log(`  ${l.ingredient}: ${l.deliveredQuantity} delivered, AI says ${l.aiStatus} → ${l.status}; label read: expires ${label.expiryDate}`);
  await r.confirmLine(l.id, { rejectedQuantity: 0 });
}
await r.close(cream);

title("20:00  Closing: POS export imported");
const imported = await bakery.sales(OWNER).importPosCsv(demoPosCsvForToday());
const day = await bakery.sales(OWNER).daySummary(DEMO.today);
console.log(`  ${imported.receipts} receipts, ${day.units} units, ${rm(day.revenue)}`);
for (const p of day.products) {
  console.log(`  ${p.product}: sold ${p.sold}, left ${p.left}${p.soldOutAt ? `, SOLD OUT at ${p.soldOutAt}` : ""}`);
}

title("Stock after today");
const onHand = await bakery.stock(OWNER).onHand();
console.log("  " + Object.entries(onHand).map(([name, q]) => `${name} ${q}`).join(" · "));
for (const lot of await bakery.stock(OWNER).useFirst({ today: DEMO.today, withinDays: 7 })) {
  console.log(`  use first: ${lot.ingredient} ${lot.remaining} expires ${lot.expiryDate} (${lot.daysLeft} days)`);
}

title(`Evening: Bake Plan for ${DEMO.tomorrow}`);
for (const p of await bakery.planning(OWNER).planBakeDay(DEMO.tomorrow)) {
  console.log(`  ${p.product}: ${p.planned}`);
  for (const reason of p.forecast.reasons) console.log(`      ${reason}`);
}

title("What the last 8 weeks of sales say");
const insights = await bakery.insights(OWNER).report({ asOf: DEMO.today });
for (const s of insights.substitutions) {
  console.log(`  Substitution: when ${s.from} sells out, ${s.to} sells ${s.averageRatio.toFixed(1)}× faster (seen on ${s.days} of ${s.sellOutDays} Sell-out days)`);
}
for (const d of insights.declines) console.log(`  Decline: ${d.product} down ${(d.drop * 100).toFixed(0)}% (${d.previous} → ${d.recent} in 4 weeks)`);
for (const b of insights.bundles) {
  console.log(`  Bundle: ${b.a} + ${b.b}, together on ${(b.support * 100).toFixed(1)}% of receipts, lift ${b.lift.toFixed(2)}`);
}

// Last Tuesday, the day of the week Kaya roll keeps selling out (tomorrow is a Tuesday too).
const lastTuesday = new Date(Date.parse(`${DEMO.tomorrow}T00:00:00Z`) - 7 * 86_400_000).toISOString().slice(0, 10);
for (const lost of await bakery.insights(OWNER).lostSales({ date: lastTuesday })) {
  console.log(
    `  Sell-out cost on ${lost.date}: ${lost.product} gone at ${lost.soldOutAt} after ${lost.sold} sold; demand about ${lost.demand}, so ${lost.units} more could have sold (${rm(lost.value)})`,
  );
}

title("Draft purchase orders (Owner reviews, then sends from WhatsApp)");
const { orders, unassigned, shortBeforeDelivery } = await bakery
  .orders(OWNER)
  .suggest({ from: DEMO.tomorrow, to: DEMO.tomorrow, deliverOn: DEMO.tomorrow });
for (const s of shortBeforeDelivery) {
  console.log(`  WARNING: the ${s.firstShortOn} bake starts before this order arrives, and stock is ${s.short} ${s.unit} short of ${s.ingredient}: buy some tonight or bake less`);
}
for (const o of orders) {
  console.log(`  ${o.supplier}${o.supplierIsContract ? " (Contract Supplier)" : ""}: ${rm(o.total)}`);
  for (const l of o.lines) console.log(`      ${l.ingredient}: ${l.quantity} ${l.unit}   ${l.explanation}`);
}
if (unassigned.length) console.log(`  No Supplier set for: ${unassigned.map((l) => l.ingredient).join(", ")}`);

title("Messages the agent prepared (nothing is sent)");
const agent = bakery.agent(OWNER);
for (const m of await agent.orderMessages()) console.log(`--- order to ${m.supplier}\n${m.text}\n${m.link.slice(0, 60)}…`);
for (const m of await agent.negotiationMessages({ today: DEMO.today })) {
  console.log(`--- price request to ${m.supplier} for ${m.ingredient} (evidence: ${m.evidence.supplier}, RM ${m.evidence.unitPrice.toFixed(2)} on ${m.evidence.quotedOn})\n${m.text}`);
}
for (const ret of await bakery.returns(OWNER).suggested({ at: `${DEMO.today}T21:00:00+08:00` })) {
  console.log(`--- Return claim to ${ret.supplier}\n${(await agent.returnMessage(ret.id, { at: `${DEMO.today}T21:00:00+08:00` })).text}`);
}

await db.close();

// A seeded database template may stay open for the next store: end here.
process.exit(0);
