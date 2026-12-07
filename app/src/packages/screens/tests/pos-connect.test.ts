// Connecting the shop's Loyverse (design pic/stockvia-shop-8-pos-connect.png, screens 37–43), at the shop
// store's seam with an in-memory Loyverse: the key is checked and kept sealed, the first pull is previewed
// before anything is saved, sales come in once (never twice), a receipt cancelled in Loyverse after it came in
// is taken out again, refunds put stock back, and trouble reaches the Owner (Trying again → Access removed).
import { describe, expect, it } from "vitest";
import { memoryPosFeed } from "../../connections/memory.js";
import type { PosReceipt } from "../../connections/index.js";
import { openDb, OWNER } from "../../db/index.js";
import { salesFor } from "../../sales/index.js";
import { openShopStore } from "../shop.js";

const SECRET = "pos-key-secret-for-tests-0123456789abcdef";
let clock = new Date("2026-12-07T01:57:00Z");

const sale = (id: string, at: string, lines: [string, number, number][], over: Partial<PosReceipt> = {}): PosReceipt => ({
  receiptId: id, kind: "sale", refundOf: null, cancelled: false, soldAt: at, updatedAt: new Date(Date.parse(at)).toISOString(), storeId: "store-1",
  lines: lines.map(([product, quantity, unitPrice]) => ({ product, sku: null, quantity, unitPrice, lineTotal: quantity * unitPrice })),
  ...over,
});

async function shop(stores?: { id: string; name: string }[]) {
  clock = new Date("2026-12-07T01:57:00Z");
  const db = await openDb();
  const pos = memoryPosFeed(stores ? { stores } : {});
  const store = await openShopStore({
    db, now: () => clock, posFeed: pos.feedFor,
    env: { STOCKVIA_SHOP_NAME: "Bakeware Corner", POS_KEY_SECRET: SECRET, STOCKVIA_SHOP_URL: "https://shop.example" },
  });
  const sold = async () => (await salesFor(db.as(OWNER), { retail: true }).receipts({ from: "2026-11-01", to: "2026-12-31" }))
    .map((r) => [r.id, r.lines.map((l) => [l.product, l.quantity])]);
  return { db, pos, store, sold };
}

describe("connecting Loyverse with a key", () => {
  it("a key Loyverse refuses is not kept", async () => {
    const { store } = await shop();
    await expect(store.pos().connect({ key: "wrong-key" })).rejects.toThrow(/did not accept this key/);
    expect(await store.pos().status()).toBeNull();
  });

  it("an account with two stores asks which one is this shop", async () => {
    const { pos, store } = await shop([{ id: "store-1", name: "Bakeware Corner SS2" }, { id: "store-2", name: "Bakeware Corner Kepong" }]);
    expect(await store.pos().connect({ key: pos.key })).toEqual({ kind: "stores", stores: [{ id: "store-1", name: "Bakeware Corner SS2" }, { id: "store-2", name: "Bakeware Corner Kepong" }] });
    expect(await store.pos().status()).toBeNull();
    expect(await store.pos().connect({ key: pos.key, storeId: "store-2" })).toMatchObject({ kind: "connected", store: "Bakeware Corner Kepong" });
  });

  it("keeps the key sealed, shows only its last 4 characters, and previews the first pull before saving anything", async () => {
    const { db, pos, store, sold } = await shop();
    pos.state.receipts.push(
      sale("1-1001", "2026-11-20T10:00:00+08:00", [["Butter 250 g", 2, 9], ["Piping bag Large", 1, 4]]),
      sale("1-1002", "2026-12-06T15:00:00+08:00", [["Butter 250 g", 1, 9]]),
      { ...sale("1-1003", "2026-12-06T16:00:00+08:00", [["Butter 250 g", -1, 9]]), kind: "refund", refundOf: "1-1001" },
      sale("1-1004", "2026-12-06T17:00:00+08:00", [["Butter 250 g", 3, 9]], { cancelled: true }),
      sale("1-1005", "2026-12-07T09:30:00+08:00", [], { customAmounts: 1 }),
    );
    expect(await store.pos().connect({ key: pos.key })).toMatchObject({ kind: "connected", store: "Bakeware Corner SS2" });
    const [row] = await db.as(OWNER).query<{ sealed: string }>(`select sealed_key as sealed from pos_connections`);
    expect(row!.sealed).not.toContain(pos.key);
    expect(await store.pos().status()).toMatchObject({ provider: "loyverse", store: "Bakeware Corner SS2", keyEnds: pos.key.slice(-4), imported: false });

    const preview = await store.pos().preview();
    expect(preview).toMatchObject({
      receipts: 3, lines: 4, refunds: 1, cancelled: 1, customAmounts: 1, duplicates: 0, newProducts: 2,
      covers: { from: "2026-11-20", to: "2026-12-06" }, firstSale: "2026-11-20T10:00:00+08:00",
    });
    expect(await sold()).toEqual([]);
  });

  it("imports once, adds one sale notification, and later checks bring each sale in once", async () => {
    const { pos, store, sold } = await shop();
    pos.state.receipts.push(sale("1-1001", "2026-12-06T10:00:00+08:00", [["Butter 250 g", 2, 9]]));
    await store.pos().connect({ key: pos.key });
    const first = await store.pos().importFirst({ switchFromSample: false });
    expect(first).toMatchObject({ receipts: 1, lines: 1 });
    const [hook] = [...pos.state.notifications.values()].map((u) => new URL(u));
    expect(`${hook!.origin}${hook!.pathname}`).toBe("https://shop.example/api/hooks/loyverse");
    expect(hook!.searchParams.get("t")).toMatch(/^[\w-]{32}$/);

    clock = new Date("2026-12-07T02:10:00Z");
    pos.state.receipts.push(sale("1-1002", "2026-12-07T10:07:14+08:00", [["Butter 250 g", 1, 9]], { updatedAt: "2026-12-07T02:07:14.000Z" }));
    expect(await store.pos().sync()).toMatchObject({ ok: true, receipts: 1 });
    // The next check overlaps the last one: nothing is counted twice.
    clock = new Date("2026-12-07T03:00:00Z");
    expect(await store.pos().sync()).toMatchObject({ ok: true, receipts: 0 });
    expect(await sold()).toEqual([["1-1001", [["Butter 250 g", 2]]], ["1-1002", [["Butter 250 g", 1]]]]);
    expect(await store.pos().status()).toMatchObject({
      imported: true, state: "connected", lastSaleAt: "2026-12-07T10:07:14+08:00", sinceFirst: { receipts: 1, refunds: 0 },
      // The one-sale check (design 39): what was rung up, and when it came in.
      lastReceipt: { receiptId: "1-1002", soldAt: "2026-12-07T10:07:14+08:00", arrivedAt: "2026-12-07T10:10:00+08:00", lines: [{ product: "Butter 250 g", quantity: 1 }] },
    });
  });

  it("a receipt cancelled in Loyverse after it came in is taken out again", async () => {
    const { pos, store, sold } = await shop();
    pos.state.receipts.push(sale("1-1001", "2026-12-06T10:00:00+08:00", [["Butter 250 g", 2, 9]]));
    await store.pos().connect({ key: pos.key });
    await store.pos().importFirst({ switchFromSample: false });
    clock = new Date("2026-12-07T02:10:00Z");
    pos.state.receipts.push(sale("1-1002", "2026-12-07T10:07:14+08:00", [["Butter 250 g", 1, 9]], { updatedAt: "2026-12-07T02:07:14.000Z" }));
    await store.pos().sync();
    pos.state.receipts[1] = { ...pos.state.receipts[1]!, cancelled: true, updatedAt: "2026-12-07T02:08:03.000Z" };
    clock = new Date("2026-12-07T02:20:00Z");
    expect(await store.pos().sync()).toMatchObject({ ok: true, cancelled: 1 });
    expect(await sold()).toEqual([["1-1001", [["Butter 250 g", 2]]]]);
  });

  it("a sale notification is only a hint: the receipts are fetched again from Loyverse", async () => {
    const { pos, store, sold } = await shop();
    await store.pos().connect({ key: pos.key });
    await store.pos().importFirst({ switchFromSample: false });
    pos.state.receipts.push(sale("1-1002", "2026-12-07T10:07:14+08:00", [["Butter 250 g", 1, 9]]));
    const forged = { type: "receipts.update", receipts: [{ receipt_number: "1-1002", line_items: [{ item_name: "Butter 250 g", quantity: 500 }] }, { receipt_number: "9-9999" }] };
    expect(await store.pos().notified(JSON.stringify(forged))).toMatchObject({ ok: true, receipts: 1 });
    expect(pos.state.calls.at(-1)).toEqual({ method: "receiptsByNumber", args: [["1-1002", "9-9999"]] });
    expect(await sold()).toEqual([["1-1002", [["Butter 250 g", 1]]]]);
  });

  it("a sale notification does not move where the hourly check starts: a sale and a cancel without one still come in (review r2 #1)", async () => {
    const { pos, store, sold } = await shop();
    await store.pos().connect({ key: pos.key });
    await store.pos().importFirst({ switchFromSample: false });
    // 10:07 a test sale comes in at a check; 10:08 it is cancelled and 10:30 another sale is rung up, neither notified.
    clock = new Date("2026-12-07T02:10:00Z");
    pos.state.receipts.push(sale("1-T", "2026-12-07T10:07:14+08:00", [["Butter 250 g", 1, 9]], { updatedAt: "2026-12-07T02:07:14.000Z" }));
    await store.pos().sync();
    pos.state.receipts[0] = { ...pos.state.receipts[0]!, cancelled: true, updatedAt: "2026-12-07T02:08:03.000Z" };
    pos.state.receipts.push(sale("1-A", "2026-12-07T10:30:00+08:00", [["Butter 250 g", 2, 9]], { updatedAt: "2026-12-07T02:30:00.000Z" }));
    // 10:50 a sale that is notified.
    clock = new Date("2026-12-07T02:50:30Z");
    pos.state.receipts.push(sale("1-B", "2026-12-07T10:50:00+08:00", [["Butter 250 g", 3, 9]], { updatedAt: "2026-12-07T02:50:00.000Z" }));
    expect(await store.pos().notified(JSON.stringify({ receipts: [{ receipt_number: "1-B" }] }))).toMatchObject({ ok: true, receipts: 1 });
    clock = new Date("2026-12-07T03:00:00Z");
    await store.pos().sync();
    expect(await sold()).toEqual([["1-A", [["Butter 250 g", 2]]], ["1-B", [["Butter 250 g", 3]]]]);
  });

  it("Undo after 24 hours is refused and takes nothing out (review r2 #2)", async () => {
    const { pos, store, sold } = await shop();
    pos.state.receipts.push(sale("1-1001", "2026-12-06T10:00:00+08:00", [["Butter 250 g", 2, 9]]));
    await store.pos().connect({ key: pos.key });
    await store.pos().importFirst({ switchFromSample: false });
    clock = new Date("2026-12-08T01:00:00Z");
    pos.state.receipts.push(sale("1-2001", "2026-12-08T08:55:00+08:00", [["Butter 250 g", 1, 9]], { updatedAt: "2026-12-08T00:55:00.000Z" }));
    await store.pos().sync();
    clock = new Date("2026-12-08T02:30:00Z");
    await expect(store.pos().undo()).rejects.toThrow(/24 hours/);
    expect((await sold()).map(([id]) => id)).toEqual(["1-1001", "1-2001"]);
    expect(await store.pos().status()).toMatchObject({ state: "connected" });
  });

  it("a key that can no longer be opened (POS_KEY_SECRET changed) is Key stopped working, on the bell (review r2 #3)", async () => {
    const { db, pos, store } = await shop();
    await store.pos().connect({ key: pos.key });
    await store.pos().importFirst({ switchFromSample: false });
    const moved = await openShopStore({ db, now: () => clock, posFeed: pos.feedFor, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner", POS_KEY_SECRET: "another-secret-another-secret-another-secret", STOCKVIA_SHOP_URL: "https://shop.example" } });
    expect(await moved.pos().sync()).toMatchObject({ ok: false, state: "refused" });
    expect(await moved.pos().status()).toMatchObject({ state: "refused", ownerTold: true });
    expect((await moved.owner().workspace.bell()).filter((a) => a.kind === "pos")).toHaveLength(1);
    const short = await openShopStore({ db, now: () => clock, posFeed: pos.feedFor, env: { STOCKVIA_SHOP_NAME: "Bakeware Corner", POS_KEY_SECRET: "short", STOCKVIA_SHOP_URL: "https://shop.example" } });
    expect(await short.pos().sync()).toMatchObject({ ok: false, state: "refused" });
  });

  it("the one-sale check shows the newest sale, not a refund (review r2 #5)", async () => {
    const { pos, store } = await shop();
    pos.state.receipts.push(sale("1-1001", "2026-12-06T10:00:00+08:00", [["Butter 250 g", 2, 9]]));
    await store.pos().connect({ key: pos.key });
    await store.pos().importFirst({ switchFromSample: false });
    clock = new Date("2026-12-07T02:10:00Z");
    pos.state.receipts.push({ ...sale("1-1002", "2026-12-07T10:07:14+08:00", [["Butter 250 g", -1, 9]], { updatedAt: "2026-12-07T02:07:14.000Z" }), kind: "refund", refundOf: "1-1001" });
    await store.pos().sync();
    expect(await store.pos().status()).toMatchObject({ lastReceipt: { receiptId: "1-1001", lines: [{ product: "Butter 250 g", quantity: 2 }] } });
  });

  it("two first imports at once (phone and computer): one imports, the other is refused; Undo still takes it all back (code review r1 I-4)", async () => {
    const { pos, store, sold } = await shop();
    pos.state.receipts.push(sale("1-1001", "2026-12-06T10:00:00+08:00", [["Butter 250 g", 2, 9]]), sale("1-1002", "2026-12-06T11:00:00+08:00", [["Butter 250 g", 1, 9]]));
    await store.pos().connect({ key: pos.key });
    const both = await Promise.allSettled([store.pos().importFirst({ switchFromSample: false }), store.pos().importFirst({ switchFromSample: false })]);
    expect(both.map((r) => r.status).sort()).toEqual(["fulfilled", "rejected"]);
    expect(pos.state.notifications.size).toBe(1);
    expect(await sold()).toHaveLength(2);
    await store.pos().undo();
    expect(await sold()).toEqual([]);
    expect(pos.state.notifications.size).toBe(0);
  });

  it("an empty first pull still sets where the next check starts: not the whole history every hour (code review r1 N-8)", async () => {
    const { pos, store } = await shop();
    await store.pos().connect({ key: pos.key });
    await store.pos().importFirst({ switchFromSample: false });
    clock = new Date("2026-12-07T03:00:00Z");
    await store.pos().sync();
    const asks = pos.state.calls.filter((c) => c.method === "receipts").map((c) => (c.args[0] as { updatedSince: string | null }).updatedSince);
    expect(asks.at(-1)).not.toBeNull();
  });

  it("an account with no store is not connected (review r2 #8)", async () => {
    const { pos, store } = await shop([]);
    await expect(store.pos().connect({ key: pos.key })).rejects.toThrow(/no store/);
    expect(await store.pos().status()).toBeNull();
  });

  it("Loyverse not answering is Trying again, and reaches the bell only after 3 hours", async () => {
    const { pos, store } = await shop();
    await store.pos().connect({ key: pos.key });
    await store.pos().importFirst({ switchFromSample: false });
    pos.state.answer = { kind: "failed", reason: "Loyverse did not answer within 10 s" };
    clock = new Date("2026-12-07T03:00:00Z");
    expect(await store.pos().sync()).toMatchObject({ ok: false });
    expect(await store.pos().status()).toMatchObject({ state: "retrying", failingSince: "2026-12-07T11:00:00+08:00" });
    expect((await store.owner().workspace.bell()).filter((a) => a.kind === "pos")).toEqual([]);
    clock = new Date("2026-12-07T06:10:00Z");
    await store.pos().sync();
    expect((await store.owner().workspace.bell()).filter((a) => a.kind === "pos")).toMatchObject([{ subject: "Loyverse", href: "/owner/workspace?view=connections" }]);
    // Back again: the state clears and the sales since come in.
    pos.state.answer = null;
    clock = new Date("2026-12-07T06:20:00Z");
    expect(await store.pos().sync()).toMatchObject({ ok: true });
    expect(await store.pos().status()).toMatchObject({ state: "connected", failingSince: null });
    expect((await store.owner().workspace.bell()).filter((a) => a.kind === "pos")).toEqual([]);
  });

  it("refused twice is Access removed, on the bell at once", async () => {
    const { pos, store } = await shop();
    await store.pos().connect({ key: pos.key });
    await store.pos().importFirst({ switchFromSample: false });
    pos.state.answer = { kind: "refused", reason: "Loyverse refused the key" };
    await store.pos().sync();
    expect(await store.pos().status()).toMatchObject({ state: "retrying" });
    clock = new Date("2026-12-07T02:10:00Z");
    await store.pos().sync();
    expect(await store.pos().status()).toMatchObject({ state: "refused" });
    expect((await store.owner().workspace.bell()).filter((a) => a.kind === "pos")).toHaveLength(1);
  });

  it("after Access removed, a new key that works brings it back (same store), and a refused one changes nothing", async () => {
    const { pos, store } = await shop();
    await store.pos().connect({ key: pos.key });
    await store.pos().importFirst({ switchFromSample: false });
    pos.state.answer = { kind: "refused", reason: "Loyverse refused the key" };
    await store.pos().sync();
    await store.pos().sync();
    await expect(store.pos().replaceKey("another-wrong-key")).rejects.toThrow(/did not accept this key/);
    expect(await store.pos().status()).toMatchObject({ state: "refused" });
    pos.state.answer = null;
    clock = new Date("2026-12-07T03:00:00Z");
    pos.state.receipts.push(sale("1-1009", "2026-12-07T10:30:00+08:00", [["Butter 250 g", 1, 9]], { updatedAt: "2026-12-07T02:30:00.000Z" }));
    expect(await store.pos().replaceKey(pos.key)).toMatchObject({ ok: true, receipts: 1 });
    expect(await store.pos().status()).toMatchObject({ state: "connected", keyEnds: pos.key.slice(-4), ownerTold: false });
    expect((await store.owner().workspace.bell()).filter((a) => a.kind === "pos")).toEqual([]);
  });

  it("disconnecting removes the notification and the key; the sales stay", async () => {
    const { db, pos, store, sold } = await shop();
    pos.state.receipts.push(sale("1-1001", "2026-12-06T10:00:00+08:00", [["Butter 250 g", 2, 9]]));
    await store.pos().connect({ key: pos.key });
    await store.pos().importFirst({ switchFromSample: false });
    await store.pos().disconnect();
    expect(pos.state.notifications.size).toBe(0);
    expect(await store.pos().status()).toBeNull();
    expect(await db.as(OWNER).query(`select 1 from pos_connections where sealed_key is not null`)).toEqual([]);
    expect(await sold()).toHaveLength(1);
  });

  it("Undo takes back the first import and what came in since, and disconnects", async () => {
    const { pos, store, sold } = await shop();
    pos.state.receipts.push(sale("1-1001", "2026-12-06T10:00:00+08:00", [["Butter 250 g", 2, 9]]));
    await store.pos().connect({ key: pos.key });
    await store.pos().importFirst({ switchFromSample: false });
    clock = new Date("2026-12-07T02:10:00Z");
    pos.state.receipts.push(sale("1-1002", "2026-12-07T10:07:14+08:00", [["Butter 250 g", 1, 9]], { updatedAt: "2026-12-07T02:07:14.000Z" }));
    await store.pos().sync();
    await store.pos().undo();
    expect(await sold()).toEqual([]);
    expect(await store.pos().status()).toBeNull();
    expect(pos.state.notifications.size).toBe(0);
  });
});
