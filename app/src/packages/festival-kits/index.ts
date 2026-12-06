/**
 * Festival Kits (ticket real-shop/15): for the coming festival, a home bake's ingredients mapped to the shop's
 * products in whole packs, priced within the Owner's discount limit, checked against availability, published
 * as a set on the customer page. Code does the mapping arithmetic and the price; a model only reads recipe
 * pages and proposes a product when names differ, and the Owner confirms.
 *
 * Entry points: `index.ts` (planning, pricing, availability, the Owner's store), `calendar.ts` (the festival
 * calendar and the 8-week alert), `recipes.ts` (recipe shape and the team library), `search.ts` (the recipe
 * search port), `demand.ts` (expected kit demand for ticket 16).
 */
export {
  kitAvailability, kitPrice, packOf, planKit, recommendKits,
  type AvailabilityRow, type KitLine, type KitPlan, type PlanOptions, type ShopItem, type Unit,
} from "./lib/plan.js";
export {
  festivalKitsFor, type FestivalKitStore, type PublishKit, type PublishedKit, type PublishedKitItem,
} from "./lib/store.js";
