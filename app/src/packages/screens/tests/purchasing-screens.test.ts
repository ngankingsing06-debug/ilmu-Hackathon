// The AI Purchasing Assistant's evening on the Owner's screens (pic/stockvia-quotes-1…6): the Buy step's
// drafts compared as one order, a counter-offer drafted and marked sent, the Supplier's reply read by the
// sample reader and saved, the price accepted, the comparison used for tonight's messages.
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { openDemoStore, type DemoStore } from "../demo-store.js";
import { RETAIL_REPLY } from "../retail-demo-data.js";

const butter = "Dairy Segar Unsalted Butter 250 g";
const choc = "Cocoa House Dark Chocolate 500 g";
const sugar = "Sweet Mill Caster Sugar 1 kg";
const cream = "Dairy Segar Whipping Cream 1 L";
const flour = "Mill House Cake Flour 1 kg";

let store: DemoStore;
beforeEach(async () => {
  store = await openDemoStore({ retail: true });
  // The evening as the demo tells it: today's sales are in (Today → "Use the starter shop's export").
  await store.owner().importSamplePos();
}, 60_000);

describe("Quotes step (pic/stockvia-quotes-1)", () => {
  it("compares the Buy step's drafts as one order and says how its total relates to the Buy list", async () => {
    const q = await store.owner().purchasing.compare();

    expect(q.deliverOn).toBe("2026-12-01");
    expect(q.total).toBe(568.6);
    expect(q.orderCount).toBe(3);
    expect([q.savedByCombining, q.itemByItemTotal]).toEqual([7.2, 322]);
    expect(q.moved).toEqual([{ item: butter, from: "Dairy Segar", to: "Penang Baking Supply" }]);
    // The Buy list priced each item at its usual Supplier's price on record (20 Nov).
    expect(q.buyList).toEqual({ total: 567, pricedOn: "2026-11-20" });
    expect(q.priceChanges.map((p) => [p.item, p.change])).toEqual([[butter, -7.2], [choc, 8.8]]);

    const penang = q.orders.find((o) => o.supplier === "Penang Baking Supply")!;
    expect(penang).toMatchObject({ total: 314.8, freeDelivery: true, freeDeliveryFrom: 150 });

    const b = q.items.find((i) => i.item === butter)!;
    expect(b.options.map((o) => [o.supplier, o.total, o.inOrder, o.excluded])).toEqual([
      ["Penang Baking Supply", 133.8, true, null],
      ["Dairy Segar", 126, false, null],
      ["Bake Mart KL", 220.8, false, "late"],
    ]);
    expect(b.options[0]).toMatchObject({ orderGoods: 118.8, aloneFee: 15 });
    expect(b.options[2]).toMatchObject({ source: "sample", mustBuyMinimum: true });

    const c = q.items.find((i) => i.item === choc)!;
    expect(c.room).toMatchObject({ supplier: "Penang Baking Supply", offer: 17.6, maxUnitPrice: 18, sellingPrice: 21.9, counter: 17.2,
      target: { unitPrice: 16.8, supplier: "Dairy Segar", quotedOn: "2026-11-25", arrivesOn: "2026-12-03" } });
    expect(q.items.find((i) => i.item === sugar)!.room).toBeNull();

    expect(q.unquoted).toEqual([expect.objectContaining({ item: cream, quantity: 6, supplier: "Dairy Segar", unitPrice: 17.5, total: 105 })]);
    expect(q.unquoted[0]!.askSuppliers.map((s) => s.name)).toContain("Penang Baking Supply");
    expect(q.contract).toEqual([expect.objectContaining({ item: flour, supplier: "Kilang Tepung Maju", quantity: 24, unitPrice: 6.2, total: 148.8, leadDays: 1 })]);
  });

  it("drafts a quote request for an item nobody quoted", async () => {
    const owner = store.owner().purchasing;
    const q = await owner.compare();
    const ask = q.unquoted[0]!.askSuppliers.find((s) => s.name === "Penang Baking Supply")!;
    const draft = await owner.askForQuote(q.unquoted[0]!.ingredientId, ask.supplierId);
    expect(draft.text).toContain(`- ${cream}: 6 pcs`);
    expect(draft.text).toContain("Could you quote us");
    await owner.markQuoteRequestSent(q.unquoted[0]!.ingredientId, ask.supplierId);
    expect((await owner.compare()).unquoted[0]!.asked).toEqual(["Penang Baking Supply"]);
  });
});

describe("Negotiation, reply and messages (pic/stockvia-quotes-2…4)", () => {
  it("counter-offer → sample reader → accept → the order message confirms the agreed price", async () => {
    const owner = store.owner();
    const p = owner.purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;

    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    let n = await p.negotiation(id);
    expect(n).toMatchObject({ status: "countered", firstOffer: 17.6, counterOffer: 17.2, quantity: 8, maxUnitPrice: 18, maxOrderTotal: 600, sellingPrice: 21.9 });
    expect(n.firstQuote).toMatchObject({ source: "price_list", quotedOn: "2026-11-29", deliveryFee: 15, freeDeliveryFrom: 150, validUntil: "2026-12-05" });
    expect(n.messages[0]).toMatchObject({ direction: "out", sentAt: null });
    expect(n.messages[0]!.text).toContain("could you do RM 17.20 each");
    expect(n.suppliers.find((s) => s.name === "Bake Mart KL")).toMatchObject({ sample: true, mayNegotiate: false });
    expect(n.suppliers.find((s) => s.name === "Kilang Tepung Maju")).toMatchObject({ contract: true });
    // The Quotes page now shows the thread instead of the button.
    expect((await p.compare()).items.find((i) => i.item === choc)!.thread).toMatchObject({ id, status: "countered" });

    await p.markCounterSent(id);
    n = await p.negotiation(id);
    expect(n.messages[0]!.sentAt).not.toBeNull();

    const read = await p.readReply(id, { text: RETAIL_REPLY });
    expect(read.reader).toEqual({ using: "sample", model: null });
    expect(read.sampleReplies[0]).toBe(RETAIL_REPLY);
    if (!read.ok) throw new Error(read.reason);
    expect(read.reading).toMatchObject({ unitPrice: 17.3, arrivesOn: "2026-12-01", validUntil: "2026-12-05", deliveryFee: null, minimumQuantity: null });
    expect(read.evidence).toMatchObject({ unitPrice: "RM17.30 lowest", arrivesOn: "Can send Tuesday", validUntil: "until 5/12" });
    expect(read.kept).toEqual({ deliveryFee: 15, freeDeliveryFrom: 150, minimumQuantity: 0, quotedOn: "2026-11-29", source: "price_list" });
    expect(read.preview).toMatchObject({ quantity: 8, unitPrice: 17.3, total: 138.4, was: 140.8, orderGoods: 312.4, freeDeliveryFrom: 150, staysFree: true });

    n = await p.saveReply(id, { text: RETAIL_REPLY, values: read.reading });
    expect(n).toMatchObject({ status: "ready", proposedPrice: 17.3, case: "ready" });
    expect((await p.needsYou()).map((x) => [x.id, x.case])).toEqual([[id, "ready"]]);

    n = await p.accept(id);
    expect(n).toMatchObject({ status: "accepted", agreedPrice: 17.3, saved: 2.4 });
    expect(await p.needsYou()).toEqual([]);

    await p.useComparison();
    // The Buy step keeps the drafts made from the comparison.
    const buy = await owner.whatToBuy();
    expect(buy.orders.map((o) => [o.supplier, o.total])).toEqual([["Dairy Segar", 105], ["Kilang Tepung Maju", 148.8], ["Penang Baking Supply", 312.4]]);
    expect((await owner.whatToBuy()).orders.find((o) => o.supplier === "Penang Baking Supply")!.lines.map((l) => l.ingredient)).toEqual([choc, butter, sugar]);

    const messages = (await owner.messages()).messages;
    // The order with an agreed price comes first (review r4 nit).
    expect(messages.map((m) => [m.kind, m.supplier])).toEqual([["order", "Penang Baking Supply"], ["order", "Dairy Segar"], ["order", "Kilang Tepung Maju"]]);
    const penang = messages.find((m) => m.supplier === "Penang Baking Supply")!;
    expect(penang.text).toContain(`As agreed today: ${choc} at RM 17.30 each.`);
    expect(penang.order).toEqual({ items: 3, total: 312.4, contract: false, freeDeliveryFrom: 150, onRecord: [], deliverOn: "2026-12-01", addOn: false });
    expect(messages.find((m) => m.supplier === "Dairy Segar")!.order).toMatchObject({ items: 1, total: 105, onRecord: [cream] });

    const summary = (await p.summary())!;
    expect(summary).toMatchObject({ orders: 3, total: 566.2, maxOrderTotal: 600, largest: 312.4, savedByCombining: 7.2, counterSaved: 2.4, pricedOn: "2026-11-20" });
    expect(summary.counters).toEqual([{ item: choc, quantity: 8, perUnit: 0.3 }]);
    expect(summary.priceChanges.find((x) => x.item === choc)).toMatchObject({ change: 6.4, before: 8.8 });
  });

  it("after Use this comparison, a new suggestion (today's sales came in) is compared again, not wiped", async () => {
    const owner = store.owner();
    await owner.purchasing.compare();
    await owner.purchasing.useComparison();
    await owner.importSamplePos();
    const buy = await owner.whatToBuy();
    expect(buy.orders.find((o) => o.supplier === "Penang Baking Supply")!.lines.map((l) => l.ingredient)).toContain(butter);
    expect(buy.orders.flatMap((o) => o.lines).every((l) => l.quantity === l.suggested)).toBe(true);
  });

  it("a reply over their first offer is handed to the Owner, who may agree to it or close", async () => {
    const p = store.owner().purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    await p.markCounterSent(id);
    const n = await p.saveReply(id, { text: "RM17.90 boss. Can send Tuesday.", values: { unitPrice: 17.9, arrivesOn: "2026-12-01", validUntil: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null } });
    expect(n).toMatchObject({ status: "owner", case: "over_first_offer", reply: { unitPrice: 17.9, arrivesOn: "2026-12-01" } });
    const [held] = await p.needsYou();
    expect(held).toMatchObject({ id, case: "over_first_offer", canAgree: true, last: { direction: "in", text: "RM17.90 boss. Can send Tuesday." } });
    expect(await p.agreeAsOwner(id)).toMatchObject({ status: "accepted", agreedPrice: 17.9 });
  });

  it("refuses a reply the Owner typed wrong, and a negotiation that is not there", async () => {
    const p = store.owner().purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    const values = { unitPrice: 17.3, arrivesOn: "2026-12-01", validUntil: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null };
    await expect(p.saveReply(id, { text: "", values })).rejects.toThrow(/reply/);
    await expect(p.saveReply(id, { text: "ok", values: { ...values, unitPrice: -1 } })).rejects.toThrow(/price/);
    await expect(p.saveReply(id, { text: "ok", values: { ...values, arrivesOn: "2026-02-30" } })).rejects.toThrow(/day/);
    await expect(p.negotiation(9999)).rejects.toThrow(/negotiation/);
    await expect(p.draftCounterOffer(c.ingredientId, c.room!.supplierId)).rejects.toThrow(/Already negotiating/);
  });

  it("the Owner's limits change what the assistant may do", async () => {
    const p = store.owner().purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    await p.setItemLimit(c.ingredientId, 17);
    expect((await p.compare()).items.find((i) => i.item === choc)!.room).toBeNull();
    await p.setItemLimit(c.ingredientId, 18);
    await p.setMayNegotiate(c.room!.supplierId, false);
    expect((await p.compare()).items.find((i) => i.item === choc)!.room).toBeNull();
    await p.setMayNegotiate(c.room!.supplierId, true);
    await p.setOrderLimit(300);
    const q = await p.compare();
    expect(q.orders.find((o) => o.supplier === "Penang Baking Supply")!.overLimit).toBe(true);
    await expect(p.setItemLimit(c.ingredientId, -2)).rejects.toThrow(/limit/);
    const kilang = (await p.negotiationSuppliers()).find((s) => s.contract)!;
    await expect(p.setMayNegotiate(kilang.id, true)).rejects.toThrow(/contract/);
  });
});

/**
 * One source for every amount (review 2026-12-04 r1, B1/B2): Quotes' total once applied, the Messages
 * summary and the draft orders are the same money, and every "As agreed" price is the order line's price.
 */
async function amountsAgree(owner: ReturnType<DemoStore["owner"]>) {
  const buy = await owner.whatToBuy();
  const drafts = Math.round(buy.orders.reduce((n, o) => n + (o.total ?? NaN), 0) * 100) / 100;
  const lineTotals = buy.orders.map((o) => [o.supplier, o.total, Math.round((o.lines.reduce((n, l) => n + l.quantity * (l.unitPrice ?? NaN), 0) - o.discount) * 100) / 100, o.deliverOn] as const);
  const q = await owner.purchasing.compare();
  const s = (await owner.purchasing.summary())!;
  expect(q.applied).toBe(true);
  expect([q.total, s.total]).toEqual([drafts, drafts]);
  // A draft's total is its lines and delivery, less a whole-order discount (its own line).
  for (const [supplier, total, lines, deliverOn] of lineTotals) {
    // A later delivery agreed apart is its own order with its own fee (review r5, R5-1).
    const later = q.later.find((x) => x.supplier === supplier && x.arrivesOn === deliverOn);
    const fee = later ? Math.round((later.total - later.quantity * later.unitPrice) * 100) / 100 : q.orders.find((o) => o.supplier === supplier)?.deliveryFee ?? 0;
    expect([supplier, total]).toEqual([supplier, Math.round(((lines as number) + fee) * 100) / 100]);
  }
  await agreedSentencesTrue(owner);
  await everyNeedAccounted(owner);
  return { q, s, buy };
}

/**
 * Review 2026-12-04 r2, N1–N3: an "As agreed" sentence only ever states a number the Supplier agreed
 * to (a negotiation's agreed unit price, or a whole-order deal's total), and the order carries it.
 * Holds before and after "Next · messages".
 */
async function agreedSentencesTrue(owner: ReturnType<DemoStore["owner"]>) {
  const buy = await owner.whatToBuy();
  const q = await owner.purchasing.compare();
  const agreedUnit = new Map(q.items.flatMap((i) => (i.thread?.status === "accepted" ? [[`${i.thread.supplier}|${i.item}`, i.thread.agreedPrice!] as const] : [])));
  const agreedTotal = new Map(q.orders.flatMap((o) => (o.ask?.state === "agreed" ? [[o.supplier, o.ask.total!] as const] : [])));
  for (const m of (await owner.messages()).messages.filter((m) => m.kind === "order")) {
    const order = buy.orders.find((o) => `order:${o.id}` === m.id)!;
    for (const [, item, price] of m.text.matchAll(/As agreed today: (.+?) at RM ([\d.]+) each/g)) {
      expect([m.supplier, item, Number(price)]).toEqual([m.supplier, item, agreedUnit.get(`${m.supplier}|${item}`)]);
      expect([m.supplier, item, order.lines.find((l) => l.ingredient === item)!.unitPrice]).toEqual([m.supplier, item, Number(price)]);
    }
    for (const [, total] of m.text.matchAll(/As agreed today: RM ([\d.]+) for this order/g)) {
      expect([m.supplier, Number(total)]).toEqual([m.supplier, agreedTotal.get(m.supplier)]);
      expect([m.supplier, order.total]).toEqual([m.supplier, Number(total)]);
    }
  }
  const summary = await owner.purchasing.summary();
  for (const d of summary?.orderDeals ?? []) expect(d.saved).toBeGreaterThanOrEqual(0);
}

describe("one source for every amount (B1, B2)", () => {
  const values = (unitPrice: number) => ({ unitPrice, arrivesOn: "2026-12-01", validUntil: "2026-12-05", deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null });
  async function counter(owner: ReturnType<DemoStore["owner"]>) {
    const c = (await owner.purchasing.compare()).items.find((i) => i.item === choc)!;
    const { id } = await owner.purchasing.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    await owner.purchasing.markCounterSent(id);
    return id;
  }

  it("accept before Next", async () => {
    const owner = store.owner();
    const id = await counter(owner);
    await owner.purchasing.saveReply(id, { text: RETAIL_REPLY, values: values(17.3) });
    await owner.purchasing.accept(id);
    await owner.purchasing.useComparison();
    const { s } = await amountsAgree(owner);
    expect(s.total).toBe(566.2);
  });

  it("accept after Next: the drafts follow the agreed price", async () => {
    const owner = store.owner();
    await owner.purchasing.compare();
    await owner.purchasing.useComparison();
    const id = await counter(owner);
    await owner.purchasing.saveReply(id, { text: RETAIL_REPLY, values: values(17.3) });
    await owner.purchasing.accept(id);
    const { s, buy } = await amountsAgree(owner);
    expect(s.total).toBe(566.2);
    expect(buy.orders.find((o) => o.supplier === "Penang Baking Supply")!.total).toBe(312.4);
    expect(s).toMatchObject({ savedByCombining: 7.2, counterSaved: 2.4 });
  });

  it("the Owner agrees RM 17.90 after Next: every amount uses 17.90; the counter-offer cost RM 2.40 more", async () => {
    const owner = store.owner();
    await owner.purchasing.useComparison();
    const id = await counter(owner);
    await owner.purchasing.saveReply(id, { text: "RM17.90 boss. Can send Tuesday.", values: values(17.9) });
    await owner.purchasing.agreeAsOwner(id);
    const { q, s, buy } = await amountsAgree(owner);
    expect(buy.orders.find((o) => o.supplier === "Penang Baking Supply")!.total).toBe(317.2);
    expect(q.items.find((i) => i.item === choc)!.options.find((o) => o.inOrder)!.unitPrice).toBe(17.9);
    expect(s).toMatchObject({ total: 571, counterSaved: 0, counters: [{ item: choc, quantity: 8, perUnit: -0.3 }] });
    expect(s.priceChanges.find((p) => p.item === choc)).toMatchObject({ change: 11.2, before: 8.8 });
  });

  it("close after Next: the price list stands", async () => {
    const owner = store.owner();
    await owner.purchasing.useComparison();
    const id = await counter(owner);
    await owner.purchasing.saveReply(id, { text: "RM17.90 boss. Can send Tuesday.", values: values(17.9) });
    await owner.purchasing.close(id);
    const { s } = await amountsAgree(owner);
    expect(s.total).toBe(568.6);
  });
});

describe("the Owner chooses another Supplier (review r1, item 5)", () => {
  it("butter from Dairy Segar: Penang's order stays over RM 150 (free), the total follows, and the orders agree", async () => {
    const owner = store.owner();
    const b = (await owner.purchasing.compare()).items.find((i) => i.item === butter)!;
    const dairy = b.options.find((o) => o.supplier === "Dairy Segar")!;
    let q = await owner.purchasing.chooseSupplier(b.ingredientId, dairy.supplierId);
    const item = q.items.find((i) => i.item === butter)!;
    expect(item.options.find((o) => o.inOrder)!.supplier).toBe("Dairy Segar");
    expect(item.chosenByYou).toBe(true);
    expect(q.total).toBe(575.8);
    await expect(owner.purchasing.chooseSupplier(b.ingredientId, b.options.find((o) => o.supplier === "Bake Mart KL")!.supplierId)).rejects.toThrow(/cannot be used/);
    await owner.purchasing.useComparison();
    await amountsAgree(owner);
    q = await owner.purchasing.chooseSupplier(b.ingredientId, null);
    expect(q.items.find((i) => i.item === butter)!.chosenByYou).toBe(false);
    expect((await amountsAgree(owner)).s.total).toBe(568.6);
  });
});

describe("Your limits, before any negotiation (review r1, item 4)", () => {
  it("lists every item's most per unit, the order limit and who may be negotiated; a new limit opens room to negotiate", async () => {
    const p = store.owner().purchasing;
    const l = await p.limits();
    expect(l.maxOrderTotal).toBe(600);
    expect(l.items.find((i) => i.item === choc)).toMatchObject({ maxUnitPrice: 18, sellingPrice: 21.9, tonight: true });
    expect(l.items.find((i) => i.item === cream)).toMatchObject({ maxUnitPrice: null, tonight: true });
    expect(l.items.find((i) => i.item === flour)).toMatchObject({ contract: true });
    expect(l.suppliers.map((s) => s.name)).toContain("Penang Baking Supply");
    const c = (await p.compare()).items.find((i) => i.item === sugar)!;
    expect(c.limit).toBe(5);
    await p.setItemLimit(l.items.find((i) => i.item === cream)!.ingredientId, 19);
    expect((await p.limits()).items.find((i) => i.item === cream)!.maxUnitPrice).toBe(19);
    await expect(p.setItemLimit(c.ingredientId, 0.001)).rejects.toThrow(/at least RM 0.01/);
  });

  it("Quotes shows an order over the order limit", async () => {
    const p = store.owner().purchasing;
    await p.setOrderLimit(300);
    const q = await p.compare();
    expect(q.maxOrderTotal).toBe(300);
    expect(q.orders.filter((o) => o.overLimit).map((o) => o.supplier)).toEqual(["Penang Baking Supply"]);
  });
});

describe("entering quotes (review r1, B3 and real-shop input)", () => {
  it("ask Penang for the cream → paste their quote → read → save: cream rides on Penang's free-delivery order", async () => {
    const owner = store.owner();
    const p = owner.purchasing;
    const u = (await p.compare()).unquoted[0]!;
    const penang = u.askSuppliers.find((s) => s.name === "Penang Baking Supply")!;
    await p.markQuoteRequestSent(u.ingredientId, penang.supplierId);
    const entry = await p.quoteEntry(u.ingredientId);
    expect(entry).toMatchObject({ item: cream, quantity: 6, asked: ["Penang Baking Supply"], reader: { using: "sample" } });
    expect(entry.sample).toMatchObject({ supplier: "Penang Baking Supply" });
    expect(entry.suppliers.map((s) => s.name)).not.toContain("Kilang Tepung Maju");
    const read = await p.readQuote(u.ingredientId, penang.supplierId, { text: entry.sample!.text });
    if (!read.ok) throw new Error(read.reason);
    expect(read.reading).toMatchObject({ unitPrice: 16.9, deliveryFee: 15, freeDeliveryFrom: 150, arrivesOn: "2026-12-01", validUntil: "2026-12-04" });
    const { quantity: _, ...values } = read.reading;
    const q = await p.addQuote(u.ingredientId, penang.supplierId, { source: "reply", text: entry.sample!.text, values });
    expect(q.unquoted).toEqual([]);
    expect(q.orders.find((o) => o.supplier === "Penang Baking Supply")!.items.map((i) => i.item)).toContain(cream);
    expect([q.orderCount, q.total]).toEqual([2, 565]);
    await p.useComparison();
    expect((await amountsAgree(owner)).s.total).toBe(565);
  });

  it("a price list typed by hand: butter from Dairy Segar at RM 9.50 wins; a price list needs its delivery fee", async () => {
    const p = store.owner().purchasing;
    const b = (await p.compare()).items.find((i) => i.item === butter)!;
    const dairy = b.options.find((o) => o.supplier === "Dairy Segar")!.supplierId;
    const values = { unitPrice: 9.5, arrivesOn: "2026-12-01", validUntil: "2026-12-06", deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null };
    await expect(p.addQuote(b.ingredientId, dairy, { source: "price_list", text: null, values })).rejects.toThrow(/delivery fee/);
    const q = await p.addQuote(b.ingredientId, dairy, { source: "price_list", text: null, values: { ...values, deliveryFee: 0 } });
    expect(q.items.find((i) => i.item === butter)!.options.find((o) => o.inOrder)).toMatchObject({ supplier: "Dairy Segar", unitPrice: 9.5, source: "price_list" });
    const kilang = (await p.negotiationSuppliers()).find((s) => s.contract)!;
    await expect(p.addQuote(b.ingredientId, kilang.id, { source: "price_list", text: null, values: { ...values, deliveryFee: 0 } })).rejects.toThrow(/contract/);
  });
});

describe("asking about the whole order (Q39, design review N6)", () => {
  it("Penang's order is RM 300 or more with free delivery: draft a discount ask; RM 300 back is taken and every amount follows", async () => {
    const owner = store.owner();
    const p = owner.purchasing;
    let q = await p.compare();
    const penang = q.orders.find((o) => o.supplier === "Penang Baking Supply")!;
    expect(penang.ask).toMatchObject({ kind: "discount", state: "none" });
    expect(q.orders.find((o) => o.supplier === "Dairy Segar")?.ask ?? null).toBeNull();
    const draft = await p.draftOrderAsk(penang.supplierId);
    expect(draft.text).toContain("Could you offer a discount for the combined order?");
    expect(draft.text).toContain("RM 314.80");
    await expect(p.answerOrderAsk(penang.supplierId, { text: "ok", deliveryFee: null, total: 300 })).rejects.toThrow(/sent/);
    await p.markOrderAskSent(penang.supplierId);
    q = await p.answerOrderAsk(penang.supplierId, { text: "OK boss RM300 for all.", deliveryFee: null, total: 300 });
    const after = q.orders.find((o) => o.supplier === "Penang Baking Supply")!;
    expect(after.ask).toMatchObject({ state: "agreed", total: 300 });
    // After a whole-order deal its items are not countered one by one.
    expect(q.items.find((i) => i.item === choc)!.room).toBeNull();
    // Recorded and ordered as exactly RM 300.00 (r2, N2): the sen left over go on a line.
    expect(after.total).toBe(300);
    await p.useComparison();
    const { buy } = await amountsAgree(owner);
    expect(buy.orders.find((o) => o.supplier === "Penang Baking Supply")!.total).toBe(300);
    const message = (await owner.messages()).messages.find((m) => m.supplier === "Penang Baking Supply")!;
    expect(message.text).toContain("As agreed today: RM 300.00 for this order.");
    expect((await p.summary())!.orderDeals).toEqual([{ supplier: "Penang Baking Supply", saved: 14.8 }]);
  });

  async function dealOf300(p: ReturnType<DemoStore["owner"]>["purchasing"]) {
    const penang = (await p.compare()).orders.find((o) => o.supplier === "Penang Baking Supply")!;
    await p.draftOrderAsk(penang.supplierId);
    await p.markOrderAskSent(penang.supplierId);
    await p.answerOrderAsk(penang.supplierId, { text: "OK boss RM300 for all.", deliveryFee: null, total: 300 });
    return penang.supplierId;
  }

  it("a quantity changed in Buy after the deal: the deal no longer holds, nothing extends it, no sentence, no negative saving (N1)", async () => {
    const owner = store.owner();
    await dealOf300(owner.purchasing);
    await owner.purchasing.useComparison();
    const line = (await owner.whatToBuy()).orders.find((o) => o.supplier === "Penang Baking Supply")!.lines.find((l) => l.ingredient === butter)!;
    await owner.setBuyQuantity(line.id, 24);
    const { buy, q, s } = await amountsAgree(owner);
    const penang = buy.orders.find((o) => o.supplier === "Penang Baking Supply")!;
    // 24 × 9.90 + 8 × 17.60 + 12 × 4.60: the price lists, not the deal.
    expect(penang.total).toBe(433.6);
    expect(q.orders.find((o) => o.supplier === "Penang Baking Supply")!.ask).toMatchObject({ state: "none", changed: true });
    expect(s.orderDeals).toEqual([]);
    expect((await owner.messages()).messages.find((m) => m.supplier === "Penang Baking Supply")!.text).not.toContain("for this order");
  });

  it("Messages opened before Next after a deal: the Buy step's drafts get no deal sentence (N3a)", async () => {
    const owner = store.owner();
    await dealOf300(owner.purchasing);
    const messages = (await owner.messages()).messages;
    expect(messages.some((m) => m.text.includes("As agreed"))).toBe(false);
    await agreedSentencesTrue(owner);
  });

  it("an answer that is not lower is handed to the Owner and changes nothing", async () => {
    const p = store.owner().purchasing;
    const penang = (await p.compare()).orders.find((o) => o.supplier === "Penang Baking Supply")!;
    await p.draftOrderAsk(penang.supplierId);
    await p.markOrderAskSent(penang.supplierId);
    const q = await p.answerOrderAsk(penang.supplierId, { text: "Sorry boss, price already lowest.", deliveryFee: null, total: null });
    expect(q.orders.find((o) => o.supplier === "Penang Baking Supply")).toMatchObject({ total: 314.8, ask: { state: "owner", reason: "The reply gives no new total for the order" } });
  });
});

describe("Close or Decide myself: the reply's price does not count (r2, N3b)", () => {
  const values = { unitPrice: 17.3, arrivesOn: "2026-12-01", validUntil: "2026-12-05", deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null };
  for (const how of ["close", "decideMyself"] as const) {
    it(`${how} then Next: chocolate at the price list's RM 17.60, and every sentence true`, async () => {
      const owner = store.owner();
      const p = owner.purchasing;
      const c = (await p.compare()).items.find((i) => i.item === choc)!;
      const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
      await p.markCounterSent(id);
      await p.saveReply(id, { text: RETAIL_REPLY, values });
      await p[how](id);
      await p.useComparison();
      const { buy, s } = await amountsAgree(owner);
      expect(buy.orders.find((o) => o.supplier === "Penang Baking Supply")!.lines.find((l) => l.ingredient === choc)!.unitPrice).toBe(17.6);
      expect(s).toMatchObject({ total: 568.6, counterSaved: 0 });
    });
  }

  it("Needs you, over their first offer: the price list is offered first, agreeing is the costlier option (N5)", async () => {
    const p = store.owner().purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    await p.markCounterSent(id);
    await p.saveReply(id, { text: "RM17.90 boss. Can send Tuesday.", values: { ...values, unitPrice: 17.9 } });
    const [held] = await p.needsYou();
    expect(held).toMatchObject({ case: "over_first_offer", fallback: { supplier: "Penang Baking Supply", unitPrice: 17.6, source: "price_list" }, canAgree: true });
    const q = await p.orderAtFallback(id);
    expect(q.items.find((i) => i.item === choc)!.options.find((o) => o.inOrder)).toMatchObject({ supplier: "Penang Baking Supply", unitPrice: 17.6 });
    expect((await p.negotiation(id)).status).toBe("closed");
    expect(await p.needsYou()).toEqual([]);
  });

  it("Needs you, too late: the best option that arrives in time is offered", async () => {
    const p = store.owner().purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    await p.markCounterSent(id);
    await p.saveReply(id, { text: "RM17.30 ok, can send Thursday.", values: { ...values, arrivesOn: "2026-12-03" } });
    const [held] = await p.needsYou();
    expect(held).toMatchObject({ case: "too_late", fallback: { supplier: "Penang Baking Supply", unitPrice: 17.6 } });
  });
});

describe("an item every quote of which is over its limit (r2, n4)", () => {
  it("is held, with the cheapest on-time quote offered: ordering it anyway buys it there", async () => {
    const p = store.owner().purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    await p.setItemLimit(c.ingredientId, 17);
    let q = await p.compare();
    expect(q.held).toEqual([expect.objectContaining({ item: choc, ingredientId: c.ingredientId, anyway: expect.objectContaining({ supplier: "Penang Baking Supply", unitPrice: 17.6, limit: 17 }) })]);
    q = await p.chooseSupplier(c.ingredientId, q.held[0]!.anyway!.supplierId);
    expect(q.held).toEqual([]);
    expect(q.items.find((i) => i.item === choc)!.options.find((o) => o.inOrder)).toMatchObject({ unitPrice: 17.6, overLimit: true });
  });
});

describe("the sample POS export keeps the demo story (r2, N4)", () => {
  it("after today's sales are in: combining saves, a counter-offer within the limits, every order under the RM 600 limit", async () => {
    const owner = store.owner();
    await owner.importSamplePos();
    const q = await owner.purchasing.compare();
    expect(q.savedByCombining).toBeGreaterThan(0);
    expect(q.orders.every((o) => !o.overLimit)).toBe(true);
    expect(q.total).toBeLessThanOrEqual(700);
    expect(q.items.find((i) => i.item === choc)!.room).toMatchObject({ offer: 17.6, counter: 17.2 });
  });
});

describe("replies at the wrong moment (review r1, B5, B7)", () => {
  const values = { unitPrice: 17.3, arrivesOn: "2026-12-01", validUntil: null, deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null };
  it("no reply before the counter-offer is marked sent", async () => {
    const p = store.owner().purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    await expect(p.readReply(id, { text: RETAIL_REPLY })).rejects.toThrow(/Mark the counter-offer as sent first/);
    await expect(p.saveReply(id, { text: RETAIL_REPLY, values })).rejects.toThrow(/Mark the counter-offer as sent first/);
  });

  it("a reply saved after the negotiation was closed in another tab says nothing was saved", async () => {
    const p = store.owner().purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    await p.markCounterSent(id);
    await p.close(id);
    await expect(p.saveReply(id, { text: RETAIL_REPLY, values })).rejects.toThrow(/closed in another tab or window: their reply was not saved/);
  });
});

describe("messages to Suppliers in the shop's language (r2, n6)", () => {
  it("Malay: the counter-offer, the quote request and the order messages", async () => {
    const owner = store.owner();
    await owner.setLanguage("ms");
    const p = owner.purchasing;
    const q = await p.compare();
    const c = q.items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    expect((await p.negotiation(id)).messages[0]!.text).toContain("boleh beri RM 17.20 seunit");
    const u = q.unquoted[0]!;
    expect((await p.askForQuote(u.ingredientId, u.askSuppliers[0]!.supplierId)).text).toContain("Boleh beri sebut harga");
    const penang = q.orders.find((o) => o.supplier === "Penang Baking Supply")!;
    expect((await p.draftOrderAsk(penang.supplierId)).text).toContain("Boleh beri diskaun");
    expect((await owner.messages()).messages.every((m) => m.kind !== "order" || m.text.startsWith("Salam "))).toBe(true);
    await expect(owner.setLanguage("fr" as never)).rejects.toThrow(/language/);
  });

  it("Chinese order messages; English stays the default", async () => {
    const owner = store.owner();
    expect((await owner.messages()).messages[0]!.text.startsWith("Hello ")).toBe(true);
    await owner.setLanguage("zh");
    expect((await owner.messages()).messages.filter((m) => m.kind === "order").every((m) => m.text.endsWith("请确认能否送货。谢谢。"))).toBe(true);
  });
});

/**
 * Review r3, I2: no silent under-ordering. Every needed item is ordered in full, or shown as not ordered
 * with its reason, in every state.
 */
async function everyNeedAccounted(owner: ReturnType<DemoStore["owner"]>) {
  const q = await owner.purchasing.compare();
  const buy = await owner.whatToBuy();
  for (const need of q.needs) {
    const ordered = buy.orders.flatMap((o) => o.lines).filter((l) => l.ingredient === need.item).reduce((n, l) => n + l.quantity, 0);
    // Before Next the Buy step's drafts order everything (Messages says the quotes are not applied yet).
    const held = q.applied ? q.held.filter((h) => h.ingredientId === need.ingredientId).reduce((n, h) => n + h.quantity, 0) : 0;
    expect([need.item, ordered + held]).toEqual([need.item, need.quantity]);
  }
  return q;
}

describe("review 2026-12-04 r3", () => {
  const replyValues = { unitPrice: 17.3, arrivesOn: "2026-12-01", validUntil: "2026-12-05", deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null };

  it("I1: the demo store opens with today's sales in: the evening story shows without importing", async () => {
    const fresh = await openDemoStore({ retail: true });
    try {
      const q = await fresh.owner().purchasing.compare();
      expect([q.total, q.savedByCombining]).toEqual([568.6, 7.2]);
      // Importing the sample export again changes nothing.
      await fresh.owner().importSamplePos();
      expect((await fresh.owner().purchasing.compare()).total).toBe(568.6);
    } finally {
      await fresh.close();
    }
  });

  it("I2: an item over its limit is never dropped: not ordered and shown, after Next too, and back when the limit goes up", async () => {
    const owner = store.owner();
    const p = owner.purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    await p.setItemLimit(c.ingredientId, 17);
    let q = await everyNeedAccounted(owner);
    expect(q.held.map((h) => [h.item, h.quantity])).toEqual([[choc, 8]]);
    await p.useComparison();
    q = await everyNeedAccounted(owner);
    expect(q.held.map((h) => h.item)).toEqual([choc]);
    expect((await p.summary())!.notOrdered).toEqual([expect.objectContaining({ item: choc, quantity: 8 })]);
    await p.setItemLimit(c.ingredientId, 18);
    q = await everyNeedAccounted(owner);
    expect(q.held).toEqual([]);
    expect((await owner.whatToBuy()).orders.flatMap((o) => o.lines).find((l) => l.ingredient === choc)!.quantity).toBe(8);
  });

  it("I3: a quote dearer than the usual Supplier's price on record does not replace it; a wild price needs the Owner's OK", async () => {
    const p = store.owner().purchasing;
    const u = (await p.compare()).unquoted.find((x) => x.item === cream)!;
    const penang = u.askSuppliers.find((s) => s.name === "Penang Baking Supply")!.supplierId;
    const values = { unitPrice: 18, arrivesOn: "2026-12-01", validUntil: "2026-12-05", deliveryFee: 0, freeDeliveryFrom: null, minimumQuantity: null };
    let q = await p.addQuote(u.ingredientId, penang, { source: "price_list", text: null, values });
    expect(q.orders.find((o) => o.supplier === "Penang Baking Supply")!.items.map((i) => i.item)).not.toContain(cream);
    expect(q.unquoted.find((x) => x.item === cream)).toMatchObject({ supplier: "Dairy Segar", unitPrice: 17.5, total: 105 });
    expect(q.total).toBe(568.6);
    await expect(p.addQuote(u.ingredientId, penang, { source: "price_list", text: null, values: { ...values, unitPrice: 1234.5 } })).rejects.toThrow(/Check the price: RM 1234.50 is 71× the price on record .*confirm/);
    q = await p.addQuote(u.ingredientId, penang, { source: "price_list", text: null, values: { ...values, unitPrice: 1234.5 }, confirmed: true });
    expect(q.unquoted.find((x) => x.item === cream)!.supplier).toBe("Dairy Segar");
  });

  it("I5 + I7: chocolate agreed, then a whole-order deal of RM 300: exactly RM 300.00, a discount line, savings keep one meaning", async () => {
    const owner = store.owner();
    const p = owner.purchasing;
    const before = await p.compare();
    const baseline = before.total! + before.savedByCombining;
    const c = before.items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    await p.markCounterSent(id);
    await p.saveReply(id, { text: RETAIL_REPLY, values: replyValues });
    await p.accept(id);
    const penang = (await p.compare()).orders.find((o) => o.supplier === "Penang Baking Supply")!;
    await p.draftOrderAsk(penang.supplierId);
    await p.markOrderAskSent(penang.supplierId);
    const q = await p.answerOrderAsk(penang.supplierId, { text: "OK boss RM300 for all.", deliveryFee: null, total: 300 });
    expect(q.savedByCombining).toBe(7.2);
    expect(q.orders.find((o) => o.supplier === "Penang Baking Supply")).toMatchObject({ total: 300, discount: 12.4 });
    await p.useComparison();
    const { buy, s } = await amountsAgree(owner);
    const order = buy.orders.find((o) => o.supplier === "Penang Baking Supply")!;
    expect(order).toMatchObject({ total: 300, discount: 12.4 });
    // Every line at the Supplier's own (or agreed) price.
    expect(order.lines.map((l) => [l.ingredient, l.unitPrice])).toEqual([[choc, 17.3], [butter, 9.9], [sugar, 4.6]]);
    expect(s).toMatchObject({ savedByCombining: 7.2, counterSaved: 2.4, orderDeals: [{ supplier: "Penang Baking Supply", saved: 12.4 }] });
    // Saved today = the baseline (each item at its cheapest quote, before any negotiation) − tonight's orders.
    const saved = s.savedByCombining + s.counterSaved + s.orderDeals.reduce((n, d) => n + d.saved, 0);
    expect(Math.round((baseline - s.total!) * 100) / 100).toBe(Math.round(saved * 100) / 100);
  });

  it("I6: no old-style price requests in a shop that uses the Quotes step", async () => {
    const owner = store.owner();
    expect((await owner.messages()).messages.some((m) => m.kind === "price")).toBe(false);
    await owner.purchasing.useComparison();
    expect((await owner.messages()).messages.some((m) => m.kind === "price")).toBe(false);
  });

  it("I8: Messages before Next says the quotes are not applied yet", async () => {
    const owner = store.owner();
    expect((await owner.messages()).quotesNotApplied).toBe(true);
    await owner.purchasing.useComparison();
    expect((await owner.messages()).quotesNotApplied).toBe(false);
  });
});

describe("review 2026-12-04 r4", () => {
  const values = (unitPrice: number, arrivesOn = "2026-12-01") => ({ unitPrice, arrivesOn, validUntil: "2026-12-05", deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null });
  async function replied(p: ReturnType<DemoStore["owner"]>["purchasing"], text: string, v: ReturnType<typeof values>) {
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    await p.markCounterSent(id);
    await p.saveReply(id, { text, values: v });
    return id;
  }

  it("B2: after Decide myself on a cheaper reply, agreeing comes first; on a dearer one, the price list does", async () => {
    const p = store.owner().purchasing;
    const id = await replied(p, RETAIL_REPLY, values(17.3));
    await p.decideMyself(id);
    expect((await p.negotiation(id)).choice).toEqual({ primary: "agree", difference: -2.4, late: null });
    expect((await p.needsYou())[0]!.choice).toEqual({ primary: "agree", difference: -2.4, late: null });
    await p.close(id);
  });

  it("B2: a reply dearer than the price list puts ordering at the price list first", async () => {
    const p = store.owner().purchasing;
    const id = await replied(p, "RM17.90 boss. Can send Tuesday.", values(17.9));
    expect((await p.negotiation(id)).choice).toEqual({ primary: "fallback", difference: 2.4, late: null });
  });

  async function heldDeal(p: ReturnType<DemoStore["owner"]>["purchasing"]) {
    const penang = (await p.compare()).orders.find((o) => o.supplier === "Penang Baking Supply")!;
    await p.draftOrderAsk(penang.supplierId);
    await p.markOrderAskSent(penang.supplierId);
    await p.answerOrderAsk(penang.supplierId, { text: "OK boss RM30 for all.", deliveryFee: null, total: 30 });
    return penang.supplierId;
  }

  it("B3: a combined-order answer handed to the Owner is on Needs you, and a misread total can be entered again", async () => {
    const p = store.owner().purchasing;
    const supplierId = await heldDeal(p);
    expect(await p.heldOrderAsks()).toEqual([expect.objectContaining({ supplierId, supplier: "Penang Baking Supply", offeredTotal: 30, askedTotal: 314.8, canAccept: true })]);
    let q = await p.reenterOrderAsk(supplierId);
    expect(q.orders.find((o) => o.supplier === "Penang Baking Supply")!.ask).toMatchObject({ state: "sent" });
    q = await p.answerOrderAsk(supplierId, { text: "OK boss RM300 for all.", deliveryFee: null, total: 300 });
    expect(q.orders.find((o) => o.supplier === "Penang Baking Supply")).toMatchObject({ total: 300, ask: { state: "agreed" } });
    expect(await p.heldOrderAsks()).toEqual([]);
  });

  it("B3: the Owner may accept the held total as their own decision, or say no discount", async () => {
    const owner = store.owner();
    const p = owner.purchasing;
    const supplierId = await heldDeal(p);
    // RM 30 is far below the 15% floor (review r5, R5-3): one tap is not enough.
    await expect(p.acceptOrderAskAsOwner(supplierId)).rejects.toThrow(/^Check the total: RM 30.00 is 90% less than the order/);
    expect((await p.heldOrderAsks())[0]).toMatchObject({ belowFloor: true });
    let q = await p.acceptOrderAskAsOwner(supplierId, { confirmed: true });
    expect(q.orders.find((o) => o.supplier === "Penang Baking Supply")).toMatchObject({ total: 30, ask: { state: "agreed", byOwner: true } });
    await p.useComparison();
    await amountsAgree(owner);
    // A fresh store for "no discount".
    const fresh = await openDemoStore({ retail: true });
    try {
      const fp = fresh.owner().purchasing;
      const sid = await heldDeal(fp);
      q = await fp.declineOrderAsk(sid);
      expect(q.orders.find((o) => o.supplier === "Penang Baking Supply")).toMatchObject({ total: 314.8, ask: { state: "closed" } });
      expect(await fp.heldOrderAsks()).toEqual([]);
    } finally {
      await fresh.close();
    }
  });

  it("R5-3: a held total within the 15% floor (over the order limit, limit raised) is accepted in one tap", async () => {
    const p = store.owner().purchasing;
    const penang = (await p.compare()).orders.find((o) => o.supplier === "Penang Baking Supply")!;
    await p.draftOrderAsk(penang.supplierId);
    await p.markOrderAskSent(penang.supplierId);
    await p.setOrderLimit(300);
    await p.answerOrderAsk(penang.supplierId, { text: "Boss RM305 for all.", deliveryFee: null, total: 305 });
    await p.setOrderLimit(600);
    // The reason is as of now, not from when it was handed over (review r5 nit).
    expect((await p.heldOrderAsks())[0]).toMatchObject({ canAccept: true, belowFloor: false, reason: "Now within your limit of RM 600.00 for one order" });
    const q = await p.acceptOrderAskAsOwner(penang.supplierId);
    expect(q.orders.find((o) => o.supplier === "Penang Baking Supply")).toMatchObject({ total: 305, ask: { state: "agreed", byOwner: true } });
  });

  it("B3: accepting as the Owner still keeps within the order limit", async () => {
    const p = store.owner().purchasing;
    const penang = (await p.compare()).orders.find((o) => o.supplier === "Penang Baking Supply")!;
    await p.draftOrderAsk(penang.supplierId);
    await p.markOrderAskSent(penang.supplierId);
    // RM 305 is over a RM 300 order limit: handed to the Owner, who may not agree it either.
    await p.setOrderLimit(300);
    await p.answerOrderAsk(penang.supplierId, { text: "Boss RM305 for all.", deliveryFee: null, total: 305 });
    expect((await p.heldOrderAsks())[0]).toMatchObject({ canAccept: false });
    await expect(p.acceptOrderAskAsOwner(penang.supplierId)).rejects.toThrow(/limit/);
  });

  it("nit: order messages from the comparison show each line's price and an exact total, no 'about'", async () => {
    const owner = store.owner();
    const p = owner.purchasing;
    const id = await replied(p, RETAIL_REPLY, values(17.3));
    await p.accept(id);
    await p.useComparison();
    const messages = (await owner.messages()).messages;
    expect(messages[0]!.supplier).toBe("Penang Baking Supply");
    const penang = messages[0]!.text;
    expect(penang).toContain(`- ${choc}: 8 pcs × RM 17.30`);
    expect(penang).toContain("Total RM 312.40.");
    for (const m of messages) expect(m.text).not.toMatch(/about/);
  });

  it("nit: the hand-over kind comes from the backend's enum, never from the reason's English words", () => {
    const src = readFileSync(join(__dirname, "..", "lib", "purchasing-checks.ts"), "utf8");
    const at = src.indexOf("function caseOf(");
    expect(at).toBeGreaterThan(0);
    const caseOf = src.slice(at).split(/\r?\n\}\r?\n/)[0]!;
    expect(caseOf).toContain("ownerCase");
    expect(caseOf).not.toMatch(/\.test\(|reason/);
  });

  it("nit: a reply the Owner typed or changed is kept as entered by them, not as read by the reader", async () => {
    const p = store.owner().purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    await p.markCounterSent(id);
    const n = await p.saveReply(id, { text: RETAIL_REPLY, values: values(17.2), entered: true });
    expect(n.messages.at(-1)).toMatchObject({ direction: "in", entered: true });
  });

  it("B4: the sample reader knows the Examples' replies: each leads to its hand-over", async () => {
    const p = store.owner().purchasing;
    const cases: [string, string][] = [
      ["RM17.90 boss. Can send Tuesday.", "over_first_offer"],
      ["Sorry boss, call me tomorrow.", "no_price"],
      ["RM17.30 ok, can send Thursday.", "too_late"],
    ];
    for (const [text, expected] of cases) {
      // One negotiation per item and delivery a night: each case in its own shop.
      const shop = await openDemoStore({ retail: true });
      try {
        const sp = shop.owner().purchasing;
        const c = (await sp.compare()).items.find((i) => i.item === choc)!;
        const { id } = await sp.draftCounterOffer(c.ingredientId, c.room!.supplierId);
        await sp.markCounterSent(id);
        expect((await sp.negotiation(id)).sampleReplies).toContain(text);
        const read = await sp.readReply(id, { text });
        if (!read.ok) throw new Error(read.reason);
        const { quantity: _, ...v } = read.reading;
        expect([text, (await sp.saveReply(id, { text, values: v })).case]).toEqual([text, expected]);
      } finally {
        await shop.close();
      }
    }
    void p;
  });
});

/**
 * Review r5, R5-2: once tonight's orders were sent, nothing is ever ordered twice. For every item the
 * comparison needed when the orders went out: needed = sent + still-to-send drafts + shown as not
 * ordered, whatever the Owner changes afterwards.
 */
async function neverOrderedTwice(owner: ReturnType<DemoStore["owner"]>, needed: Map<string, number>) {
  const q = await owner.purchasing.compare();
  const buy = await owner.whatToBuy();
  expect(q.sent).not.toBeNull();
  for (const [item, need] of needed) {
    const sent = q.sent!.orders.flatMap((o) => o.lines).filter((l) => l.item === item).reduce((n, l) => n + l.quantity, 0);
    const drafts = buy.orders.flatMap((o) => o.lines).filter((l) => l.ingredient === item).reduce((n, l) => n + l.quantity, 0);
    const held = q.held.filter((h) => h.item === item).reduce((n, h) => n + h.quantity, 0);
    expect([item, sent + drafts + held]).toEqual([item, need]);
  }
  return { q, buy };
}

describe("review 2026-12-04 r5", () => {
  const replyValues = (unitPrice: number, arrivesOn = "2026-12-01") => ({ unitPrice, arrivesOn, validUntil: "2026-12-05", deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null });

  async function sendAll(owner: ReturnType<DemoStore["owner"]>) {
    for (const m of (await owner.messages()).messages.filter((m) => m.on && !m.skipped)) await owner.markSent(m.id);
  }

  /** The evening up to sending: a counter-offer out (no reply yet), Next, every message sent. */
  async function sentEvening(owner: ReturnType<DemoStore["owner"]>) {
    const p = owner.purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    await p.markCounterSent(id);
    await p.useComparison();
    const before = await p.compare();
    const needed = new Map(before.needs.map((n) => [n.item, n.quantity]));
    await sendAll(owner);
    const after = await p.compare();
    expect(after.sent).toMatchObject({ at: "2026-11-30T21:00:00+08:00" });
    expect((await owner.whatToBuy()).orders).toEqual([]);
    return { id, needed };
  }

  const changes: [string, (owner: ReturnType<DemoStore["owner"]>, id: number) => Promise<unknown>][] = [
    ["the Supplier replies next morning and the Owner accepts", async (owner, id) => {
      await owner.purchasing.saveReply(id, { text: RETAIL_REPLY, values: replyValues(17.3) });
      await owner.purchasing.accept(id);
    }],
    ["the Owner agrees a dearer reply", async (owner, id) => {
      await owner.purchasing.saveReply(id, { text: "RM17.90 boss. Can send Tuesday.", values: replyValues(17.9) });
      await owner.purchasing.agreeAsOwner(id);
    }],
    ["the Owner chooses another Supplier", async (owner) => {
      const q = await owner.purchasing.compare();
      const ids = new Map((await owner.purchasing.limits()).items.map((i) => [i.item, i.ingredientId]));
      const supplier = (await owner.purchasing.negotiationSuppliers()).find((s) => s.name === "Dairy Segar")!;
      void q;
      await expect(owner.purchasing.chooseSupplier(ids.get(butter)!, supplier.id)).rejects.toThrow(/already ordered from Penang Baking Supply tonight: a change here would order it twice/);
    }],
    ["the Owner adds a quote for the cream", async (owner) => {
      const ids = new Map((await owner.purchasing.limits()).items.map((i) => [i.item, i.ingredientId]));
      const penang = (await owner.purchasing.negotiationSuppliers()).find((s) => s.name === "Penang Baking Supply")!;
      await expect(owner.purchasing.addQuote(ids.get(cream)!, penang.id, { source: "price_list", text: null, values: { unitPrice: 15.9, arrivesOn: "2026-12-01", validUntil: "2026-12-05", deliveryFee: 15, freeDeliveryFrom: 150, minimumQuantity: null } }))
        .rejects.toThrow(/already ordered from Dairy Segar tonight/);
    }],
    ["the Owner changes a limit", async (owner) => {
      const ids = new Map((await owner.purchasing.limits()).items.map((i) => [i.item, i.ingredientId]));
      await owner.purchasing.setItemLimit(ids.get(choc)!, 17);
      await owner.purchasing.setItemLimit(ids.get(choc)!, 18);
    }],
  ];

  for (const [what, change] of changes) {
    it(`R5-2: after the orders were sent, ${what}: nothing is ordered twice`, async () => {
      const owner = store.owner();
      const { id, needed } = await sentEvening(owner);
      await change(owner, id);
      const { buy } = await neverOrderedTwice(owner, needed);
      // Nothing new is needed: no second set of drafts, no message to send again.
      expect(buy.orders).toEqual([]);
      expect((await owner.messages()).messages.filter((m) => m.kind === "order" && !m.skipped)).toEqual([]);
    });
  }

  /** A counter-offer on the chocolate answered "RM17.30 ok, can send Thursday." (needed Tuesday). */
  async function lateReply(owner: ReturnType<DemoStore["owner"]>) {
    const p = owner.purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    await p.markCounterSent(id);
    const n = await p.saveReply(id, { text: "RM17.30 ok, can send Thursday.", values: replyValues(17.3, "2026-12-03") });
    expect(n).toMatchObject({ status: "owner", case: "too_late" });
    return { id, ingredientId: c.ingredientId };
  }

  /** Review r5: a saving counts only for a line that is ordered at that price. */
  async function savingsOnlyOrderedLines(owner: ReturnType<DemoStore["owner"]>) {
    const buy = await owner.whatToBuy();
    const s = (await owner.purchasing.summary())!;
    const lines = buy.orders.flatMap((o) => o.lines.map((l) => ({ ...l, supplier: o.supplier })));
    for (const c of s.counters) {
      const line = lines.find((l) => l.ingredient === c.item);
      expect([c.item, line?.quantity]).toEqual([c.item, c.quantity]);
    }
    const q = await owner.purchasing.compare();
    // A price agreed for a later delivery is not a saving (review r6, F2): its order pays a fee of its own.
    const counted = q.items.filter((i) => i.thread?.status === "accepted" && !q.later.some((x) => x.item === i.item)
      && lines.some((l) => l.ingredient === i.item && l.supplier === i.thread!.supplier && l.unitPrice === i.thread!.agreedPrice));
    expect(s.counters.map((c) => c.item).sort()).toEqual(counted.map((i) => i.item).sort());
  }

  it("R5-1: a late reply puts ordering at their price list (arrives on time) first; agreeing says how late", async () => {
    const owner = store.owner();
    const { id } = await lateReply(owner);
    const n = await owner.purchasing.negotiation(id);
    expect(n.fallback).toMatchObject({ supplier: "Penang Baking Supply", unitPrice: 17.6, source: "price_list", arrivesOn: "2026-12-01" });
    // Its price is RM 2.40 less, but a separate Thursday order pays RM 15.00 delivery (review r6, F2).
    expect(n.choice).toEqual({ primary: "fallback", difference: 12.6, late: { arrivesOn: "2026-12-03", days: 2, fee: 15 } });
    expect((await owner.purchasing.needsYou())[0]!.choice).toMatchObject({ primary: "fallback", late: { days: 2 } });
  });

  it("R5-1: agreeing a late price orders it from that Supplier for the agreed later day, said so; Penang's price list stays", async () => {
    const owner = store.owner();
    const p = owner.purchasing;
    const { id } = await lateReply(owner);
    await p.agreeAsOwner(id);
    await p.useComparison();
    const q = await p.compare();
    // Not held, not dropped: a later delivery.
    expect(q.held).toEqual([]);
    expect(q.later).toEqual([expect.objectContaining({ item: choc, supplier: "Penang Baking Supply", quantity: 8, unitPrice: 17.3, arrivesOn: "2026-12-03", daysLate: 2 })]);
    // The still-valid price list (arrives Tuesday) is still there to choose.
    expect(q.items.find((i) => i.item === choc)!.options).toEqual(expect.arrayContaining([expect.objectContaining({ supplier: "Penang Baking Supply", unitPrice: 17.6, source: "price_list", arrivesOn: "2026-12-01" })]));
    const buy = await owner.whatToBuy();
    expect(buy.orders.filter((o) => o.supplier === "Penang Baking Supply").map((o) => [o.deliverOn, o.lines.map((l) => l.ingredient)])).toEqual([
      ["2026-12-01", [butter, sugar]],
      ["2026-12-03", [choc]],
    ]);
    const later = (await owner.messages()).messages.find((m) => m.supplier === "Penang Baking Supply" && m.text.includes(choc))!;
    expect(later.text).toContain("for delivery on 3 Dec 2026");
    expect(later.text).toContain(`As agreed today: ${choc} at RM 17.30 each, delivery on 3 Dec 2026.`);
    // Its own delivery: the fee is a line of the message, and the total includes it (review r5 nit).
    expect(later.text).toContain("Delivery RM 15.00.");
    expect(later.text).toContain("Total RM 153.40.");
    await amountsAgree(owner);
    await savingsOnlyOrderedLines(owner);
    expect((await p.summary())!.counterSaved).toBe(0);
    // Its own delivery costs a fee: shown as a cost against what was saved.
    expect((await p.summary())!.laterFees).toBe(15);
    // What combining saved is net of that fee: the same RM 7.20 as when the chocolate rode on Tuesday's order.
    expect([(await p.compare()).savedByCombining, (await p.summary())!.savedByCombining]).toEqual([7.2, 7.2]);
  });

  it("R5-1: choosing their on-time price list after agreeing late orders it Tuesday at RM 17.60, and the counter-offer saves nothing", async () => {
    const owner = store.owner();
    const p = owner.purchasing;
    const { id, ingredientId } = await lateReply(owner);
    await p.agreeAsOwner(id);
    await p.useComparison();
    const penang = (await p.negotiationSuppliers()).find((s) => s.name === "Penang Baking Supply")!;
    const q = await p.chooseSupplier(ingredientId, penang.id);
    expect(q.later).toEqual([]);
    const buy = await owner.whatToBuy();
    expect(buy.orders.find((o) => o.supplier === "Penang Baking Supply")!.lines.find((l) => l.ingredient === choc)).toMatchObject({ unitPrice: 17.6 });
    await amountsAgree(owner);
    await savingsOnlyOrderedLines(owner);
    expect((await p.summary())!.counterSaved).toBe(0);
  });

  it("R5-1: a held item says why from the backend's kind, not 'over your limit' for everything", async () => {
    const owner = store.owner();
    const p = owner.purchasing;
    const ids = new Map((await p.limits()).items.map((i) => [i.item, i.ingredientId]));
    await p.setItemLimit(ids.get(choc)!, 17);
    expect((await p.compare()).held).toEqual([expect.objectContaining({ item: choc, kind: "over_limit" })]);
  });

  it("R5-2: an item that becomes orderable after sending goes out as a labelled add-on, only that item", async () => {
    const owner = store.owner();
    const p = owner.purchasing;
    const ids = new Map((await p.limits()).items.map((i) => [i.item, i.ingredientId]));
    // Chocolate over its limit: not ordered tonight.
    await p.setItemLimit(ids.get(choc)!, 17);
    await p.useComparison();
    const needed = new Map((await p.compare()).needs.map((n) => [n.item, n.quantity]));
    expect((await p.compare()).held.map((h) => h.item)).toEqual([choc]);
    await sendAll(owner);
    await p.setItemLimit(ids.get(choc)!, 18);
    const { buy } = await neverOrderedTwice(owner, needed);
    expect(buy.orders.flatMap((o) => o.lines.map((l) => [o.supplier, l.ingredient, l.quantity]))).toEqual([["Penang Baking Supply", choc, 8]]);
    const [m] = (await owner.messages()).messages.filter((m) => m.kind === "order");
    expect(m!.text).toContain("In addition to the order we sent earlier today");
    expect(m!.note).toMatch(/^Add-on/);
  });
});

/**
 * Review r6, F1: what a page says agreeing does is true. An agreed price is confirmed in a message the
 * Owner can send: in its order's "As agreed today" sentence, or, when the order already went out, in a
 * price confirmation of its own; a late price agreed after the on-time order went out orders nothing.
 */
async function agreedClaimsTrue(owner: ReturnType<DemoStore["owner"]>, ids: number[]) {
  const messages = (await owner.messages()).messages;
  for (const id of ids) {
    const n = await owner.purchasing.negotiation(id);
    if (n.status !== "accepted") continue;
    const price = `RM ${n.agreedPrice!.toFixed(2)}`;
    const late = n.reply !== null && n.reply.arrivesOn > n.deliverOn;
    if (!n.placed) {
      expect(messages.some((m) => m.kind === "order" && m.text.includes(`As agreed today: ${n.item} at ${price} each`))).toBe(true);
    } else if (!late && n.placed.supplier === n.supplier && n.placed.unitPrice !== n.agreedPrice) {
      const m = messages.find((x) => x.id === `confirm:${id}`);
      expect(m?.text).toContain(`please invoice ${n.item} at ${price} each, as agreed today`);
      expect(m?.text).toContain(n.placed.order);
    } else {
      // Nothing more is ordered, and no message claims the price.
      expect(messages.filter((m) => m.text.includes(n.item))).toEqual([]);
    }
  }
}

describe("review 2026-12-04 r6", () => {
  const replyValues = (unitPrice: number, arrivesOn = "2026-12-01") => ({ unitPrice, arrivesOn, validUntil: "2026-12-05", deliveryFee: null, freeDeliveryFrom: null, minimumQuantity: null });

  async function counterThenSend(owner: ReturnType<DemoStore["owner"]>) {
    const p = owner.purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    await p.markCounterSent(id);
    await p.useComparison();
    for (const m of (await owner.messages()).messages.filter((m) => m.on && !m.skipped)) await owner.markSent(m.id);
    return id;
  }

  it("F1: a price agreed after the order went out is confirmed in a price message of its own", async () => {
    const owner = store.owner();
    const p = owner.purchasing;
    const id = await counterThenSend(owner);
    await p.saveReply(id, { text: RETAIL_REPLY, values: replyValues(17.3) });
    const ready = await p.negotiation(id);
    expect(ready.placed).toMatchObject({ supplier: "Penang Baking Supply", unitPrice: 17.6, order: expect.stringMatching(/^PO-\d{4}$/) });
    await p.accept(id);
    const m = (await owner.messages()).messages.find((x) => x.id === `confirm:${id}`)!;
    expect(m).toMatchObject({ kind: "price", supplier: "Penang Baking Supply", on: true });
    expect(m.text).toContain(`About our order ${ready.placed!.order}, sent earlier today: please invoice ${choc} at RM 17.30 each, as agreed today.`);
    await agreedClaimsTrue(owner, [id]);
    // Sent: it leaves Messages.
    await owner.markSent(m.id);
    expect((await owner.messages()).messages.find((x) => x.id === m.id)).toBeUndefined();
  });

  it("F1: a late price agreed after the on-time order went out orders nothing and claims nothing", async () => {
    const owner = store.owner();
    const p = owner.purchasing;
    const id = await counterThenSend(owner);
    await p.saveReply(id, { text: "RM17.30 ok, can send Thursday.", values: replyValues(17.3, "2026-12-03") });
    const n = await p.negotiation(id);
    expect(n.placed).toMatchObject({ supplier: "Penang Baking Supply", unitPrice: 17.6 });
    // No separate order will be placed: no extra delivery fee in the choice either.
    expect(n.choice).toMatchObject({ late: { days: 2, fee: 0 } });
    await p.agreeAsOwner(id);
    expect((await owner.whatToBuy()).orders).toEqual([]);
    await agreedClaimsTrue(owner, [id]);
  });

  it("F2: agreeing a late reply counts the separate order's delivery fee: it costs RM 12.60 more", async () => {
    const owner = store.owner();
    const p = owner.purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    await p.markCounterSent(id);
    await p.saveReply(id, { text: "RM17.30 ok, can send Thursday.", values: replyValues(17.3, "2026-12-03") });
    expect((await p.negotiation(id)).choice).toEqual({ primary: "fallback", difference: 12.6, late: { arrivesOn: "2026-12-03", days: 2, fee: 15 } });
    const before = (await p.compare()).total!;
    await p.agreeAsOwner(id);
    await p.useComparison();
    const after = (await p.compare()).total!;
    expect(Math.round((after - before) * 100) / 100).toBe(12.6);
    const s = (await p.summary())!;
    // Not a saving: the later delivery costs more than the counter-offer saved.
    expect([s.savedByCombining, s.counterSaved, s.laterCost]).toEqual([7.2, 0, 12.6]);
    expect(s.priceChanges.find((x) => x.item === choc)).toMatchObject({ change: 6.4 });
    await agreedClaimsTrue(owner, [id]);
  });

  it("F3: free delivery is decided per order: the later order pays its fee, and its card says so", async () => {
    const owner = store.owner();
    const p = owner.purchasing;
    const c = (await p.compare()).items.find((i) => i.item === choc)!;
    const { id } = await p.draftCounterOffer(c.ingredientId, c.room!.supplierId);
    await p.markCounterSent(id);
    await p.saveReply(id, { text: "RM17.30 ok, can send Thursday.", values: replyValues(17.3, "2026-12-03") });
    await p.agreeAsOwner(id);
    await p.useComparison();
    const later = (await owner.messages()).messages.find((m) => m.order?.deliverOn === "2026-12-03")!;
    expect(later.order).toMatchObject({ freeDeliveryFrom: null, total: 153.4 });
    expect(later.text).toContain("Delivery RM 15.00.");
    const tuesday = (await owner.messages()).messages.find((m) => m.supplier === "Penang Baking Supply" && m.order?.deliverOn === "2026-12-01")!;
    expect(tuesday.order).toMatchObject({ freeDeliveryFrom: 150 });
  });
});

describe("Staff never reach purchasing (S3)", () => {
  it("Staff screens have no purchasing, quotes or negotiations", async () => {
    const staff = store.staff("Aina") as unknown as Record<string, unknown>;
    expect(staff.purchasing).toBeUndefined();
    expect(Object.keys(staff).filter((k) => /quote|negotiat|purchas/i.test(k))).toEqual([]);
  });
});
