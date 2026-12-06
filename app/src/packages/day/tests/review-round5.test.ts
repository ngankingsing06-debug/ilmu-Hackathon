// Findings of the scoring review of 2026-11-29, round 5 (result/reviews/2026-11-29-backend-r5.md).
import { describe, expect, test } from "vitest";
import { OWNER, STAFF } from "../../db/index.js";
import { parseReading } from "../../vision/index.js";
import { enrolledTill, smallBakery } from "./helpers.js";

const AT = "2026-12-02T08:00:00+08:00";

describe("PIN tries made at the same moment all count (I-4)", () => {
  // Since real-shop/02 every try is recorded before it is counted, and a refused try checks no PIN: so
  // the property is "at most 5 PINs are checked", whatever order the 20 tries run in.
  test("20 wrong PINs at once: at most 5 are checked", async () => {
    const b = await smallBakery();
    const [aina] = await b.db.as(OWNER).query<{ id: number }>(`insert into users (name, role) values ('Aina', 'staff') returning id`);
    await b.bakery.auth.setStaffPin(OWNER, { userId: aina!.id, pin: "4821" });
    const till = await enrolledTill(b.bakery.auth, AT);
    const results = await Promise.allSettled(Array.from({ length: 20 }, () => b.bakery.auth.signInStaff({ userId: aina!.id, pin: "0000", at: AT, ...till })));
    expect(results.filter((r) => r.status === "rejected" && String(r.reason).includes("Wrong PIN")).length).toBeLessThanOrEqual(5);
  });
});

describe("model replies with small slips are still read (I-7)", () => {
  const reply = (patch: Record<string, unknown>, item: Record<string, unknown> = {}) =>
    JSON.stringify({
      overall: "fresh",
      hidden_or_unclear: "",
      confidence: 0.9,
      items: [{ name: "Eggs", count_visible: 30, count_defective: 0, status: "fresh", defects: [], evidence: "", ...item }],
      ...patch,
    });

  test("null text, a capitalised status, numbers as text and a percentage confidence", () => {
    const reading = parseReading("condition", reply({ hidden_or_unclear: null, overall: "Fresh", confidence: 90 }, { status: "Spoiled", count_visible: "30", count_defective: "2", evidence: null }));
    expect(reading).toMatchObject({
      overall: "fresh",
      hiddenOrUnclear: "",
      confidence: 0.9,
      items: [{ name: "Eggs", status: "spoiled", countVisible: 30, countDefective: 2, evidence: "" }],
    });
  });

  test("what is still not a reading: an unknown status, a confidence above 100, text that is not a number", () => {
    expect(parseReading("condition", reply({}, { status: "rotten" }))).toBeNull();
    expect(parseReading("condition", reply({ confidence: 170 }))).toBeNull();
    expect(parseReading("condition", reply({}, { count_visible: "thirty" }))).toBeNull();
  });
});

describe("receiving inputs (I-1, N-1)", () => {
  async function open() {
    const b = await smallBakery();
    const r = b.bakery.receiving(STAFF);
    const id = await r.start({ supplierId: b.supplierId, receivedAt: AT });
    return { ...b, r, id };
  }

  test("a line read wrongly can be removed, so the Delivery can still be closed", async () => {
    const { r, id, ingredientId } = await open();
    const eggs = await r.addLine(id, { ingredientId: ingredientId.Eggs!, deliveredQuantity: 30 });
    const wrong = await r.addLine(id, { ingredientId: ingredientId.Cream!, deliveredQuantity: 2 });
    await r.removeLine(wrong);
    await r.confirmLine(eggs, { rejectedQuantity: 0 });
    await r.close(id);
    expect((await r.get(id)).lines.map((l) => l.ingredient)).toEqual(["Eggs"]);
  });

  test("a confirmed line or a closed Delivery keeps its lines", async () => {
    const { r, id, ingredientId } = await open();
    const eggs = await r.addLine(id, { ingredientId: ingredientId.Eggs!, deliveredQuantity: 30 });
    await r.confirmLine(eggs, { rejectedQuantity: 0 });
    await expect(r.removeLine(eggs)).rejects.toThrow("already confirmed");
    await r.close(id);
    await expect(r.removeLine(eggs)).rejects.toThrow("already closed");
  });

  test("a kg rejection with 4 decimals is rounded to the gram, not refused by the database", async () => {
    const { r, id, ingredientId, bakery } = await open();
    const line = await r.addLine(id, { ingredientId: ingredientId.Strawberries!, deliveredQuantity: 1 });
    await r.confirmLine(line, { rejectedQuantity: 0.0005 });
    const [view] = (await bakery.receiving(OWNER).get(id)).lines;
    expect([view!.acceptedQuantity, view!.rejectedQuantity]).toEqual([0.999, 0.001]);
  });
});

describe("Owner corrections stay believable (N-4)", () => {
  test("a corrected number above 100000 is refused", async () => {
    const { db, bakery } = await smallBakery();
    const [p] = await db.as(OWNER).query<{ id: number }>(`insert into products (name, category, price) values ('Kaya roll', 'roll', 2.8) returning id`);
    await bakery.bakePlan(OWNER).set("2026-12-02", [{ productId: p!.id, planned: 40 }]);
    await bakery.bakePlan(STAFF).confirm("2026-12-02", { at: "2026-12-02T06:30:00+08:00" });
    await expect(bakery.bakePlan(OWNER).correct("2026-12-02", { productId: p!.id, actual: 100_001, at: AT, reason: "typo" })).rejects.toThrow(
      "more than 100000",
    );
  });
});

describe("POS exports in the shop's own format (I-6)", () => {
  async function shop() {
    const b = await smallBakery();
    await b.db.as(OWNER).query(`insert into products (name, category, price) values ('Kaya roll', 'roll', 2.8), ('Wedding cake', 'cake', 1200)`);
    return b;
  }

  test("a typical export: its own column names, DD/MM/YYYY dates, RM amounts and a line total", async () => {
    const { bakery } = await shop();
    const csv = `Date,Receipt number,Item,Quantity,Gross sales\n02/12/2026 09:15,1001,Kaya roll,2,RM5.60\n02/12/2026 09:20,1002,Wedding cake,1,"RM1,200.00"\n`;
    const result = await bakery.sales(OWNER).importPosCsv(csv, {
      columns: { sold_at: "Date", receipt_id: "Receipt number", product: "Item", quantity: "Quantity", line_total: "Gross sales" },
      dates: "dmy",
    });
    expect([result.receipts, result.lines, result.skipped]).toEqual([2, 2, []]);
    const day = await bakery.sales(OWNER).daySummary("2026-12-02");
    expect([day.units, day.revenue]).toEqual([3, 1205.6]);
    expect(day.products.find((p) => p.product === "Kaya roll")?.soldOutAt ?? null).toBeNull();
    expect((await bakery.sales(OWNER).history({ from: "2026-12-02", to: "2026-12-02" })).find((d) => d.product === "Kaya roll")!.sales).toEqual([
      { minute: 9 * 60 + 15, quantity: 2 },
    ]);
  });

  test("a semicolon-separated file is read", async () => {
    const { bakery } = await shop();
    const result = await bakery.sales(OWNER).importPosCsv("receipt_id;sold_at;product;quantity;unit_price\nR1;2026-12-02T09:00:00+08:00;Kaya roll;2;2.80\n");
    expect([result.receipts, result.lines]).toEqual([1, 1]);
  });

  test("the missing columns are named as the format expects them", async () => {
    const { bakery } = await shop();
    await expect(
      bakery.sales(OWNER).importPosCsv("Date,Item\n02/12/2026 09:15,Kaya roll\n", { columns: { sold_at: "Date", product: "Item", receipt_id: "Receipt number" } }),
    ).rejects.toThrow("missing the columns Receipt number, quantity, unit_price (or line_total)");
  });

  test("a quantity written as 1e3 is not 1000", async () => {
    const { bakery } = await shop();
    const result = await bakery.sales(OWNER).importPosCsv("receipt_id,sold_at,product,quantity,unit_price\nR1,2026-12-02T09:00:00+08:00,Kaya roll,1e3,2.80\n");
    expect([result.receipts, result.skipped.length]).toEqual([0, 1]);
  });
});

describe("the Return carries a link to its photo (I-5, Q23)", () => {
  test("with a link the claim shows it; without one it says the photo comes separately", async () => {
    const { bakery, receive } = await smallBakery();
    await receive({ ingredient: "Eggs", quantity: 30, rejected: 2, at: "2026-12-02T08:00:00+08:00" });
    const [ret] = await bakery.returns(OWNER).list();
    const link = "https://proj.supabase.co/storage/v1/object/sign/evidence/2026-12-02/goods-abc.jpg?token=t";
    const withLink = await bakery.agent(OWNER).returnMessage(ret!.id, { at: "2026-12-02T09:00:00+08:00", photoLink: link });
    expect(withLink.text).toContain(`Photo: ${link}`);
    expect(withLink.text).not.toContain("separate message");
    const without = await bakery.agent(OWNER).returnMessage(ret!.id, { at: "2026-12-02T09:00:00+08:00" });
    expect(without.text).toContain("I will send a photo in a separate message.");
  });
});

describe("a day the Owner forgot to import (round 6, I-8)", () => {
  test("last Tuesday with no POS import does not lower tomorrow's plan, and the reason names the day", async () => {
    const { openDb } = await import("../../db/index.js");
    const { DEMO, DEMO_PHOTOS, demoPosCsvForToday, seedDemoBakery } = await import("../../demo-bakery/index.js");
    const { mockVision } = await import("../../vision/mock.js");
    const { openBakery } = await import("../index.js");
    const plan = async (dropLastTuesday: boolean) => {
      const db = await openDb();
      await seedDemoBakery(db);
      const bakery = openBakery({ db, vision: mockVision(DEMO_PHOTOS) });
      await bakery.bakePlan(STAFF).confirm(DEMO.today, { at: `${DEMO.today}T06:30:00+08:00` });
      await bakery.sales(OWNER).importPosCsv(demoPosCsvForToday());
      if (dropLastTuesday) await db.as(OWNER).query(`delete from sales_receipts where (sold_at at time zone 'Asia/Kuala_Lumpur')::date = '2026-11-24'`);
      return bakery.planning(OWNER).planBakeDay(DEMO.tomorrow);
    };
    const full = await plan(false);
    const gap = await plan(true);
    const kaya = (p: typeof full) => p.find((x) => x.product === "Kaya roll")!;
    expect(kaya(gap).planned).toBe(kaya(full).planned);
    expect(kaya(gap).forecast.reasons.join(" ")).toContain("No POS sales were imported for 2026-11-24");
    // Left out, not counted as 0: the median is over the 7 Tuesdays that have sales, and the trend
    // compares per day with sales (before the fix it fell from 0.98 to 0.91). A median over one day
    // fewer can still move (Pandan roll sells 30 or 43 on Tuesdays), which is the data, not the gap.
    for (const p of gap) {
      expect(p.forecast.reasons.join(" ")).toContain("on the last 7 Tuesdays");
      expect(p.forecast.trendFactor).toBeGreaterThanOrEqual(full.find((x) => x.product === p.product)!.forecast.trendFactor - 0.03);
    }
  });
});
