// Ticket real-shop/09, criterion 2: the upload link posts a CSV and reads nothing else; a revoked link is
// refused; Undo restores the previous state. Plus the spec's limits (4 MB, 10 uploads an hour).
import { describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF } from "../../db/index.js";
import { salesFor } from "../../sales/index.js";
import { MAX_UPLOAD_BYTES, uploadLinksFor } from "../index.js";

const HEAD = "receipt_id,sold_at,product,quantity,unit_price\n";
const CSV = `${HEAD}R1,2026-12-06T10:00:00+08:00,Glaze,1,6.00\nR2,2026-12-06T11:00:00+08:00,Glaze,-1,6.00\nR2,2026-12-06T11:00:00+08:00,Tart mould,2,7.90\n`;

async function shop(start = "2026-12-06T21:00:00+08:00") {
  const db = await openDb();
  let now = start;
  const links = uploadLinksFor(db.as(OWNER), { now: () => now });
  return { db, links, setNow: (at: string) => (now = at) };
}

describe("the upload-only link", () => {
  test("posts a CSV and answers only how many lines arrived; a wrong token gets nothing", async () => {
    const { db, links } = await shop();
    const { token } = await links.make("POS computer");
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(await links.check(token)).toBe(true);
    expect(await links.check(token.slice(0, -1) + (token.endsWith("A") ? "B" : "A"))).toBe(false);
    const answer = await links.upload(token, CSV);
    expect(answer).toEqual({ ok: true, lines: 3, newReceipts: 2, salesTo: "2026-12-06", refunds: 1, newProducts: 2, skipped: 0 });
    // Only the hash is kept.
    expect(JSON.stringify(await db.as(OWNER).query(`select * from upload_links`))).not.toContain(token);
    expect(await links.upload("not-a-token", CSV)).toEqual({ ok: false, reason: expect.stringMatching(/does not work/) });
  });

  test("a revoked link is refused and imports nothing", async () => {
    const { db, links } = await shop();
    const { id, token } = await links.make("POS computer");
    await links.revoke(id);
    expect(await links.check(token)).toBe(false);
    expect(await links.upload(token, CSV)).toEqual({ ok: false, reason: expect.stringMatching(/does not work/) });
    expect(await db.as(OWNER).query(`select 1 from sales_receipts`)).toEqual([]);
    expect((await links.list())[0]).toMatchObject({ id, revokedAt: "2026-12-06T13:00:00.000Z" });
  });

  test("Undo of an upload restores the previous state", async () => {
    const { db, links } = await shop();
    const { token } = await links.make("POS computer");
    const before = await db.as(OWNER).query(`select (select count(*) from sales_lines) as l, (select count(*) from products) as p, (select count(*) from sales_receipts) as r`);
    await links.upload(token, CSV);
    const sales = salesFor(db.as(OWNER), { retail: true });
    const [listed] = await sales.imports("2026-12-06T00:00:00+08:00");
    expect(listed).toMatchObject({ source: "upload_link", lines: 3 });
    await sales.undoImport(listed!.id, "2026-12-06T21:30:00+08:00");
    expect(await db.as(OWNER).query(`select (select count(*) from sales_lines) as l, (select count(*) from products) as p, (select count(*) from sales_receipts) as r`)).toEqual(before);
  });

  test("at most 4 MB a file and 10 uploads an hour", async () => {
    const { links, setNow } = await shop();
    const { token } = await links.make("POS computer");
    const big = HEAD + "R1,2026-12-06T10:00:00+08:00,Glaze,1,6.00\n".repeat(Math.ceil(MAX_UPLOAD_BYTES / 40));
    expect(await links.upload(token, big)).toEqual({ ok: false, reason: expect.stringMatching(/over 4 MB/) });
    for (let i = 0; i < 9; i++) expect((await links.upload(token, CSV)).ok).toBe(true);
    expect(await links.upload(token, CSV)).toEqual({ ok: false, reason: expect.stringMatching(/10 uploads an hour/) });
    setNow("2026-12-06T22:00:01+08:00");
    expect((await links.upload(token, CSV)).ok).toBe(true);
  });

  test("only the Owner makes, lists and revokes links", async () => {
    const db = await openDb();
    const staff = uploadLinksFor(db.as(STAFF), { now: () => "2026-12-06T21:00:00+08:00" });
    await expect(staff.make("POS")).rejects.toThrow(/Owner/);
    await expect(staff.list()).rejects.toThrow(/Owner/);
    await expect(db.as(STAFF).query(`select * from upload_links`)).rejects.toThrow(/permission denied/);
  });
});
