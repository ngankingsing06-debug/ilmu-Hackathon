// Ticket real-shop/18: the Owner's own POS export, whatever its column names. Stockvia recognises the
// columns it is sure of (English, Malay, Chinese names, checked against the values) and asks only about
// the rest, showing sample values; a remembered mapping that fits the file asks nothing.
import { describe, expect, test } from "vitest";
import { answerColumns, recognisePosColumns } from "../columns.js";

const RENAMED = [
  "Ref,Tarikh,Nama Item,Kuantiti,Harga Seunit,Kaunter,Jenis Pelanggan",
  "INV-20431,02/11/2026 14:05,Tepung Gandum 1kg,2,3.50,1,",
  "INV-20431,02/11/2026 14:05,Gula Halus 1kg,1,4.20,1,",
  "INV-20432,13/11/2026 09:10,Mentega 250g,0.5,12.00,2,trade",
].join("\n");

describe("recognising a POS export's columns", () => {
  test("our own column names: nothing to ask", () => {
    const own = recognisePosColumns("receipt_id,sold_at,product,quantity,unit_price\nR1,2026-12-02T09:15:00+08:00,Flour,1,3.00\n");
    expect(own.questions).toEqual([]);
    expect(own.format).toEqual({ columns: { receipt_id: "receipt_id", sold_at: "sold_at", product: "product", quantity: "quantity", unit_price: "unit_price" }, dates: "iso" });
  });

  test("renamed columns: recognised by name and checked against the values; one question for the receipt number, with sample values", () => {
    const guess = recognisePosColumns(RENAMED);
    expect(guess.found).toEqual({ sold_at: "Tarikh", product: "Nama Item", quantity: "Kuantiti", unit_price: "Harga Seunit", customer_type: "Jenis Pelanggan" });
    expect(guess.questions).toEqual([
      {
        field: "receipt_id",
        guess: "Ref",
        options: [
          { value: "Ref", samples: ["INV-20431", "INV-20432"] },
          { value: "Kaunter", samples: ["1", "2"] },
        ],
      },
    ]);
    // 13/11 can only be day first.
    expect(guess.format.dates).toBe("dmy");
    const format = answerColumns(guess, { receipt_id: "Ref" });
    expect(format).toEqual({
      columns: { receipt_id: "Ref", sold_at: "Tarikh", product: "Nama Item", quantity: "Kuantiti", unit_price: "Harga Seunit", customer_type: "Jenis Pelanggan" },
      dates: "dmy",
    });
    // Remembered: the same columns next time ask nothing.
    const next = recognisePosColumns(RENAMED, format);
    expect(next.questions).toEqual([]);
    expect(next.remembered).toBe(true);
    expect(next.format).toEqual(format);
  });

  test("a name that does not fit its values is asked, not trusted", () => {
    const guess = recognisePosColumns("Receipt,Date,Item,Qty,Price\nR1,not a date,Flour,1,3.00\n");
    expect(guess.questions.map((q) => q.field)).toEqual(["sold_at"]);
  });

  test("dates that could be either order are asked, day first preselected; month first is understood", () => {
    const either = recognisePosColumns("Receipt,Date,Item,Qty,Price\nR1,02/11/2026 10:00,Flour,1,3.00\n");
    expect(either.questions).toEqual([{ field: "dates", guess: "dmy", options: [{ value: "dmy", samples: ["02/11/2026 10:00"] }, { value: "mdy", samples: ["02/11/2026 10:00"] }] }]);
    expect(answerColumns(either, { dates: "mdy" }).dates).toBe("mdy");
    const us = recognisePosColumns("Receipt,Date,Item,Qty,Price\nR1,11/25/2026 10:00,Flour,1,3.00\n");
    expect([us.questions, us.format.dates]).toEqual([[], "mdy"]);
  });

  test("a line total, and a separate time column, are recognised; an answer that is not one of the options is refused", () => {
    const guess = recognisePosColumns("No Resit,Tarikh,Masa,Produk,Kuantiti,Jumlah\nR1,25/12/2026,09:15,Flour,2,7.00\n");
    expect(guess.questions).toEqual([]);
    expect(guess.format).toEqual({ columns: { receipt_id: "No Resit", sold_at: "Tarikh", time: "Masa", product: "Produk", quantity: "Kuantiti", line_total: "Jumlah" }, dates: "dmy" });
    expect(() => answerColumns(recognisePosColumns(RENAMED), { receipt_id: "Nope" })).toThrow(/Pick one of the columns/);
    expect(() => answerColumns(recognisePosColumns(RENAMED), {})).toThrow(/receipt number/);
  });

  test("Chinese column names", () => {
    const guess = recognisePosColumns("单号,日期,商品,数量,单价\nA1,2026-12-02 09:15,面粉,1,3.00\n");
    expect([guess.questions, guess.format.columns]).toEqual([[], { receipt_id: "单号", sold_at: "日期", product: "商品", quantity: "数量", unit_price: "单价" }]);
  });
});
