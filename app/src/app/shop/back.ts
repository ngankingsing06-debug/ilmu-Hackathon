/**
 * Where "+" or "Add set" goes back to (pic/v3-customer/02, screen 5): the shop page the customer came from, with
 * `added=1` for "Added to your cart". The form's `back` is untrusted: only a /shop page keeps, with only the
 * parameters the shop pages read; anything else goes to the cart.
 */
const PAGE = /^\/shop(?:\/[\w/-]*)?$/;
const KEEP: Record<string, (value: string) => boolean> = {
  shelf: (v) => v.length <= 80,
  side: (v) => v === "ingredients" || v === "bakeware",
  q: (v) => v.length <= 60,
};

export function addedBack(back: string): string {
  const at = back.indexOf("?");
  const path = at < 0 ? back : back.slice(0, at);
  if (!PAGE.test(path)) return "/shop/cart";
  const given = new URLSearchParams(at < 0 ? "" : back.slice(at + 1));
  const kept = new URLSearchParams();
  for (const [name, ok] of Object.entries(KEEP)) {
    const value = given.get(name);
    if (value !== null && ok(value)) kept.set(name, value);
  }
  kept.set("added", "1");
  return `${path}?${kept.toString()}`;
}
