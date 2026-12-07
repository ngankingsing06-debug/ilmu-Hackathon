/**
 * Less waste (ticket real-shop/20; design pic/stockvia-shop-9-trust-and-waste.png, screens 48–52). Batches near
 * their date are offered, in order, a clearance price above cost, a clearance set with a partner from the basket
 * pairs, or a donation to the Owner's food bank (a prepared message the Owner sends). Each outcome is recorded
 * (sold on clearance or in a set, donated, thrown away) with kilograms and RM at what the shop paid; the monthly
 * "Less waste" card and the ESG export count only how many fewer were thrown than the forecast expected.
 *
 * Stock is tracked per batch by the ledger (stock package: lots replayed first-expired-first-out); a batch here is
 * one stock item and one expiry date. Nothing past its date is offered for sale, a set or donation.
 */
export {
  CLEARANCE_DAYS, CLEARANCE_OFF, DONATE_MIN_DAYS, PICKUP_HOUR, RESCUE_DAYS,
  amountOf, batchOutcome, clearancePrice, clearanceSetPrice, netKg, pickupBy, suggest,
} from "./lib/rules.js";
export type { Amount, BatchCounts, BatchFacts, BatchOutcome, Partner, SetOffer, Suggestion } from "./lib/rules.js";
export { clearanceKey, shortDate, wasteFor } from "./lib/store.js";
export type {
  BatchStory, DonationDraft, FoodBank, LessWaste, NearDateCard, OwnerWaste, PairsSource, StaffTask, StaffWaste, ThrownLine, WasteOptions,
} from "./lib/store.js";
