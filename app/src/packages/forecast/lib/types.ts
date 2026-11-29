/** One product on one day. `minute` = minutes after local midnight of each sale. */
export interface ProductDay {
  /** YYYY-MM-DD */
  date: string;
  /** Units baked that day; null when production was not recorded. */
  produced: number | null;
  /** True when `produced` is the Owner's usual daily amount, not a recorded Bake Plan (before RotiPilot). */
  producedIsEstimate?: boolean;
  sales: { minute: number; quantity: number }[];
}

export interface ForecastOptions {
  /** Closing time in minutes after local midnight. Default 20 × 60 (8 pm). */
  closeMinute?: number;
  /** A Sell-out counts as early when it happens at least this long before closing. Default 60. */
  earlyMarginMinutes?: number;
  /** The most one Bake Plan may be raised above the usual production, as a fraction. Default 0.2. */
  maxStep?: number;
}

/** What to bake of one product on the target date, with the evidence behind the number. */
export interface ProductForecast {
  /** baseMedian × trendFactor (before the festive factor), unrounded. */
  demand: number;
  /** Whole units for the Bake Plan. */
  planned: number;
  /** Median true demand over the last (up to) 8 same weekdays. */
  baseMedian: number;
  /** Units sold in the last 14 days ÷ the 14 days before, capped to 0.8–1.2. */
  trendFactor: number;
  festiveFactor: number;
  /** Early Sell-outs among the last (up to) 4 same weekdays. */
  earlySellOuts: { count: number; of: number };
  /** 0, or the fraction the plan was raised above the usual production (at most maxStep). */
  raisedBy: number;
  /** Human-readable evidence for the number, one sentence each. */
  reasons: string[];
}
