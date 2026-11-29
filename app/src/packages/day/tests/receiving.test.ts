import { beforeEach, describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF, type Db } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { openBakery, type Bakery } from "../index.js";

const INVOICE = {
  supplier: "Ladang Telur",
  date: "2026-12-02",
  total: 99.0,
  lines: [
    { item: "Eggs grade A", quantity: 120, unit: "pcs", unit_price: 0.45, line_total: 54.0 },
    { item: "Strawberries", quantity: 3, unit: "kg", unit_price: 15.0, line_total: 45.0 },
  ],
};
const GOODS = {
  overall: "spoiled",
  hidden_or_unclear: "",
  confidence: 0.88,
  items: [
    { name: "Eggs", count_visible: 120, count_defective: 4, status: "spoiled", defects: ["cracked shells"], evidence: "4 eggs leaking in tray 2" },
    { name: "Strawberries", count_visible: null, count_defective: null, status: "fresh", defects: [], evidence: "bright red, dry" },
  ],
};

let db: Db;
let bakery: Bakery;
let supplierId: number;

beforeEach(async () => {
  db = await openDb();
  const o = db.as(OWNER);
  const [supplier] = await o.query<{ id: number }>(
    `insert into suppliers (name, whatsapp, return_window_hours) values ('Ladang Telur', '60123456789', 24) returning id`,
  );
  supplierId = supplier!.id;
  await o.query(`insert into ingredients (name, unit, pack_size) values ('Eggs', 'pcs', 30), ('Strawberries', 'kg', 1)`);
  bakery = openBakery({
    db,
    vision: mockVision({ "invoice.jpg": INVOICE, "goods.jpg": GOODS, "blurry.jpg": "sorry, I cannot see" }),
  });
});

async function receiveUpToInspection() {
  const r = bakery.receiving(STAFF);
  const deliveryId = await r.start({ supplierId, receivedAt: "2026-12-02T08:10:00+08:00" });
  await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
  await r.inspectGoods(deliveryId, { ref: "goods.jpg" });
  return { r, deliveryId, lines: (await r.get(deliveryId)).lines };
}

describe("receiving a Delivery (S1)", () => {
  test("the invoice photo pre-fills the lines and the goods photo gives each a suggestion", async () => {
    const { lines } = await receiveUpToInspection();
    expect(lines.map((l) => [l.ingredient, l.deliveredQuantity, l.status])).toEqual([
      ["Eggs", 120, "reject_suggested"],
      ["Strawberries", 3, "accept_suggested"],
    ]);
    expect(lines[0]!.aiDefects).toBe("cracked shells: 4 eggs leaking in tray 2");
  });

  test("only the Accepted Quantity enters stock, and the rejected eggs become a Return draft", async () => {
    const { r, deliveryId, lines } = await receiveUpToInspection();
    await r.confirmLine(lines[0]!.id, { rejectedQuantity: 4 });
    await r.confirmLine(lines[1]!.id, { rejectedQuantity: 0 });
    await r.close(deliveryId);

    expect(await bakery.stock(OWNER).onHand()).toEqual({ Eggs: 116, Strawberries: 3 });
    const returns = await bakery.returns(OWNER).list();
    expect(returns.map((x) => [x.ingredient, x.quantity, x.status, x.reason])).toEqual([
      ["Eggs", 4, "draft", "cracked shells: 4 eggs leaking in tray 2"],
    ]);
  });

  test("rejecting more than was delivered is refused", async () => {
    const { r, lines } = await receiveUpToInspection();
    await expect(r.confirmLine(lines[1]!.id, { rejectedQuantity: 3.5 })).rejects.toThrow(/between 0 and 3/);
  });

  test("a Delivery cannot be closed while a line still waits for a person", async () => {
    const { r, deliveryId, lines } = await receiveUpToInspection();
    await r.confirmLine(lines[0]!.id, { rejectedQuantity: 4 });
    await expect(r.close(deliveryId)).rejects.toThrow(/Strawberries/);
    expect(await bakery.stock(OWNER).onHand()).toEqual({});
  });

  test("when the AI cannot read the goods photo every line goes to Needs Inspection", async () => {
    const r = bakery.receiving(STAFF);
    const deliveryId = await r.start({ supplierId, receivedAt: "2026-12-02T08:10:00+08:00" });
    await r.readInvoice(deliveryId, { ref: "invoice.jpg" });
    await r.inspectGoods(deliveryId, { ref: "blurry.jpg" });
    expect((await r.get(deliveryId)).lines.map((l) => l.status)).toEqual(["needs_inspection", "needs_inspection"]);
  });

  test("Staff see the lines but never the invoice prices; the Owner does", async () => {
    const { deliveryId } = await receiveUpToInspection();
    const staffView = await bakery.receiving(STAFF).get(deliveryId);
    const ownerView = await bakery.receiving(OWNER).get(deliveryId);
    expect(staffView.lines.every((l) => l.unitPrice === undefined)).toBe(true);
    expect(ownerView.lines.map((l) => l.unitPrice)).toEqual([0.45, 15]);
    await expect(db.as(STAFF).query(`select unit_price from delivery_lines`)).rejects.toThrow(/permission denied/);
  });
});
