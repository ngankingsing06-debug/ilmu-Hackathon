// Build review round 1 nit: the shop link the Owner shares is the site's origin + /shop, whatever was typed in
// STOCKVIA_SHOP_URL (the site, or the shop page itself): never /shop/shop.
import { describe, expect, it } from "vitest";
import { shopPageLink } from "../shop.js";

describe("the shop page's link", () => {
  it.each([
    ["https://bakeware.example", "https://bakeware.example/shop"],
    ["https://bakeware.example/", "https://bakeware.example/shop"],
    ["https://bakeware.example/shop", "https://bakeware.example/shop"],
    ["https://bakeware.example/shop/", "https://bakeware.example/shop"],
    [" https://stockvia-shop.vercel.app/owner ", "https://stockvia-shop.vercel.app/shop"],
    ["", "/shop"],
    ["not a url", "/shop"],
  ])("%s → %s", (configured, link) => {
    expect(shopPageLink({ STOCKVIA_SHOP_URL: configured })).toBe(link);
  });
});
