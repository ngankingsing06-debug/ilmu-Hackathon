// Ticket real-shop/10, criterion 2 and the `web_sets` table: the set price never saves more than the cap
// (item total less the discount, rounded UP to the next 10 sen); publishing keeps the evidence and the POS
// key; unpublishing keeps history; Owner only.
import { describe, expect, test } from "vitest";
import { openDb, OWNER, STAFF } from "../../db/index.js";
import { setPrice, webSetsFor, type PublishSet } from "../index.js";

describe("the set price", () => {
  test("spec example: RM 31.80 at 5% → RM 30.30, saving RM 1.50 (RM 1.59 would be the full 5%)", () => {
    expect(setPrice({ prices: [24.9, 6.9], discountPercent: 5 })).toEqual({ total: 31.8, price: 30.3, saving: 1.5 });
  });

  test("no discount: the items' total, not rounded", () => {
    expect(setPrice({ prices: [10.05, 2.0], discountPercent: 0 })).toEqual({ total: 12.05, price: 12.05, saving: 0 });
  });

  test("for every total from RM 0.10 to RM 300.00 and every discount up to 10%, the saving never exceeds it, the price is in 10 sen and is the lowest such price", () => {
    for (let sen = 10; sen <= 30_000; sen += 7) {
      for (const discount of [0.5, 1, 2.5, 3, 5, 7.5, 10]) {
        const total = sen / 100;
        const { price, saving } = setPrice({ prices: [total], discountPercent: discount });
        const priceSen = Math.round(price * 100), savingSen = Math.round(saving * 100);
        expect(priceSen + savingSen).toBe(sen);
        // Within the discount: saving ≤ total × discount (compared in sen × 100 to stay in integers).
        expect(savingSen * 100).toBeLessThanOrEqual(sen * discount);
        if (priceSen !== sen) {
          expect(priceSen % 10).toBe(0);
          // 10 sen less would take off more than the discount allows.
          expect((savingSen + 10) * 100).toBeGreaterThan(sen * discount);
        }
      }
    }
  });
});

const evidence = { both: 41, withFrom: 68, withTo: 820, receipts: 4100, confidence: 41 / 68, baseRate: 0.2, wilsonLow: 0.48, lift: 3, p: 1e-9, weeks: 12 };
const set = (over: Partial<PublishSet> = {}): PublishSet => ({
  a: "8in tin", b: "8in board", discountPercent: 5, posKey: "TIN-BOARD", evidence,
  evidenceText: "6 in 10 receipts with this tin also have the board; across the shop, 2 in 10 do.", at: "2026-12-07T10:00:00+08:00", ...over,
});

async function shop() {
  const db = await openDb();
  await db.as(OWNER).query(`insert into products (name, category, price) values ('8in tin', 'Tins', 24.90), ('8in board', 'Boards', 6.90), ('Nozzle', 'Tools', 12.00)`);
  return { db, sets: webSetsFor(db.as(OWNER)) };
}

describe("web_sets", () => {
  test("publishing computes the price from the catalogue, keeps the evidence and the POS key, and shows in the published view", async () => {
    const { db, sets } = await shop();
    const published = await sets.publish(set());
    expect(published).toMatchObject({ a: "8in tin", b: "8in board", itemsTotal: 31.8, price: 30.3, saving: 1.5, discountPercent: 5, capPercent: 5, posKey: "TIN-BOARD", publishedBy: "Owner", unpublishedAt: null });
    expect(published.evidence).toEqual(evidence);
    expect(await sets.live()).toHaveLength(1);
    const view = await db.as(OWNER).query(`select item_a, item_b, price, saving, at_counter, evidence_text from web_sets_published`);
    expect(view).toEqual([{ item_a: "8in tin", item_b: "8in board", price: 30.3, saving: 1.5, at_counter: true, evidence_text: set().evidenceText }]);
  });

  test("a discount above the Owner's cap is refused, in code and in the table; a lower cap is kept per set", async () => {
    const { db, sets } = await shop();
    await expect(sets.publish(set({ discountPercent: 6 }))).rejects.toThrow(/limit/);
    await expect(db.as(OWNER).query(
      `insert into web_sets (item_a, item_b, discount_percent, cap_percent, items_total, price, evidence, evidence_text, published_by, published_at)
       select a.id, b.id, 5, 5, 31.80, 30.20, '{}', 'x', 'Owner', now() from products a, products b where a.name = '8in tin' and b.name = '8in board'`,
    )).rejects.toThrow(/web_sets_saving_within_discount/);
    await sets.setCap(3);
    expect(await sets.cap()).toBe(3);
    expect(await sets.publish(set({ discountPercent: 3 }))).toMatchObject({ price: 30.9, saving: 0.9, capPercent: 3 });
  });

  test("without a POS key the set is for online payment only; a bad key is refused", async () => {
    const { db, sets } = await shop();
    await expect(sets.publish(set({ posKey: "TIN;DROP" }))).rejects.toThrow(/POS key/);
    await sets.publish(set({ posKey: null }));
    expect(await db.as(OWNER).query(`select at_counter from web_sets_published`)).toEqual([{ at_counter: false }]);
  });

  test("one live set per pair; unpublishing keeps the row; the pair can be published again", async () => {
    const { sets } = await shop();
    const first = await sets.publish(set());
    await expect(sets.publish(set({ a: "8in board", b: "8in tin" }))).rejects.toThrow(/already/);
    await sets.unpublish(first.id, "2026-12-08T09:00:00+08:00");
    expect(await sets.live()).toEqual([]);
    await sets.publish(set({ at: "2026-12-09T09:00:00+08:00" }));
    const history = await sets.history();
    expect(history.map((s) => [s.id === first.id, s.unpublishedAt !== null])).toEqual([[false, false], [true, true]]);
    expect(history[1]).toMatchObject({ unpublishedBy: "Owner", unpublishedAt: "2026-12-08T01:00:00.000Z" });
  });

  test("Not now keeps the pair from being offered again, in either order", async () => {
    const { sets } = await shop();
    await sets.notNow("8in board", "8in tin", "2026-12-07T10:00:00+08:00");
    expect(await sets.dismissed()).toEqual([["8in board", "8in tin"]]);
  });

  // Ticket real-shop/20: a clearance set (a near-date item with a partner) may take more off than the Owner's
  // set limit, never below the two items' cost, and leaves the shop page after its date.
  test("a clearance set may pass the set limit but never goes below cost; it is off the shop page after its date", async () => {
    const { db, sets } = await shop();
    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date());
    const clearance = { itemsCost: 28.0, sellUntil: today };
    // 16% off is above the 5% limit: refused for an ordinary set, allowed for a clearance set above cost.
    await expect(sets.publish(set({ discountPercent: 16 }))).rejects.toThrow(/limit/);
    await expect(sets.publish(set({ discountPercent: 16, clearance: { itemsCost: 27.0, sellUntil: today } }))).rejects.toThrow(/below cost/);
    const published = await sets.publish(set({ discountPercent: 10, clearance }));
    expect(published).toMatchObject({ price: 28.7, discountPercent: 10, capPercent: 5, clearance: { itemsCost: 28, sellUntil: today } });
    // The table holds it too: a clearance set's price under its cost is refused.
    await expect(db.as(OWNER).query(`update web_sets set items_cost = 30 where id = $1`, [published.id])).rejects.toThrow(/permission denied|web_sets_clearance_never_below_cost/);
    await expect(db.as(OWNER).query(
      `insert into web_sets (item_a, item_b, discount_percent, cap_percent, items_total, price, evidence, evidence_text, published_by, published_at, clearance, items_cost, sell_until)
       select a.id, b.id, 20, 5, 31.80, 25.50, '{}', 'x', 'Owner', now(), true, 26.00, current_date from products a, products b where a.name = 'Nozzle' and b.name = '8in board'`,
    )).rejects.toThrow(/web_sets_clearance_never_below_cost/);
    expect(await db.as(OWNER).query(`select price from web_sets_published`)).toEqual([{ price: 28.7 }]);
    // After its date the shop page drops it by itself.
    await sets.unpublish(published.id, "2026-12-07T10:00:00+08:00");
    await sets.publish(set({ discountPercent: 10, clearance: { itemsCost: 28, sellUntil: "2026-01-01" } }));
    expect(await db.as(OWNER).query(`select price from web_sets_published`)).toEqual([]);
  });

  test("Staff can neither read nor publish sets", async () => {
    const { db } = await shop();
    const staff = webSetsFor(db.as(STAFF));
    await expect(staff.publish(set())).rejects.toThrow(/Owner/);
    await expect(staff.live()).rejects.toThrow(/Owner/);
    await expect(db.as(STAFF).query(`select * from web_sets`)).rejects.toThrow(/permission denied/);
    await expect(db.as(STAFF).query(`select * from web_sets_published`)).rejects.toThrow(/permission denied/);
  });
});
