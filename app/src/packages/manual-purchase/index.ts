/**
 * manual-purchase: a purchase the Owner builds by hand (user 2026-12-08). They pick the Supplier, the items
 * and the quantities, also for an item the system suggests 0 of, without ILMU's suggestion, quote requests or
 * the quote review.
 *
 *   const manual = manualPurchasesFor(db.as(OWNER), { chat, now, today, shop, language });
 *   const draft = await manual.save({ supplierId, lines: [{ ingredientId, enteredAs: "case", quantity: 2, price: 50 }] });
 *   await manual.send(draft.id)     → sent (the purchase order now exists) | failed | unknown
 *   await manual.record(draft.id)   → the Owner already ordered by phone: the purchase order, no message
 *
 * A draft is not a purchase order: it is not on the way, to receive or to pay, and tonight's suggested list
 * never touches it. Sending (once the message went out) or recording makes the purchase order, which then
 * follows the usual arrival, receiving, payment and Return steps. Neither pays nor books transport.
 *
 * Owner only: Postgres refuses Staff both tables (migration 0053).
 */
export { manualPurchasesFor } from "./lib/purchases.js";
export type { ManualChoices, ManualInput, ManualLine, ManualPurchase, ManualPurchases, ManualPurchaseOptions, ManualState, ManualTerms, SendOutcome } from "./lib/types.js";
export { PAYMENT_WAYS, TRANSPORT_WAYS } from "./lib/types.js";
