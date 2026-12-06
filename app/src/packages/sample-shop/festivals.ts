/**
 * The festival calendar moved to its own package (`festival-dates`, ticket real-shop/16) so the shop's
 * festival stock and calendar use it without depending on the sample shop. Kept here so the generator
 * and its tests import it as before.
 */
export * from "../festival-dates/index.js";
