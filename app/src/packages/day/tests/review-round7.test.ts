// Findings of the scoring review of 2026-11-29, round 7 (result/reviews/2026-11-29-backend-r7.md).
import { describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF } from "../../db/index.js";
import { DEMO, DEMO_PHOTOS, seedDemoBakery } from "../../demo-bakery/index.js";
import { suggestVerdict } from "../../inspection/index.js";
import { mockVision } from "../../vision/mock.js";
import { openBakery } from "../index.js";
import { smallBakery } from "./helpers.js";

const AT = "2026-12-02T08:00:00+08:00";
const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";

describe("a week the Owner forgot to import is not a decline (I-1)", () => {
  test("declines are compared per day with sales, so a missing week invents none", async () => {
    const db = await openDb();
    await seedDemoBakery(db);
    const bakery = openBakery({ db, vision: mockVision(DEMO_PHOTOS) });
    const before = (await bakery.insights(OWNER).report({ asOf: DEMO.today })).declines.map((d) => d.product);
    await db.as(OWNER).query(
      `delete from sales_receipts where (sold_at at time zone 'Asia/Kuala_Lumpur')::date between '2026-11-16' and '2026-11-22'`,
    );
    const after = (await bakery.insights(OWNER).report({ asOf: DEMO.today })).declines.map((d) => d.product);
    expect(after).toEqual(before);
  });
});

describe("POS exports grouped by receipt, with discount lines (I-2, I-3)", () => {
  async function shop() {
    const b = await smallBakery();
    await b.db.as(OWNER).query(`insert into products (name, category, price) values ('Kaya roll', 'roll', 2.8), ('Egg tart', 'tart', 3)`);
    return b;
  }

  test("rows that leave the receipt number blank belong to the receipt above", async () => {
    const { bakery } = await shop();
    const r = await bakery.sales(OWNER).importPosCsv(`${HEAD}R900,2026-11-30T09:00:00+08:00,Kaya roll,2,2.80\n,,Egg tart,1,3.00\n`);
    expect([r.receipts, r.lines, r.skipped]).toEqual([1, 2, []]);
  });

  test("a row with no product (a total line) is reported, not silently dropped", async () => {
    const { bakery } = await shop();
    const r = await bakery.sales(OWNER).importPosCsv(`${HEAD}R900,2026-11-30T09:00:00+08:00,Kaya roll,2,2.80\nR900,2026-11-30T09:00:00+08:00,,,5.60\n`);
    expect(r.lines).toBe(1);
    expect(r.skipped).toEqual([{ line: 3, reason: "no product on this row (a total or summary line?)" }]);
  });

  test("a discount line is not a bakery product: the rolls on that receipt still count", async () => {
    const { bakery } = await shop();
    const r = await bakery.sales(OWNER).importPosCsv(`${HEAD}R970,2026-11-30T12:10:00+08:00,Kaya roll,2,2.80\nR970,2026-11-30T12:10:00+08:00,Member discount,1,-0.50\n`);
    expect([r.receipts, r.lines, r.unknownProducts, r.skipped]).toEqual([1, 1, ["Member discount"], []]);
  });

  test("a refund of a bakery product still holds the receipt back", async () => {
    const { bakery } = await shop();
    const r = await bakery.sales(OWNER).importPosCsv(`${HEAD}R971,2026-11-30T12:10:00+08:00,Kaya roll,2,2.80\nR971,2026-11-30T12:10:00+08:00,Egg tart,-1,3.00\n`);
    expect(r.receipts).toBe(0);
  });
});

describe("what the AI said overall counts (I-5)", () => {
  test("an item called fresh in a photo the AI calls spoiled overall goes to a person", () => {
    expect(suggestVerdict({ status: "fresh", confidence: 0.95, hiddenOrUnclear: "", overall: "spoiled" })).toBe("needs_inspection");
    expect(suggestVerdict({ status: "fresh", confidence: 0.95, hiddenOrUnclear: "", overall: "fresh" })).toBe("accept_suggested");
  });
});

describe("one misread number on an invoice (I-6)", () => {
  test("is left for Staff to count; the other lines are still read", async () => {
    const b = await smallBakery({
      "invoice.jpg": {
        supplier: "Ladang Telur",
        total: null,
        lines: [
          { item: "Eggs", quantity: 60123456789, unit: "pcs", unit_price: 0.45, line_total: null },
          { item: "Cream", quantity: 4, unit: "l", unit_price: 12.5, line_total: null },
        ],
      },
    });
    const r = b.bakery.receiving(STAFF);
    const id = await r.start({ supplierId: b.supplierId, receivedAt: AT });
    const outcome = await r.readInvoice(id, { ref: "invoice.jpg" });
    expect(outcome.skipped).toContainEqual({ item: "Eggs", reason: "quantity 60123456789 is not believable: count what arrived" });
    expect((await r.get(id)).lines.map((l) => [l.ingredient, l.deliveredQuantity])).toEqual([
      ["Eggs", null],
      ["Cream", 4],
    ]);
  });
});

describe("goods that arrived expired stay a suggested rejection (N-1)", () => {
  test("a fresh-looking photo after an expired label does not turn the line into accept", async () => {
    const b = await smallBakery({
      "goods.jpg": { overall: "fresh", hidden_or_unclear: "", confidence: 0.95, items: [{ name: "Cream", count_visible: 3, count_defective: 0, status: "fresh", defects: [], evidence: "" }] },
    });
    const r = b.bakery.receiving(STAFF);
    const id = await r.start({ supplierId: b.supplierId, receivedAt: AT });
    const line = await r.addLine(id, { ingredientId: b.ingredientId.Cream!, deliveredQuantity: 3 });
    await r.setExpiry(line, "2026-11-01");
    await r.inspectGoods(id, { ref: "goods.jpg" });
    expect((await r.get(id)).lines[0]!.status).toBe("reject_suggested");
  });
});

describe("small inputs (N-2, N-3, N-4)", () => {
  test("the Owner may type the phone number the Malaysian way, 012-…", async () => {
    const b = await smallBakery();
    const [mei] = await b.db.as(OWNER).query<{ id: number }>(`insert into users (name, role) values ('Mei', 'owner') returning id`);
    await b.bakery.auth.setOwnerLogin(OWNER, { userId: mei!.id, phone: "+60 12-345 6789", password: "kaya-roll-2026" });
    expect(await b.bakery.auth.signInOwner({ phone: "012-345 6789", password: "kaya-roll-2026", at: AT, ip: "203.0.113.1", device: null })).toMatchObject({ name: "Mei" });
  });

  test("half an egg cannot be thrown away", async () => {
    const { bakery, receive, ingredientId } = await smallBakery();
    await receive({ ingredient: "Eggs", quantity: 30, at: "2026-12-01T08:00:00+08:00" });
    await expect(bakery.stock(STAFF).waste({ ingredientId: ingredientId.Eggs!, quantity: 0.5, at: AT, reason: "dropped" })).rejects.toThrow(
      "Eggs are counted in whole pcs",
    );
  });

  test("a change reason is at most 500 characters", async () => {
    const { db, bakery } = await smallBakery();
    const [p] = await db.as(OWNER).query<{ id: number }>(`insert into products (name, category, price) values ('Kaya roll', 'roll', 2.8) returning id`);
    await bakery.bakePlan(OWNER).set("2026-12-02", [{ productId: p!.id, planned: 40 }]);
    await expect(
      bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00", changes: { "Kaya roll": 30 }, reasons: { "Kaya roll": "x".repeat(501) } }),
    ).rejects.toThrow("at most 500 characters");
  });
});
