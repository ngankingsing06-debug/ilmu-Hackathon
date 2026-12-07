// A POS row dated after tomorrow (a wrong POS clock) is skipped with the reason: it never moves "sales up to"
// into the future, which would make the buy list order less (build review round 3, important 4).
import { describe, expect, test } from "vitest";
import { openDb, OWNER } from "../../db/index.js";
import { mockVision } from "../../vision/mock.js";
import { openBakery } from "../index.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";

describe("sales dated in the future", () => {
  test("a row after tomorrow is skipped, its receipt held, and the covered days stop at today", async () => {
    const db = await openDb();
    const store = openBakery({ db, vision: mockVision({}), retail: true });
    await db.as(OWNER).query(`insert into products (name, category, price) values ('Tart mould', 'Tools', 7.9)`);
    const csv = `${HEAD}R1,2026-12-07T10:00:00+08:00,Tart mould,1,7.90\nR2,2027-01-01T10:00:00+08:00,Tart mould,2,7.90\nR3,2026-12-08T09:00:00+08:00,Tart mould,1,7.90\n`;
    const sales = store.sales(OWNER);
    const result = await sales.importPosCsv(csv, {}, { at: "2026-12-07T20:00:00+08:00" });
    expect(result).toMatchObject({ receipts: 2, lines: 2 });
    expect(result.skipped).toEqual([{ line: 3, reason: expect.stringMatching(/^sold_at "2027-01-01T10:00:00\+08:00" is after tomorrow/) }]);
    // Tomorrow is allowed (a POS a few hours ahead, or a time zone): only later days are refused.
    expect(await sales.coveredUntil()).toBe("2026-12-08");
  });
});
