// After "+" or "Add set" the customer stays where they were (pic/v3-customer/02, screen 5): the page they came from,
// with "Added to your cart". Anyone can post the form, so only a shop page with the shop's own parameters is kept.
import { describe, expect, it } from "vitest";
import { addedBack } from "./back";

describe("where adding to the cart goes back to", () => {
  it.each([
    ["/shop", "/shop?added=1"],
    ["/shop/p/12", "/shop/p/12?added=1"],
    ["/shop/browse?shelf=Tins and trays", "/shop/browse?shelf=Tins+and+trays&added=1"],
    ["/shop/browse?shelf=%E7%83%98%E7%84%99%E5%B7%A5%E5%85%B7", "/shop/browse?shelf=%E7%83%98%E7%84%99%E5%B7%A5%E5%85%B7&added=1"],
    ["/shop/browse?side=bakeware", "/shop/browse?side=bakeware&added=1"],
    ["/shop?q=butter", "/shop?q=butter&added=1"],
    ["/shop/browse?shelf=Tools&added=1", "/shop/browse?shelf=Tools&added=1"],
  ])("%s → %s", (back, to) => {
    expect(addedBack(back)).toBe(to);
  });

  it("drops parameters the shop pages do not use", () => {
    expect(addedBack("/shop/browse?shelf=Tools&next=https://evil.example")).toBe("/shop/browse?shelf=Tools&added=1");
    expect(addedBack("/shop/browse?side=anything")).toBe("/shop/browse?added=1");
  });

  it("sends anything that is not a shop page to the cart", () => {
    for (const back of ["", "https://evil.example/shop", "//evil.example/shop", "/owner", "/shop/../owner", "/shopping", "/shop\\evil", "javascript:alert(1)"]) {
      expect(addedBack(back)).toBe("/shop/cart");
    }
  });
});
