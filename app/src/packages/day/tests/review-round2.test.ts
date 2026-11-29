// Findings of the scoring review of 2026-11-29, round 2 (result/reviews/2026-11-29-backend-r2.md).
import { describe, expect, test } from "vitest";
import { OWNER, STAFF } from "../../db/index.js";
import { smallBakery } from "./helpers.js";

const AT = "2026-12-02T08:10:00+08:00";

async function start(photos: Record<string, unknown>) {
  const b = await smallBakery(photos);
  const r = b.bakery.receiving(STAFF);
  const deliveryId = await r.start({ supplierId: b.supplierId, receivedAt: AT });
  return { ...b, r, deliveryId };
}

const invoice = (...lines: { item: string; quantity: number | null; unit: string | null; unit_price: number | null }[]) => ({
  supplier: "Ladang Telur",
  lines: lines.map((l) => ({ ...l, line_total: null })),
  total: null,
});

describe("invoice prices in a unit the shop does not count in (R1)", () => {
  test("RM 13.50 per tray is not recorded as RM 13.50 per egg", async () => {
    const { db, bakery, r, deliveryId } = await start({ "invoice.jpg": invoice({ item: "Eggs", quantity: 10, unit: "tray", unit_price: 13.5 }) });
    const outcome = await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    expect(outcome.checkQuantity).toEqual([
      { item: "Eggs", invoiceQuantity: 10, invoiceUnit: "tray", ingredientUnit: "pcs", invoiceUnitPrice: 13.5 },
    ]);
    const [line] = (await bakery.receiving(OWNER).get(deliveryId)).lines;
    expect(line!.unitPrice).toBeNull();

    await r.confirmLine(line!.id, { rejectedQuantity: 0, deliveredQuantity: 300 });
    await r.close(deliveryId);
    expect(await db.as(OWNER).query(`select unit_price from supplier_prices`)).toEqual([]);
  });
});

describe("invoice items that only contain an ingredient's name (R5)", () => {
  test("Cream cheese is not Cream: it is left for Staff, not booked as Cream", async () => {
    const { r, deliveryId } = await start({
      "invoice.jpg": invoice(
        { item: "Cream cheese 1kg", quantity: 2, unit: "kg", unit_price: 9.9 },
        { item: "Fresh cream 1L", quantity: 4, unit: "l", unit_price: 12.5 },
        { item: "Eggs Gred A (10 trays)", quantity: 300, unit: "pcs", unit_price: 0.45 },
      ),
    });
    const outcome = await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    expect(outcome.unmatched).toEqual(["Cream cheese 1kg"]);
    expect((await r.get(deliveryId)).lines.map((l) => [l.ingredient, l.deliveredQuantity])).toEqual([
      ["Cream", 4],
      ["Eggs", 300],
    ]);
  });

  test("a descriptive name the Owner saved as an alias still matches", async () => {
    const { db, r, deliveryId, ingredientId } = await start({
      "invoice.jpg": invoice({ item: "Whipping cream 1L", quantity: 6, unit: "l", unit_price: 12.5 }),
    });
    expect((await r.readInvoice(deliveryId, { ref: "invoice.jpg" })).unmatched).toEqual(["Whipping cream 1L"]);
    await db.as(OWNER).query(`update ingredients set aliases = '{Whipping cream}' where id = $1`, [ingredientId.Cream]);
    expect((await r.readInvoice(deliveryId, { ref: "invoice.jpg" })).unmatched).toEqual([]);
    expect((await r.get(deliveryId)).lines.map((l) => [l.ingredient, l.deliveredQuantity])).toEqual([["Cream", 6]]);
  });
});

describe("the model names an ingredient its own way (R2)", () => {
  const INVOICE = invoice({ item: "Eggs", quantity: 120, unit: "pcs", unit_price: 0.45 }, { item: "Strawberries", quantity: 3, unit: "kg", unit_price: 15 });
  const PHOTO = {
    overall: "spoiled",
    hidden_or_unclear: "",
    confidence: 0.9,
    items: [
      { name: "egg tray", status: "spoiled", defects: ["cracked shells"], evidence: "4 cracked, bottom-left" },
      { name: "strawberry", status: "fresh", defects: [], evidence: "bright red" },
    ],
  };

  test("'egg tray' and 'strawberry' land on Eggs and Strawberries, and the Return keeps the photo and defects", async () => {
    const { bakery, r, deliveryId } = await start({ "invoice.jpg": INVOICE, "goods.jpg": PHOTO });
    await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    expect(await r.inspectGoods(deliveryId, { ref: "goods.jpg" })).toEqual({ unmatchedItems: [] });
    const [eggs, berries] = (await r.get(deliveryId)).lines;
    expect([eggs!.status, eggs!.aiStatus, eggs!.aiDefects]).toEqual(["reject_suggested", "spoiled", "cracked shells: 4 cracked, bottom-left"]);
    expect([berries!.status, berries!.aiStatus]).toEqual(["accept_suggested", "fresh"]);

    await r.confirmLine(eggs!.id, { rejectedQuantity: 4 });
    await r.confirmLine(berries!.id, { rejectedQuantity: 0 });
    await r.close(deliveryId);
    const [draft] = await bakery.returns(OWNER).list();
    expect([draft!.reason, draft!.photoRef]).toEqual(["cracked shells: 4 cracked, bottom-left", "goods.jpg"]);
  });

  test("the Malay name the Owner saved (Telur) works for photos too", async () => {
    const telur = { ...PHOTO, items: [{ name: "Telur", status: "spoiled", defects: ["cracked"], evidence: "2 cracked" }] };
    const { db, r, deliveryId, ingredientId } = await start({ "invoice.jpg": INVOICE, "goods.jpg": telur });
    await db.as(OWNER).query(`update ingredients set aliases = '{Telur}' where id = $1`, [ingredientId.Eggs]);
    await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    await r.inspectGoods(deliveryId, { ref: "goods.jpg" });
    expect((await r.get(deliveryId)).lines[0]!.aiStatus).toBe("spoiled");
  });

  test("an item the photo shows but no line matches is reported, and the photo is kept as evidence", async () => {
    const mango = { ...PHOTO, items: [{ name: "mango", status: "spoiled", defects: ["bruised"], evidence: "soft" }] };
    const { bakery, r, deliveryId } = await start({ "invoice.jpg": INVOICE, "goods.jpg": mango });
    await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    expect(await r.inspectGoods(deliveryId, { ref: "goods.jpg" })).toEqual({ unmatchedItems: ["mango"] });
    const lines = (await r.get(deliveryId)).lines;
    expect(lines.map((l) => l.status)).toEqual(["needs_inspection", "needs_inspection"]);

    await r.confirmLine(lines[0]!.id, { rejectedQuantity: 3 });
    await r.confirmLine(lines[1]!.id, { rejectedQuantity: 0 });
    await r.close(deliveryId);
    expect((await bakery.returns(OWNER).list())[0]!.photoRef).toBe("goods.jpg");
  });
});

describe("goods that arrive already expired (R6)", () => {
  const CREAM = invoice({ item: "Cream", quantity: 4, unit: "l", unit_price: 12.5 });

  test("a label dated before the Delivery suggests rejecting the line, and the Return says why", async () => {
    const label = { product: "Cream", expiry_date: "2026-11-20", date_text_seen: "EXP 20/11/2026", legible: true };
    const { bakery, r, deliveryId } = await start({ "invoice.jpg": CREAM, "label.jpg": label });
    await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    const [line] = (await r.get(deliveryId)).lines;
    await r.confirmLine(line!.id, { rejectedQuantity: 0 });

    // destructured, the way a UI hook calls it (N5)
    const { readExpiry } = r;
    expect(await readExpiry(line!.id, { ref: "label.jpg" })).toEqual({ legible: true, expiryDate: "2026-11-20", expiredOnArrival: true });
    // the earlier "accept all" no longer stands: a person must decide again
    expect((await r.get(deliveryId)).lines[0]!.status).toBe("reject_suggested");
    await expect(r.close(deliveryId)).rejects.toThrow(/Still waiting for a person to confirm: Cream/);

    await r.confirmLine(line!.id, { rejectedQuantity: 4 });
    await r.close(deliveryId);
    expect((await bakery.returns(OWNER).list())[0]!.reason).toBe("expired on 2026-11-20, before it arrived");
  });

  test("a label dated the day it arrives is not expired", async () => {
    const { r, deliveryId } = await start({ "invoice.jpg": CREAM });
    await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    const [line] = (await r.get(deliveryId)).lines;
    expect(await r.setExpiry(line!.id, "2026-12-02")).toEqual({ expiredOnArrival: false });
    expect((await r.get(deliveryId)).lines[0]!.status).toBe("pending");
  });
});

describe("closing a Delivery (N7)", () => {
  test("a Delivery with no lines cannot be closed", async () => {
    const { r, deliveryId } = await start({});
    await expect(r.close(deliveryId)).rejects.toThrow(/has no lines/);
  });
});

describe("stock below zero (R3)", () => {
  test("a later Delivery first covers what was used beyond stock: lots never add up to more than on hand", async () => {
    const { bakery, receive, ingredientId } = await smallBakery();
    const stock = bakery.stock(OWNER);
    await receive({ ingredient: "Cream", quantity: 2, at: "2026-12-01T08:00:00+08:00" });
    await stock.record({ ingredientId: ingredientId.Cream!, quantity: -3.5, kind: "consumed", occurredAt: "2026-12-01T10:00:00+08:00" });
    await receive({ ingredient: "Cream", quantity: 5, at: "2026-12-02T08:00:00+08:00" });

    expect((await stock.onHand()).Cream).toBe(3.5);
    expect(await stock.usableOn("2026-12-03")).toEqual({ Cream: 3.5 });
    expect((await stock.lots()).map((l) => l.remaining)).toEqual([0, 3.5]);
  });

  test("for any mix of movements, what is left in lots equals on-hand stock (never below 0)", async () => {
    const { bakery, ingredientId } = await smallBakery();
    const stock = bakery.stock(OWNER);
    let seed = 7;
    const random = () => ((seed = (seed * 48271) % 2147483647) / 2147483647);
    for (let step = 0; step < 60; step++) {
      const ingredient = (["Eggs", "Cream"] as const)[Math.floor(random() * 2)]!;
      const incoming = random() < 0.45;
      const quantity = Math.round((incoming ? 1 + random() * 9 : -(1 + random() * 6)) * 1000) / 1000;
      // times are not in insertion order, so the replay must sort them
      const occurredAt = new Date(Date.UTC(2026, 11, 1) + Math.floor(random() * 10 * 86_400_000)).toISOString();
      await stock.record({
        ingredientId: ingredientId[ingredient]!,
        quantity,
        kind: incoming ? "received" : "consumed",
        occurredAt,
        expiryDate: incoming && random() < 0.5 ? "2027-01-31" : null,
      });
      const onHand = await stock.onHand();
      const left = (await stock.lots()).reduce<Record<string, number>>((s, l) => ({ ...s, [l.ingredient]: (s[l.ingredient] ?? 0) + l.remaining }), {});
      for (const name of ["Eggs", "Cream"]) {
        expect(Math.round((left[name] ?? 0) * 1000) / 1000).toBe(Math.max(0, onHand[name] ?? 0));
      }
    }
  });
});

async function creamPuffBakery() {
  const b = await smallBakery();
  const o = b.db.as(OWNER);
  await o.query(`update ingredients set default_supplier_id = $1, buffer_quantity = 0 where name = 'Cream'`, [b.supplierId]);
  await o.query(`insert into supplier_prices (supplier_id, ingredient_id, unit_price, quoted_on) values ($1, $2, 12.5, '2026-11-25')`, [
    b.supplierId,
    b.ingredientId.Cream,
  ]);
  const [p] = await o.query<{ id: number }>(`insert into products (name, category, price) values ('Cream puff', 'pastry', 3) returning id`);
  await o.query(`insert into recipes (product_id, ingredient_id, quantity_per_unit) values ($1, $2, 1)`, [p!.id, b.ingredientId.Cream]);
  return { ...b, productId: p!.id };
}

describe("the purchasing window (R4)", () => {
  test("planning again for a later day replaces the evening's drafts instead of adding a second set", async () => {
    const b = await creamPuffBakery();
    const orders = b.bakery.orders(OWNER);
    await b.bakery.bakePlan(OWNER).set("2026-12-03", [{ productId: b.productId, planned: 10 }]);
    await b.bakery.bakePlan(OWNER).set("2026-12-04", [{ productId: b.productId, planned: 10 }]);
    await orders.suggest({ from: "2026-12-03", to: "2026-12-03", deliverOn: "2026-12-03" });
    await orders.suggest({ from: "2026-12-04", to: "2026-12-04", deliverOn: "2026-12-04" });
    expect((await orders.list({ status: "draft" })).map((o) => o.neededFrom)).toEqual(["2026-12-04"]);
  });

  test("days still to bake before the window use stock first, and the shortage shows from the first of them", async () => {
    const b = await creamPuffBakery();
    const plans = b.bakery.bakePlan(OWNER);
    await b.receive({ ingredient: "Cream", quantity: 15, at: "2026-12-02T05:00:00+08:00" });
    await plans.set("2026-12-02", [{ productId: b.productId, planned: 10 }]);
    await b.bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00" }); // 5 l left
    await plans.set("2026-12-03", [{ productId: b.productId, planned: 10 }]); // not baked yet: takes the 5 l
    await plans.set("2026-12-04", [{ productId: b.productId, planned: 10 }]);

    const suggestion = await b.bakery.orders(OWNER).suggest({ from: "2026-12-04", to: "2026-12-04", deliverOn: "2026-12-04" });
    // 4 Dec needs 10 l and nothing will be left after 3 Dec: order 10 l, not 10 − 5.
    expect(suggestion.orders.flatMap((o) => o.lines).map((l) => [l.ingredient, l.quantity])).toEqual([["Cream", 10]]);
    // 3 Dec is 5 l short, 4 Dec 10 l (its goods arrive after the bake starts).
    expect(suggestion.shortBeforeDelivery).toEqual([{ ingredient: "Cream", unit: "l", short: 15, firstShortOn: "2026-12-03" }]);
  });
});

describe("a POS receipt with a row that cannot be counted (R11)", () => {
  const HEADER = "receipt_id,sold_at,product,quantity,unit_price\n";
  test("the whole receipt waits, so importing the fixed file later brings in all of it", async () => {
    const { bakery, db } = await smallBakery();
    await db.as(OWNER).query(`insert into products (name, category, price) values ('Kaya roll', 'roll', 2.8), ('Egg tart', 'tart', 2.2)`);
    const sales = bakery.sales(OWNER);
    // "RM2.20" became a valid price in round 5 (I-6); a price that cannot be read at all is still a bad row.
    const broken = `${HEADER}Z4,2026-12-02T10:05:00,Kaya roll,1,2.80\nZ4,2026-12-02T10:05:00,Egg tart,1,two ringgit\n`;
    const first = await sales.importPosCsv(broken);
    expect([first.receipts, first.lines]).toEqual([0, 0]);
    expect(first.skipped).toEqual([
      { line: 2, reason: "receipt Z4 has a row that cannot be counted (line 3): import it again once that row is fixed" },
      { line: 3, reason: 'unit_price "two ringgit" is not a price' },
    ]);

    const fixed = await sales.importPosCsv(broken.replace("two ringgit", "2.20"));
    expect([fixed.receipts, fixed.lines, fixed.duplicates]).toEqual([1, 2, 0]);
  });
});

describe("production numbers (N1)", () => {
  test("a number that is not a whole count of products is refused in plain words", async () => {
    const b = await creamPuffBakery();
    await b.bakery.bakePlan(OWNER).set("2026-12-02", [{ productId: b.productId, planned: 10 }]);
    const confirm = (n: number) => b.bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00", changes: { "Cream puff": n } });
    await expect(confirm(1.5)).rejects.toThrow(/Cream puff: 1.5 is not a whole number of products/);
    await expect(confirm(-2)).rejects.toThrow(/Cream puff: -2 is not a whole number of products/);
    await expect(confirm(1e10)).rejects.toThrow(/Cream puff: 10000000000 is more than 100000/);
  });
});
