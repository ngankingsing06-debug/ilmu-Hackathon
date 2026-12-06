/** A run of days, both ends included ("YYYY-MM-DD"). */
export interface DayRange {
  from: string;
  to: string;
}

/** One product's daily units. Every known day is in `days` (0 when nothing sold); a day not in it is unknown. */
export interface ItemSales {
  id: number;
  name: string;
  category: string | null;
  days: ReadonlyMap<string, number>;
  /** Purchase lines on each known day (how often it was bought), for the trend; `days` when absent. */
  lines?: ReadonlyMap<string, number>;
}

/**
 * Expected units of an item (its `ItemSales.id`, the shop's product id) that published Festival Kits will sell
 * in a window (ticket real-shop/15). A plain input: `noKits` answers 0.
 */
export type KitDemand = (itemId: number, window: DayRange) => number;

export interface FestivalDemandInput {
  /** The name the screens use ("CNY"). */
  festival: string;
  /** The coming selling window (the Owner's uplift days when the festival is not in the sales history). */
  thisYear: DayRange;
  /** The same festival's window last year; null when it is not in the sales history. */
  lastYear: DayRange | null;
  /** Every festival's selling window, any year: never counted as normal weeks. */
  festivalWindows: DayRange[];
  /** The first day without sales yet (the day after the last imported one). */
  asOf: string;
  /** The items to predict. */
  items: ItemSales[];
  /** Every other product, for category and shop-wide figures when an item sells too little to judge alone. */
  others?: ItemSales[];
  /** The Owner's uplift answer for a category (`festive_uplifts`), null when none. */
  ownerUplift: (category: string | null) => number | null;
  kitDemand?: KitDemand;
}

/** Where the festival uplift came from. */
export type UpliftSource =
  /** This item's own sales last festival against its normal weeks. */
  | "item"
  /** Too few sales of its own: its category's. */
  | "category"
  /** Sold only in the festival window last year: no normal weeks to compare with. */
  | "festival-only"
  /** The festival is not in the sales history: the Owner's answer. */
  | "owner"
  /** Not in the sales history and no answer from the Owner: normal weeks. */
  | "none";

export type TrendSource = "item" | "category" | "shop" | "recent";

export interface ItemDemand {
  id: number;
  name: string;
  category: string | null;
  source: UpliftSource;
  /** Normal-day units: last year's normal weeks (the 12 weeks before its window, other festivals left out), or recent weeks without the history. */
  base: number;
  /** Festival window ÷ normal weeks; null for an item sold only in the festival. */
  uplift: number | null;
  /** Units a day in last year's window and in all of it (0 without the history). */
  lastYearDaily: number;
  lastYearSold: number;
  /** This year's sales ÷ the same weeks last year (1 without the history: recent weeks already carry it). */
  trend: number;
  trendSource: TrendSource;
  /** Days in the coming window. */
  days: number;
  /** Expected units in the coming window from sales alone (normal × uplift × trend × days). */
  fromSales: number;
  /** Expected units the Festival Kits will sell. */
  kits: number;
  /** fromSales + kits. */
  expected: number;
  /** Expected units a day in the window, and the variance of one day. */
  daily: number;
  dailyVariance: number;
  /** Expected units a day after the festival (normal weeks this year): what still sells before stock goes off. */
  after: number;
}

/** How an item is bought for a festival. */
export type ItemKind = "perishable" | "festival-only" | "all-year";

export interface DayDemand {
  mean: number;
  variance: number;
}

export interface FestivalOrderInput {
  kind: ItemKind;
  /** The first day the order covers (tomorrow), and the day the order arrives (today + lead days). */
  from: string;
  arrives: string;
  lead: number;
  window: DayRange;
  /** Expected demand on any day from `from` on: normal days before the window, the festival rate in it, normal after. */
  demandOn: (date: string) => DayDemand;
  /** Days the item keeps; null when it does not go off. */
  shelfDays: number | null;
  /** Selling price and cost a unit; null when unknown. */
  price: number | null;
  cost: number | null;
  /** Projected stock on `from`, and stock on order that arrives by the end of the window. */
  stock: number;
  onOrder: number;
  /** Units in one pack: orders are whole packs. */
  packSize: number;
}

export interface TopUp {
  /** Order on this day; it arrives `arrives`. */
  orderOn: string;
  arrives: string;
  /** Expected units, to be checked against what sold by then. */
  quantity: number;
}

export interface FestivalOrder {
  kind: ItemKind;
  /** Service level the order aims at: the critical ratio from price, cost and leftover value, or 0.9 without a cost. */
  level: number;
  /** The leftover value per unit after the festival, as a share of cost (null without a cost). */
  leftoverShare: number | null;
  costKnown: boolean;
  /** Expected units from `from` to the end of the window (the median of that demand), and its variance. */
  median: number;
  variance: number;
  /** Units to have for the whole window at `level`. */
  target: number;
  /** Units the first order brings the shop up to (stock + on order + this order). */
  first: number;
  /** Most units on hand that sell, on average, before they go off (from `from` to arrival + shelf days); null when it keeps. */
  shelfCap: number | null;
  /** The last day the shelf cap counts. */
  shelfUntil: string | null;
  capped: boolean;
  /** Units to order now before packs, and in whole packs. */
  orderNow: number;
  orderPacks: number;
  orderUnits: number;
  topUp: TopUp | null;
}

/** One phrase of an item's explanation: an English template with `{name}` slots (translated by the screens). */
export interface Phrase {
  key: string;
  values: Record<string, string | number>;
}
