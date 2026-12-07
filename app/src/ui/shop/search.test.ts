// The shop's search (pic/v3-customer/02, review 2026-12-07 r1): a code match on the item's name and shelf, word by
// word, so the placeholder's own example "8-inch tin" finds "Round cake tin 8-inch".
import { describe, expect, it } from "vitest";
import { askShopLink, searchMatches } from "./search";

const tin = { name: "SMP-Dapur Ayu Round cake tin 8-inch", category: "Tins and trays" };
const flour = { name: "SMP-Mawar Cake flour 1 kg", category: "Flour" };
const butter = { name: "SMP-Anchor Butter unsalted 250 g", category: "Dairy" };

describe("shop search", () => {
  it("finds an item when every word is in its name or shelf, in any order", () => {
    expect(searchMatches("8-inch tin", tin)).toBe(true);
    expect(searchMatches("cake tin", tin)).toBe(true);
    expect(searchMatches("tin cake", tin)).toBe(true);
    expect(searchMatches("trays", tin)).toBe(true);
    expect(searchMatches("8-inch flour", tin)).toBe(false);
  });

  it("reads a size however it is typed", () => {
    for (const q of ["8 inch tin", "8in tin", '8" tin', "8 in tin", "tin 8 inches"]) expect(searchMatches(q, tin), q).toBe(true);
    expect(searchMatches("9-inch tin", tin)).toBe(false);
    expect(searchMatches("flour 1kg", flour)).toBe(true);
    expect(searchMatches("butter 250g", butter)).toBe(true);
  });

  it("reads every unit the shelf reads (review 2026-12-07 r2: the two unit lists had drifted apart)", () => {
    const ribbon = { name: "SMP-Hias Satin ribbon 10 m", category: "Packaging" };
    const cream = { name: "SMP-Susu Sejuk Whipping cream 1 L", category: "Dairy" };
    expect(searchMatches("ribbon 10m", ribbon)).toBe(true);
    expect(searchMatches("ribbon 5m", ribbon)).toBe(false);
    expect(searchMatches("cream 1l", cream)).toBe(true);
    expect(searchMatches("1 l cream", cream)).toBe(true);
    expect(searchMatches("8 inci tin", tin)).toBe(true);
    expect(searchMatches("8 ingredients", tin)).toBe(false);
  });

  it("ignores case and plurals", () => {
    expect(searchMatches("TINS", tin)).toBe(true);
    expect(searchMatches("Flours", flour)).toBe(true);
  });

  it("matches nothing for an empty search", () => {
    expect(searchMatches("   ", tin)).toBe(false);
  });
});

describe("asking the shop when nothing matches", () => {
  it("opens WhatsApp to the shop's number with the search written out", () => {
    expect(askShopLink("012-345 6789", "Hi, do you have pandan paste?")).toBe(`https://wa.me/60123456789?text=${encodeURIComponent("Hi, do you have pandan paste?")}`);
    expect(askShopLink("+60 3-1234 5678", "Hi, do you have tin?")).toBe(`https://wa.me/60312345678?text=${encodeURIComponent("Hi, do you have tin?")}`);
  });

  it("is not offered without a phone number", () => {
    expect(askShopLink("", "Hi")).toBeNull();
  });
});

describe("searching in Chinese and Malay (review 2026-12-07 r2: every search in either found nothing)", () => {
  const cream = { name: "SMP-Susu Sejuk Whipping cream 1 L", category: "Dairy and cream" };
  const icing = { name: "SMP-Manis Jaya Icing sugar 500 g", category: "Sugar" };
  it("finds the placeholder's own examples", () => {
    expect(searchMatches("面粉", flour)).toBe(true);
    expect(searchMatches("牛油", butter)).toBe(true);
    expect(searchMatches("8 寸模", tin)).toBe(true);
    expect(searchMatches("8寸 蛋糕模", tin)).toBe(true);
    expect(searchMatches("tepung", flour)).toBe(true);
    expect(searchMatches("mentega", butter)).toBe(true);
    expect(searchMatches("loyang 8 inci", tin)).toBe(true);
  });

  it("reads the longer term first, and does not stretch a term onto the wrong item", () => {
    expect(searchMatches("糖粉", icing)).toBe(true);
    expect(searchMatches("gula aising", icing)).toBe(true);
    expect(searchMatches("鲜奶油", cream)).toBe(true);
    expect(searchMatches("面粉", butter)).toBe(false);
    expect(searchMatches("9 寸模", tin)).toBe(false);
  });

  it("matches whole words: pan is not pandan", () => {
    expect(searchMatches("pan", { name: "SMP-Wangi Pandan paste 30 ml", category: "Flavours" })).toBe(false);
    expect(searchMatches("pandan", { name: "SMP-Wangi Pandan paste 30 ml", category: "Flavours" })).toBe(true);
  });
});
