/**
 * The Festival Kit price the customer page recomputes as items are unticked (ticket real-shop/15), for the
 * browser: pure, no database import. Routes may import `screens` root files only; the order function prices the
 * kit again in the database.
 */
export { shopKitPrice } from "../festival-kits/price.js";
export type { ShopKit, ShopKitItem } from "../festival-kits/front.js";
