// Ticket real-shop/11, slice 1–2: published sets on the shop page and in an order. The set's price comes from
// the published set (never the browser), a set is sold in person only when it has a POS key (Staff ring it up
// with that key), and its two items are held like any others.
import { describe, expect, test } from "vitest";
import { OWNER } from "../../db/index.js";
import { webSetsFor } from "../../web-sets/index.js";
import { shop } from "./shop.js";

async function withSet(posKey: string | null) {
  const s = await shop();
  const set = await webSetsFor(s.db.as(OWNER)).publish({
    a: "8in round tin", b: "8in cake board 5 pcs", discountPercent: 5, posKey, at: "2026-12-06T20:00:00+08:00",
    evidence: { both: 41, withFrom: 68 }, evidenceText: "6 in 10 receipts with the first item also have the second; across the shop, 2 in 10 do.",
  });
  return { s, set };
}

describe("a published set", () => {
  test("is on the shop page with its price, saving and evidence line, and is ordered at the set price", async () => {
    const { s, set } = await withSet("TIN-BOARD");
    const { sets } = await s.front.catalogue();
    expect(sets).toHaveLength(1);
    // RM 24.90 + RM 6.90 = RM 31.80, less 5% rounded up to 10 sen = RM 30.30.
    expect(sets[0]).toMatchObject({ id: set.id, itemsTotal: 31.8, price: 30.3, saving: 1.5, atCounter: true, orderable: true, evidenceText: "6 in 10 receipts with the first item also have the second; across the shop, 2 in 10 do." });
    expect([sets[0]!.a.name, sets[0]!.b.name]).toEqual(["8in round tin", "8in cake board 5 pcs"]);
    expect(await s.front.cartView({ items: [{ productId: s.ids.mould, quantity: 2 }], sets: [{ setId: set.id, quantity: 1 }] })).toMatchObject({ itemsTotal: 33.5, saving: 1.5, units: 4 });

    const placed = await s.front.place({ kind: "pickup", cart: { items: [{ productId: s.ids.mould, quantity: 2 }], sets: [{ setId: set.id, quantity: 1 }] }, name: "Aisyah", phone: "012-345 6789", device: "d", ip: "i" });
    expect(placed).toMatchObject({ total: 33.5, units: 4 }); // 30.30 + 2 × 1.60
    const order = (await s.front.order(placed.token))!;
    expect(order).toMatchObject({ itemsTotal: 33.5, saving: 1.5, total: 33.5 });
    expect(order.lines).toEqual([
      { name: "Tart mould 5 cm", quantity: 2, lineTotal: 3.2, inSet: false },
      { name: "8in round tin", quantity: 1, lineTotal: 24.9, inSet: true },
      { name: "8in cake board 5 pcs", quantity: 1, lineTotal: 6.9, inSet: true },
    ]);
    // Staff: the amount to collect and the POS key to ring the set up with.
    const [staff] = await s.staff.orders();
    expect(staff).toMatchObject({ collect: 33.5 });
    expect(staff!.lines).toEqual([
      { name: "Tart mould 5 cm", quantity: 2, posKey: null, chilled: false },
      { name: "8in round tin", quantity: 1, posKey: "TIN-BOARD", chilled: false },
      { name: "8in cake board 5 pcs", quantity: 1, posKey: "TIN-BOARD", chilled: false },
    ]);
    // Both items are held.
    expect(await s.owner.query(`select p.name, r.quantity from reservations r join products p on p.id = r.product_id order by p.name`)).toEqual([
      { name: "8in cake board 5 pcs", quantity: 1 }, { name: "8in round tin", quantity: 1 }, { name: "Tart mould 5 cm", quantity: 2 },
    ]);
  });

  test("without a POS key is shown but not sold for pickup or the door", async () => {
    const { s, set } = await withSet(null);
    expect((await s.front.catalogue()).sets[0]).toMatchObject({ atCounter: false, orderable: false });
    await expect(s.front.place({ kind: "pickup", cart: { items: [], sets: [{ setId: set.id, quantity: 1 }] }, name: "Aisyah", phone: "012-345 6789", device: "d", ip: "i" }))
      .rejects.toThrow("That set can only be bought with online payment, which is not open yet");
  });

  test("taken off the shop cannot be ordered; its items' own availability and limits still apply", async () => {
    const { s, set } = await withSet("TIN-BOARD");
    const cart = { items: [{ productId: s.ids.tin, quantity: 1 }], sets: [{ setId: set.id, quantity: 1 }] };
    const who = { name: "Aisyah", phone: "012-345 6789", device: "d", ip: "i" };
    // The tin: one alone and one in the set is two tins; only one is above the buffer.
    await s.stock([{ productId: s.ids.tin, projected: 3, buffer: 2 }, { productId: s.ids.board, projected: 40, buffer: 4 }]);
    await expect(s.front.place({ kind: "pickup", cart, ...who })).rejects.toThrow("We cannot hold that many of 8in round tin online");
    await s.stock([{ productId: s.ids.tin, projected: 2, buffer: 2 }, { productId: s.ids.board, projected: 40, buffer: 4 }]);
    expect((await s.front.catalogue()).sets[0]!.orderable).toBe(false);
    await expect(s.front.place({ kind: "pickup", cart: { items: [], sets: cart.sets }, ...who })).rejects.toThrow("8in round tin cannot be ordered online right now");
    await webSetsFor(s.db.as(OWNER)).unpublish(set.id, "2026-12-07T13:00:00+08:00");
    expect((await s.front.catalogue()).sets).toEqual([]);
    await expect(s.front.place({ kind: "pickup", cart: { items: [], sets: cart.sets }, ...who })).rejects.toThrow("A set in your cart is no longer offered");
  });

  test("never costs more than its two items do today", async () => {
    const { s, set } = await withSet("TIN-BOARD");
    // The tin's price drops after the set was published: 20.00 + 6.90 is below the stored set price.
    await s.owner.query(`update products set price = 20 where id = $1`, [s.ids.tin]);
    expect((await s.front.catalogue()).sets[0]).toMatchObject({ itemsTotal: 26.9, price: 26.9, saving: 0 });
    const placed = await s.front.place({ kind: "pickup", cart: { items: [], sets: [{ setId: set.id, quantity: 2 }] }, name: "Aisyah", phone: "012-345 6789", device: "d", ip: "i" });
    expect(placed.total).toBe(53.8);
  });
});
