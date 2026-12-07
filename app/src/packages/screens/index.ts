/**
 * Screens: the data each screen of the app needs, per Actor. Routes and Server Actions call only
 * this package (dependency-cruiser enforces it), so every screen rule is tested here.
 *
 * The app's store is the shop's (shop.ts). demo-store.ts keeps the old demo's seeded sample bakery as a
 * test fixture only.
 *
 * Staff screen types carry no price fields, and Staff screens read and write through the Staff
 * Actor, so a price can reach a Staff screen neither by type nor by database (ADR-0003). Staff
 * screens never read as the Owner (tests/review-r5.test.ts checks lib/staff.ts and lib/receiving.ts).
 */

export { bellAlerts } from "./lib/workspace.js";
export type { Alerts, CatalogRow, Reports } from "./lib/workspace.js";
export type {
  OwnerChatFile, OwnerChatMessage, OwnerConversation, OwnerKeptFile, OwnerSentMessage, OwnerSupplier, OwnerSupplierLink, OwnerSuppliers,
} from "./lib/suppliers.js";

export type Role = "staff" | "owner";

export { BAKE_CHANGE_REASONS, SHELF_CHANGE_REASONS, MAX_MESSAGE_LENGTH, POS_COLUMNS, RETURN_METHODS, RETURN_OUTCOMES, SUPPLIER_REPLIES, WASTE_REASONS, wasteReasonsFor } from "./lib/types.js";
/** How own camera photos reach the model in the demo (and the hourly limit on it). */
export { CAMERA_READS_PER_HOUR, routedVision } from "./lib/vision-route.js";
export type {
  BakeChangeReason,
  ExpectedDelivery,
  OwnerBuy,
  OwnerBuyLine,
  OwnerMessage,
  OwnerMessageKind,
  OwnerMessages,
  OwnerPlan,
  OwnerPlanItem,
  OwnerPosColumn,
  OwnerPosFormat,
  OwnerPosImport,
  OwnerReturnToSend,
  OwnerScreens,
  OwnerSellOut,
  OwnerSellOutRow,
  OwnerStaffChange,
  OwnerToday,
  OwnerTracking,
  ReturnMethod,
  ReturnOutcome,
  SamplePhoto,
  StaffBakePlan,
  StaffDelivery,
  StaffDeliveryLine,
  StaffHome,
  StaffReceiving,
  StaffScreens,
  SupplierReply,
  WasteInput,
} from "./lib/types.js";
export type {
  NeedsYouCase,
  OwnerLimits,
  OwnerQuoteEntry,
  OwnerReadQuote,
  OwnerNeedsYouItem,
  OwnerNegotiation,
  OwnerNegotiationSupplier,
  OwnerPurchaseSummary,
  OwnerPurchasing,
  OwnerQuoteItem,
  OwnerQuoteOption,
  OwnerQuotes,
  OwnerReadReply,
  OwnerReader,
  OwnerReplyValues,
} from "./lib/purchasing.js";
/** Every line template festival stock explains an item with (ticket real-shop/16): the screens translate each one. */
export { PHRASES as FESTIVAL_PHRASES } from "../festival-stock/index.js";
export type { OwnerFestival, OwnerFestivalItem, OwnerFestivalStock, OwnerFirstQuote, OwnerOrderNote, OwnerSeason, OwnerShift } from "./lib/types.js";
