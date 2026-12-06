// The real-data cross-check: UCI Online Retail II (Chen 2012, CC BY 4.0) converted into the POS
// import format. The user downloads the file; nothing here downloads. The fixture is a hand-written
// CSV in the UCI shape (the xlsx saved as CSV, or pandas' to_csv), not rows copied from the dataset.
import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import { openDb, OWNER } from "../../db/index.js";
import { loadOnlineRetail } from "../load.js";
import { convertOnlineRetail } from "../uci.js";

const fixture = readFileSync(new URL("./fixtures/online-retail-ii-sample.csv", import.meta.url), "utf8");

describe("UCI Online Retail II → the POS import format", () => {
  test("invoices become receipts in the import's columns; UK wall-clock times keep their day and hour", () => {
    const out = convertOnlineRetail(fixture);
    expect(out.parts).toHaveLength(1);
    const lines = out.parts[0]!.csv.trim().split("\n");
    expect(lines[0]).toBe("receipt_id,sold_at,product,quantity,unit_price");
    expect(lines[1]).toBe("489434,2009-12-01T07:45:00+08:00,15CM CHRISTMAS GLASS BALL 20 LIGHTS,12,6.95");
    expect(lines).toContain("489435,2009-12-01T07:46:00+08:00,CAT BOWL,12,2.55");
    expect(lines).toContain('489436,2009-12-01T09:06:00+08:00,"HEART MEASURING SPOONS, LARGE",3,1.65');
    expect(lines).toContain("489452,2010-06-15T14:05:00+08:00,ASSORTED COLOUR BIRD ORNAMENT,32,1.69");
    expect(lines).toContain("C489449,2009-12-01T10:33:00+08:00,PAPER BUNTING WHITE LACE,-12,2.95");
  });

  test("postage, blank descriptions and bad-debt adjustments are left out and reported; cancellations are kept", () => {
    const out = convertOnlineRetail(fixture);
    expect(out.report.skipped).toEqual([
      { line: 8, reason: "not merchandise (stock code POST)" },
      { line: 9, reason: "no description" },
      { line: 13, reason: "not merchandise (stock code B)" },
    ]);
    expect(out.report).toMatchObject({ rows: 12, lines: 9, receipts: 6, cancellations: 1, from: "2009-12-01", to: "2010-12-09", dateOrder: "iso" });
    expect(out.report.attribution).toMatch(/Chen, D\. \(2012\)\. Online Retail II.*10\.24432\/C5CG6D.*CC BY 4\.0/);
    expect(out.products.map((p) => p.name)).toEqual([
      "15CM CHRISTMAS GLASS BALL 20 LIGHTS", "ASSORTED COLOUR BIRD ORNAMENT", "CAT BOWL", "HEART MEASURING SPOONS, LARGE",
      "PAPER BUNTING WHITE LACE", "PINK CHERRY LIGHTS", "REGENCY CAKESTAND 3 TIER", "STRAWBERRY CERAMIC TRINKET BOX",
    ]);
  });

  test("files are cut between receipts, under the size limit", () => {
    const out = convertOnlineRetail(fixture, { maxBytes: 300 });
    expect(out.parts.length).toBeGreaterThan(1);
    for (const p of out.parts) expect(Buffer.byteLength(p.csv)).toBeLessThanOrEqual(300);
    const ids = out.parts.map((p) => new Set(p.csv.trim().split("\n").slice(1).map((l) => l.split(",")[0])));
    for (let i = 1; i < ids.length; i++) for (const id of ids[i]!) expect(ids[i - 1]!.has(id)).toBe(false);
  });

  test("Excel's slash dates: day/month or month/day is worked out from the file, and refused when it cannot be", () => {
    const head = "Invoice,StockCode,Description,Quantity,InvoiceDate,Price,Customer ID,Country\n";
    const us = convertOnlineRetail(`${head}1,A,CUP,1,12/1/2009 7:45,1.00,1,UK\n2,A,CUP,1,12/13/2009 16:05,1.00,1,UK\n`);
    expect(us.report.dateOrder).toBe("mdy");
    expect(us.parts[0]!.csv).toContain("2,2009-12-13T16:05:00+08:00,CUP,1,1.00");
    const uk = convertOnlineRetail(`${head}1,A,CUP,1,01/12/2009 07:45,1.00,1,UK\n2,A,CUP,1,13/12/2009 16:05,1.00,1,UK\n`);
    expect(uk.report.dateOrder).toBe("dmy");
    expect(uk.parts[0]!.csv).toContain("1,2009-12-01T07:45:00+08:00,CUP,1,1.00");
    expect(() => convertOnlineRetail(`${head}1,A,CUP,1,01/12/2009 07:45,1.00,1,UK\n`)).toThrow(/day\/month or month\/day/);
    expect(convertOnlineRetail(`${head}1,A,CUP,1,01/12/2009 07:45,1.00,1,UK\n`, { dates: "dmy" }).report.from).toBe("2009-12-01");
  });

  test("the older Online Retail headers (InvoiceNo, UnitPrice, CustomerID) work too; other files are refused", () => {
    const old = convertOnlineRetail("InvoiceNo,StockCode,Description,Quantity,InvoiceDate,UnitPrice,CustomerID,Country\n536365,85123A,WHITE HANGING HEART T-LIGHT HOLDER,6,2010-12-01 08:26:00,2.55,17850,United Kingdom\n");
    expect(old.parts[0]!.csv).toContain("536365,2010-12-01T08:26:00+08:00,WHITE HANGING HEART T-LIGHT HOLDER,6,2.55");
    expect(() => convertOnlineRetail("a,b\n1,2\n")).toThrow(/Invoice/);
  });

  test("the converted file imports through the POS import; the cancellation is a refund line (ticket 09)", async () => {
    const db = await openDb();
    const [result] = await loadOnlineRetail(db, convertOnlineRetail(fixture));
    expect(result!.result.unknownProducts).toEqual([]);
    expect(result!.result.receipts).toBe(6);
    expect(result!.result.skipped).toEqual([]);
    expect(result!.result.refunds).toBe(1);
    const stored = await db.as(OWNER).query<{ id: string }>(`select pos_receipt_id as id from sales_receipts order by 1`);
    expect(stored.map((r) => r.id)).toEqual(["489434", "489435", "489436", "489452", "489453", "C489449"]);
  });
});
