// Inputs a real Delivery produces that broke receiving in the review of 2026-11-29 (B1, B2, B4, B5).
import { describe, expect, test } from "vitest";
import { OWNER, STAFF } from "../../db/index.js";
import { smallBakery } from "./helpers.js";

const AT = "2026-12-02T08:10:00+08:00";
const INVOICE = {
  supplier: "Ladang Telur",
  lines: [
    { item: "Eggs grade A", quantity: 120, unit: "pcs", unit_price: 0.45, line_total: 54 },
    { item: "Strawberries", quantity: 3, unit: "kg", unit_price: 15, line_total: 45 },
  ],
  total: 99,
};
const EGGS_ONLY = {
  overall: "spoiled",
  hidden_or_unclear: "",
  confidence: 0.9,
  items: [{ name: "Eggs", count_visible: 120, count_defective: 6, status: "spoiled", defects: ["cracked shells"], evidence: "6 eggs cracked" }],
};
const BERRIES_ONLY = {
  overall: "fresh",
  hidden_or_unclear: "",
  confidence: 0.9,
  items: [{ name: "Strawberries", status: "fresh", defects: [], evidence: "bright red, dry" }],
};
const EGGS_LOOK_FINE = {
  overall: "fresh",
  hidden_or_unclear: "",
  confidence: 0.9,
  items: [{ name: "Eggs", status: "fresh", defects: [], evidence: "top tray looks clean" }],
};

async function start(photos: Record<string, unknown>) {
  const b = await smallBakery(photos);
  const r = b.bakery.receiving(STAFF);
  const deliveryId = await r.start({ supplierId: b.supplierId, receivedAt: AT });
  return { ...b, r, deliveryId };
}

describe("reading the same invoice twice (B1)", () => {
  test("a second read replaces the pre-filled lines instead of adding them again", async () => {
    const { r, deliveryId } = await start({ "invoice.jpg": INVOICE });
    await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    const lines = (await r.get(deliveryId)).lines;
    expect(lines.map((l) => [l.ingredient, l.deliveredQuantity])).toEqual([
      ["Eggs", 120],
      ["Strawberries", 3],
    ]);
  });

  test("a line a person already confirmed is not touched by a re-read", async () => {
    const recount = { ...INVOICE, lines: [{ ...INVOICE.lines[0]!, quantity: 150 }, INVOICE.lines[1]!] };
    const { r, deliveryId } = await start({ "invoice.jpg": INVOICE, "again.jpg": recount });
    await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    const [eggs] = (await r.get(deliveryId)).lines;
    await r.confirmLine(eggs!.id, { rejectedQuantity: 0 });
    await r.readInvoice(deliveryId, { ref: "again.jpg" });
    const lines = (await r.get(deliveryId)).lines;
    expect(lines.map((l) => [l.ingredient, l.deliveredQuantity, l.status])).toEqual([
      ["Eggs", 120, "confirmed"],
      ["Strawberries", 3, "pending"],
    ]);
  });
});

describe("invoice lines the shop cannot take as written (B4, B5)", () => {
  test("a negative line (a refund or discount) is skipped and reported; the rest still pre-fill", async () => {
    const withRefund = { ...INVOICE, lines: [{ item: "Eggs", quantity: -2, unit: "pcs", unit_price: 0.45, line_total: -0.9 }, INVOICE.lines[1]!] };
    const { r, deliveryId } = await start({ "invoice.jpg": withRefund });
    const outcome = await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    expect(outcome.skipped).toEqual([{ item: "Eggs", reason: "negative quantity -2 (a refund or discount line?)" }]);
    expect((await r.get(deliveryId)).lines.map((l) => [l.ingredient, l.deliveredQuantity])).toEqual([["Strawberries", 3]]);
  });

  test("10 trays are not recorded as 10 eggs: the quantity is left for Staff and the unit is reported", async () => {
    const trays = { ...INVOICE, lines: [{ item: "Eggs", quantity: 10, unit: "tray", unit_price: 13.5, line_total: 135 }] };
    const { r, deliveryId } = await start({ "invoice.jpg": trays });
    const outcome = await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    expect(outcome.checkQuantity).toEqual([{ item: "Eggs", invoiceQuantity: 10, invoiceUnit: "tray", ingredientUnit: "pcs", invoiceUnitPrice: 13.5 }]);
    const [line] = (await r.get(deliveryId)).lines;
    expect(line!.deliveredQuantity).toBeNull();
    await expect(r.confirmLine(line!.id, { rejectedQuantity: 0 })).rejects.toThrow(/Enter the delivered quantity/);
    await r.confirmLine(line!.id, { rejectedQuantity: 0, deliveredQuantity: 300 });
    expect((await r.get(deliveryId)).lines[0]!.acceptedQuantity).toBe(300);
  });

  test("units written the supplier's way (kgs, litre, biji) count as the ingredient's unit", async () => {
    const spelled = {
      ...INVOICE,
      lines: [
        { item: "Eggs", quantity: 30, unit: "biji", unit_price: null, line_total: null },
        { item: "Strawberries", quantity: 2, unit: "KGS", unit_price: null, line_total: null },
        { item: "Cream", quantity: 4, unit: "litre", unit_price: null, line_total: null },
      ],
    };
    const { r, deliveryId } = await start({ "invoice.jpg": spelled });
    const outcome = await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    expect(outcome.checkQuantity).toEqual([]);
    expect((await r.get(deliveryId)).lines.map((l) => l.deliveredQuantity)).toEqual([30, 2, 4]);
  });

  test("an ingredient's other names (Telur for Eggs) match the invoice", async () => {
    const malay = { ...INVOICE, lines: [{ item: "Telur Gred A", quantity: 90, unit: "pcs", unit_price: 0.42, line_total: 37.8 }] };
    const { db, r, deliveryId, ingredientId } = await start({ "invoice.jpg": malay });
    await db.as(OWNER).query(`update ingredients set aliases = '{Telur}' where id = $1`, [ingredientId.Eggs]);
    const outcome = await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    expect(outcome.unmatched).toEqual([]);
    expect((await r.get(deliveryId)).lines.map((l) => [l.ingredient, l.deliveredQuantity])).toEqual([["Eggs", 90]]);
  });
});

describe("one Delivery, several goods photos (B2)", () => {
  test("each line keeps the verdict, defects and photo of the photo that showed it", async () => {
    const { bakery, r, deliveryId } = await start({ "invoice.jpg": INVOICE, "eggs.jpg": EGGS_ONLY, "berries.jpg": BERRIES_ONLY });
    await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    await r.inspectGoods(deliveryId, { ref: "eggs.jpg" });
    await r.inspectGoods(deliveryId, { ref: "berries.jpg" });
    const [eggs, berries] = (await r.get(deliveryId)).lines;
    expect([eggs!.status, eggs!.aiStatus, eggs!.aiDefects]).toEqual(["reject_suggested", "spoiled", "cracked shells: 6 eggs cracked"]);
    expect([berries!.status, berries!.aiStatus]).toEqual(["accept_suggested", "fresh"]);

    await r.confirmLine(eggs!.id, { rejectedQuantity: 6 });
    await r.confirmLine(berries!.id, { rejectedQuantity: 0 });
    await r.close(deliveryId);
    const [draft] = await bakery.returns(OWNER).list();
    expect([draft!.reason, draft!.photoRef]).toEqual(["cracked shells: 6 eggs cracked", "eggs.jpg"]);
  });

  test("a later photo where the same item looks fine does not wash out an earlier spoiled verdict", async () => {
    const { r, deliveryId } = await start({ "invoice.jpg": INVOICE, "eggs.jpg": EGGS_ONLY, "fine.jpg": EGGS_LOOK_FINE });
    await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    await r.inspectGoods(deliveryId, { ref: "eggs.jpg" });
    await r.inspectGoods(deliveryId, { ref: "fine.jpg" });
    const [eggs] = (await r.get(deliveryId)).lines;
    expect([eggs!.status, eggs!.aiDefects]).toEqual(["reject_suggested", "cracked shells: 6 eggs cracked"]);
  });

  test("a photo that cannot be read leaves lines that already have a verdict alone", async () => {
    const { r, deliveryId } = await start({ "invoice.jpg": INVOICE, "eggs.jpg": EGGS_ONLY, "blurry.jpg": "cannot see" });
    await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    await r.inspectGoods(deliveryId, { ref: "eggs.jpg" });
    await r.inspectGoods(deliveryId, { ref: "blurry.jpg" });
    expect((await r.get(deliveryId)).lines.map((l) => l.status)).toEqual(["reject_suggested", "needs_inspection"]);
  });
});

describe("prices on the invoice (B17)", () => {
  test("closing a Delivery records each invoice price as that Supplier's price on the day it arrived", async () => {
    const { db, r, deliveryId, supplierId, ingredientId } = await start({ "invoice.jpg": INVOICE });
    await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    for (const line of (await r.get(deliveryId)).lines) await r.confirmLine(line.id, { rejectedQuantity: 0 });
    await r.close(deliveryId);
    // supplier_prices is what purchase orders and negotiation messages price from.
    const prices = await db
      .as(OWNER)
      .query(`select supplier_id, ingredient_id, unit_price, quoted_on from supplier_prices order by unit_price`);
    expect(prices).toEqual([
      { supplier_id: supplierId, ingredient_id: ingredientId.Eggs, unit_price: 0.45, quoted_on: "2026-12-02" },
      { supplier_id: supplierId, ingredient_id: ingredientId.Strawberries, unit_price: 15, quoted_on: "2026-12-02" },
    ]);
  });
});
