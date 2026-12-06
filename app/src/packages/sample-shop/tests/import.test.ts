// Ticket 17, criterion 2, and ticket 09's ground-truth checks: the whole sample shop imports through the
// POS import with nothing skipped (decimal kg lines, refunds and voids included), and what is stored
// matches the ground truth: weighed lines keep their receipts, refunds net out against the original sale,
// voids net to zero, trade receipts are kept apart.
import { beforeAll, describe, expect, test } from "vitest";
import { openDb, OWNER, type Db } from "../../db/index.js";
import { salesFor } from "../../sales/index.js";
import { DEFAULT_SEED, generateSampleShop } from "../index.js";
import { loadSampleShop, type LoadResult } from "../load.js";

const shop = generateSampleShop({ seed: DEFAULT_SEED });
const truth = (id: string) => (JSON.parse(shop.files["ground-truth.json"]!).items as { id: string; planted: any; observed: any }[]).find((i) => i.id === id)!;
const rowsOf = (file: string) => shop.files[file]!.split("\n").slice(1).filter((l) => l.trim() !== "");

describe("the whole sample shop imports with nothing skipped", { timeout: 120_000 }, () => {
  let db: Db;
  let results: LoadResult;
  beforeAll(async () => {
    db = await openDb();
    results = await loadSampleShop(db, shop);
  }, 300_000);

  test("no known skips are left: every file imports every row", () => {
    expect(shop.knownSkips).toEqual([]);
    expect(shop.files["known-skips.csv"]!.trim().split("\n")).toHaveLength(1);
    expect(results.map((r) => r.file)).toEqual(shop.receiptParts);
    for (const { file, result } of results) {
      const rows = rowsOf(file);
      expect(result.skipped).toEqual([]);
      expect(result.unknownProducts).toEqual([]);
      expect(result.duplicates).toBe(0);
      // A void is two rows (+1, -1) that cancel: neither is stored.
      expect(result.lines).toBe(rows.length - 2 * result.voids);
      expect(result.receipts).toBe(new Set(rows.map((l) => l.split(",")[0])).size);
    }
    const totals = results.reduce((t, { result }) => ({ voids: t.voids + result.voids, refunds: t.refunds + result.refunds, decimals: t.decimals + result.decimalLines }), { voids: 0, refunds: 0, decimals: 0 });
    expect(totals.voids).toBe(truth("import.refunds-and-voids").observed.receiptsWithAVoid);
    expect(totals.refunds).toBe(truth("import.refunds-and-voids").observed.refundReceipts);
    expect(totals.decimals).toBe(truth("import.decimal-lines").observed.lines);
  });

  test("import.decimal-lines: every weighed line is stored with its decimal quantity, and its receipt is not hidden", async () => {
    const o = db.as(OWNER);
    const [{ n, receipts }] = (await o.query<{ n: number; receipts: number }>(
      `select count(*)::int as n, count(distinct receipt_id)::int as receipts from sales_lines where quantity <> trunc(quantity)`,
    )) as [{ n: number; receipts: number }];
    expect(n).toBe(truth("import.decimal-lines").observed.lines);
    // Each of those receipts is a whole receipt: every row the file has for it was stored.
    const weighed = new Set(truth("import.decimal-lines").planted.items.map((i: { product: string }) => i.product));
    const [{ wrong }] = (await o.query<{ wrong: number }>(
      `select count(*)::int as wrong from sales_lines l join products p on p.id = l.product_id
       where l.quantity <> trunc(l.quantity) and not (p.name = any($1::text[]))`, [[...weighed]],
    )) as [{ wrong: number }];
    expect(wrong).toBe(0);
    expect(receipts).toBeGreaterThan(0);
    const all = rowsOf(shop.receiptParts[0]!).filter((l) => /,\d+\.\d+,[\d.]+,/.test(l));
    const sample = all[0]!.split(",");
    const view = await salesFor(o, { retail: true }).receipts({ from: sample[1]!.slice(0, 10), to: sample[1]!.slice(0, 10) });
    const stored = view.find((r) => r.id === sample[0]);
    expect(stored?.lines).toContainEqual({ product: sample[2], quantity: Number(sample[3]) });
  });

  test("import.refunds-and-voids: refunds net out against the original sale, voids net to zero", async () => {
    const o = db.as(OWNER);
    const planted: { receipt: string; refundOf: string; sku: string; quantity: number }[] = truth("import.refunds-and-voids").planted.refunds;
    expect(planted.length).toBeGreaterThan(50);
    const refunds = await o.query<{ refund: string; original: string | null; quantity: number }>(
      `select r.pos_receipt_id as refund, o.pos_receipt_id as original, l.quantity
       from sales_lines l join sales_receipts r on r.id = l.receipt_id left join sales_receipts o on o.id = l.refund_of_receipt_id
       where l.quantity < 0 order by 1`,
    );
    // Every negative line left after voids is a planted refund, linked to the right original receipt.
    expect(refunds.map((r) => [r.refund, r.original, r.quantity]).sort()).toEqual(planted.map((p) => [p.receipt, p.refundOf, p.quantity]).sort());
    // The basket view takes the refunded product off its original receipt when all of it came back.
    const sales = salesFor(o, { retail: true });
    const productOf = new Map(shop.files["catalogue.csv"]!.split("\n").slice(1).filter(Boolean).map((l) => [l.split(",")[0]!, l.split(",")[1]!]));
    const dayOf = (id: string) => `20${id.slice(4, 6)}-${id.slice(6, 8)}-${id.slice(8, 10)}`;
    let fullyRefunded = 0;
    const byReceipt = new Map<string, string[]>();
    for (const l of shop.receiptParts.flatMap(rowsOf)) {
      const id = l.slice(0, l.indexOf(","));
      byReceipt.set(id, [...(byReceipt.get(id) ?? []), l]);
    }
    for (const p of planted) {
      const product = productOf.get(p.sku)!;
      const original = (await sales.receipts({ from: dayOf(p.refundOf), to: dayOf(p.refundOf) })).find((r) => r.id === p.refundOf) ?? { lines: [] };
      const rows = (byReceipt.get(p.refundOf) ?? []).filter((l) => l.split(",")[2] === product);
      const bought = rows.reduce((n, l) => n + Number(l.split(",")[3]), 0);
      const left = Math.round((bought + p.quantity) * 1000) / 1000;
      const shown = original.lines.filter((l) => l.product === product).reduce((n, l) => n + l.quantity, 0);
      expect([p.receipt, shown]).toEqual([p.receipt, left > 0 ? left : 0]);
      if (left <= 0) fullyRefunded++;
    }
    expect(fullyRefunded).toBeGreaterThan(0);
    // No refund receipt is a basket: a receipt that only gives goods back has no lines in the view.
    const refundDay = refunds[0]!.refund;
    const d = `20${refundDay.slice(4, 6)}-${refundDay.slice(6, 8)}-${refundDay.slice(8, 10)}`;
    expect((await sales.receipts({ from: d, to: d })).some((r) => r.id === refundDay)).toBe(false);
    // Voids net to zero: no stored line is a void (-1 of something on a receipt that also sold it).
    const [{ voidsLeft }] = (await o.query<{ voidsLeft: number }>(
      `select count(*)::int as "voidsLeft" from sales_lines l where l.quantity < 0 and l.refund_of_receipt_id is null`,
    )) as [{ voidsLeft: number }];
    expect(voidsLeft).toBe(0);
  }, 120_000);

  test("import.trade-receipts: marked and unmarked (more than 15 lines) trade receipts are kept apart", async () => {
    const t = truth("import.trade-receipts").observed;
    const stored = await db.as(OWNER).query<{ id: string; trade: string }>(`select pos_receipt_id as id, trade from sales_receipts where trade is not null`);
    expect(stored.map((r) => r.id).sort()).toEqual([...t.tradeReceiptIds].sort());
    expect(stored.filter((r) => r.trade === "marked")).toHaveLength(t.flagged);
    expect(stored.filter((r) => r.trade === "lines")).toHaveLength(t.unflagged);
    const day = (id: string) => `20${id.slice(4, 6)}-${id.slice(6, 8)}-${id.slice(8, 10)}`;
    const one = t.tradeReceiptIds[0] as string;
    const view = await salesFor(db.as(OWNER), { retail: true }).receipts({ from: day(one), to: day(one) });
    expect(view.find((r) => r.id === one)?.trade).toBe(true);
    expect(view.filter((r) => r.id !== one && !t.tradeReceiptIds.includes(r.id)).every((r) => r.trade === false)).toBe(true);
  });
});

describe("other layouts and the sample-data guard", () => {
  test("the foreign-layout copy (number on the first row, dd/mm/yyyy, RM line totals) imports every receipt with its format", async () => {
    const db = await openDb();
    const [first] = await loadSampleShop(db, shop, { layout: "foreign", parts: 1 });
    const ownRows = shop.receiptParts.flatMap((p) => rowsOf(p));
    const foreignRows = rowsOf(shop.foreignParts[0]!);
    const ids = new Set(ownRows.slice(0, foreignRows.length).map((l) => l.split(",")[0]!));
    expect(first!.result.unknownProducts).toEqual([]);
    expect(first!.result.skipped).toEqual([]);
    expect(first!.result.receipts).toBe(ids.size);
  }, 240_000);

  test("sample data is never mixed into a shop's own data: a database with other products is refused", async () => {
    const db = await openDb();
    await db.as(OWNER).query(`insert into products (name, category, price) values ('Real Flour 1 kg', 'Flour', 5)`);
    await expect(loadSampleShop(db, shop)).rejects.toThrow(/never mixed/);
    expect(await db.as(OWNER).query(`select 1 from sales_receipts`)).toEqual([]);
  });
});
