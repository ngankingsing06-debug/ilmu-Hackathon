/**
 * Festival stock (ticket real-shop/16, grilling-log Q52): how much of each item to stock for the coming
 * festival, without waste. Pure functions: every number is computed here from the series given; nothing
 * is read or stored (day/planning reads the database and calls these).
 *
 *   predictFestivalDemand  normal weeks × last year's uplift × this year's trend + Festival Kits
 *   planFestivalOrder      newsvendor per item kind: shelf cap for perishables, festival-only items
 *                          start low with a top-up, all-year items may lean high; less stock and on order
 *   explainItem            one plain line per item from code templates (no model call)
 */
import type { KitDemand } from "./lib/types.js";

export type {
  DayDemand, DayRange, FestivalDemandInput, FestivalOrder, FestivalOrderInput, ItemDemand, ItemKind, ItemSales, KitDemand, Phrase, TopUp, TrendSource, UpliftSource,
} from "./lib/types.js";
export { FESTIVAL_ONLY_SHARE, MIN_NORMAL_UNITS, MIN_SELLING_DAYS, MIN_WINDOW_COVERAGE, NORMAL_WEEKS, predictFestivalDemand, RECENT_WEEKS, TREND_WEIGHT, TREND_WEEKS } from "./lib/demand.js";
export { criticalRatio, DEFAULT_LEVEL, demandPoint, itemKind, LEFTOVER_SHARE, normalQuantile, PERISHABLE_DAYS, planFestivalOrder } from "./lib/order.js";
export { explainItem, fill, PHRASES, shortDay, units } from "./lib/explain.js";

/** Festival Kits' expected sales until ticket real-shop/15 provides them: none. */
export const noKits: KitDemand = () => 0;
