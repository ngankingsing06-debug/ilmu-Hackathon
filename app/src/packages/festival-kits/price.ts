/**
 * The kit price the customer page shows as items are unticked (ticket real-shop/15). Pure, with no database
 * import, so the browser can use it; the order function prices the kit again from the database.
 */
import { kitPrice } from "./lib/plan.js";

/** The kit's price with the items in `without` left out (the customer has them): ticket 10's rounding. */
export function shopKitPrice(
  kit: { items: { productId: number; packs: number; price: number }[]; discountPercent: number },
  without: number[] = [],
): { total: number; price: number; saving: number } {
  return kitPrice({ lines: kit.items.map((i) => ({ productId: i.productId, packs: i.packs, unitPrice: i.price })), discountPercent: kit.discountPercent, without });
}
