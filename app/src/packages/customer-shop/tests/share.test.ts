// Ticket real-shop/11, slice 6 (spec "Bringing customers to the page"): the Owner's "share the shop" message
// mentions pickup and the shop's own door delivery, and a set only when that set can be sold in person (it has
// a POS key) and can be ordered now; otherwise the message names no set.
import { describe, expect, test } from "vitest";
import { shareMessage, type ShopProduct, type ShopSet } from "../index.js";

const product = (id: number, name: string, price: number): ShopProduct => ({ id, name, category: "Tins", price, photo: null, chilled: false, band: "in_stock", backOn: null, orderable: true });
const tin = product(1, "8in round tin", 24.9);
const board = product(2, "8in cake board 5 pcs", 6.9);
const set = (over: Partial<ShopSet> = {}): ShopSet => ({ id: 7, a: tin, b: board, itemsTotal: 31.8, price: 30.3, saving: 1.5, evidenceText: "6 in 10 …", atCounter: true, orderable: true, ...over });
const LINK = "https://bakeware.example/shop";

describe("the share message", () => {
  test("mentions pickup, the door delivery area and this week's set with its saving", () => {
    const message = shareMessage({ link: LINK, locale: "en", areas: ["PJ"], sets: [set()] });
    expect(message.text).toBe(
      "See what's in stock and order for pickup, or delivery in the PJ area paid at the door:\nhttps://bakeware.example/shop\nThis week: 8in round tin + 8in cake board 5 pcs set, save RM 1.50.",
    );
    expect(message.set).toEqual({ a: "8in round tin", b: "8in cake board 5 pcs", saving: 1.5 });
    // It opens the Owner's own WhatsApp with the text ready and no recipient: Stockvia sends nothing.
    expect(message.whatsapp).toBe(`https://wa.me/?text=${encodeURIComponent(message.text)}`);
  });

  test("names no set when the set has no POS key or cannot be ordered now", () => {
    const pickupOnly = "See what's in stock and reserve for pickup, paid at the counter:\nhttps://bakeware.example/shop";
    expect(shareMessage({ link: LINK, locale: "en", areas: [], sets: [set({ atCounter: false, orderable: false })] })).toMatchObject({ text: pickupOnly, set: null });
    // A set with a POS key whose item is sold out is not promoted either; the next sellable set is.
    expect(shareMessage({ link: LINK, locale: "en", areas: [], sets: [set({ orderable: false })] }).set).toBeNull();
    const other = set({ id: 8, a: board, b: tin, saving: 0, price: 31.8 });
    const message = shareMessage({ link: LINK, locale: "en", areas: [], sets: [set({ atCounter: false, orderable: false }), other] });
    expect(message.text).toBe(`${pickupOnly}\nThis week: 8in cake board 5 pcs + 8in round tin set.`);
  });

  test("says nothing about delivery when the shop has no delivery area", () => {
    for (const locale of ["en", "ms", "zh"] as const) {
      const none = shareMessage({ link: LINK, locale, areas: [], sets: [] }).text;
      const some = shareMessage({ link: LINK, locale, areas: ["PJ", "Subang"], sets: [] }).text;
      expect(none).not.toMatch(/deliver|penghantaran|送货/i);
      expect(some).toMatch(/deliver|penghantaran|送货/i);
      expect(some).toContain("PJ, Subang");
      expect(none).toContain(LINK);
    }
  });

  test("is worded in Malay and Chinese too", () => {
    expect(shareMessage({ link: LINK, locale: "ms", areas: ["PJ"], sets: [set()] }).text).toBe(
      "Lihat stok kami dan tempah untuk ambil sendiri, atau penghantaran kedai di kawasan PJ dengan bayaran di pintu:\nhttps://bakeware.example/shop\nMinggu ini: set 8in round tin + 8in cake board 5 pcs, jimat RM 1.50.",
    );
    expect(shareMessage({ link: LINK, locale: "zh", areas: ["PJ"], sets: [set()] }).text).toBe(
      "看看现在有什么货，可以预留到店自取，或在 PJ 一带由本店送货、货到付款：\nhttps://bakeware.example/shop\n本周套装：8in round tin + 8in cake board 5 pcs，省 RM 1.50。",
    );
  });
});
