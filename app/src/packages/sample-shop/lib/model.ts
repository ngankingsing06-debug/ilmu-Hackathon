/**
 * Every parameter of the sample shop's sales, in one place, so the manifest can print them all.
 * Values marked "assumption" are the team's guesses for a small Klang Valley baking-supplies shop,
 * to be re-fitted on the shop's own export on setup day (research note, plan step 6).
 */
import type { FestivalKey } from "../festivals.js";
import type { Role, Sku } from "./catalogue.js";

export const PERIOD = { from: "2024-10-01", to: "2026-12-04" } as const;

export const RATES = {
  /** Expected home-baker receipts on an average day at the start of the period (assumption). */
  homePerDay: 34,
  /** Expected walk-in single-item receipts per day (assumption). */
  walkInPerDay: 10,
  /** Expected trade receipts per day: about 2.5% of receipts (research note: 2-5%). */
  tradePerDay: 1.2,
  /** Share of trade receipts the POS marks `trade` (the rest only have > 15 lines). */
  tradeFlagged: 0.6,
  tradeLines: { min: 16, max: 24 },
  /** Trade price = shelf price × this. */
  tradePriceFactor: 0.9,
  /** Yearly growth, compounded daily (a known value for ticket 16). */
  growthPerYear: 0.08,
  /** Mon..Sun multipliers of the day's receipts (mean 1). Index = JS getUTCDay() (0 = Sunday). */
  weekday: [1.15, 0.8, 0.85, 0.9, 0.95, 1.05, 1.3],
  tradeWeekday: [0.3, 1.2, 1.2, 1.2, 1.2, 1.2, 0.7],
  /** Share of retail receipts refunded later (one line, negative quantity, 1-5 open days later). */
  refundShare: 0.005,
  /** Share of home-baker receipts with a voided line (+1 then -1 of the same product). */
  voidShare: 0.003,
  /** Shop hours (minutes after midnight) and the two busy peaks. */
  opens: 9 * 60,
  closes: 19 * 60,
  peaks: [
    { at: 11 * 60, sd: 60, weight: 0.5 },
    { at: 16 * 60, sd: 75, weight: 0.5 },
  ],
  /** Home and walk-in quantity per line: P(1), P(2), P(3), else 4-6. */
  quantity: [0.75, 0.18, 0.05],
  /** Weighed fillings: kg per line and their weights. */
  weights: [
    [0.25, 2], [0.5, 4], [0.75, 2], [1, 3], [1.25, 1], [1.5, 1], [2, 1],
  ] as [number, number][],
  tradeQuantities: [6, 10, 12, 20, 24, 40, 48],
  /**
   * A trade line is worth at most this much at the trade price (assumption): a café or home business buys
   * cheap items by the carton (48 piping bags) but dear ones a few at a time (5 × 1 kg cocoa, not 48).
   * Without it trade was 83% of sales and a 19-day quote request asked for 348 × cocoa powder 1 kg.
   */
  tradeLineMaxRm: 60,
} as const;

/** Festival windows: weeks before day 1, the extra receipts that brings, and per-item uplift. */
export interface FestivalWindow {
  weeks: number;
  traffic: number;
  uplift: { match: (sku: Sku) => boolean; label: string; factor: number }[];
}

const role = (r: Role) => (sku: Sku) => sku.role === r;
const variant = (re: RegExp) => (sku: Sku) => re.test(sku.variant);
const butter = variant(/^(Unsalted|Salted) butter/);

export const WINDOWS: Partial<Record<FestivalKey, FestivalWindow>> = {
  cny: {
    weeks: 6,
    traffic: 1.35,
    uplift: [
      { label: "pineapple jam", match: variant(/^Pineapple jam/), factor: 4 },
      { label: "pineapple tart moulds", match: variant(/^Pineapple tart mould/), factor: 5 },
      { label: "cookie jars", match: variant(/^Cookie jar$/), factor: 6 },
      { label: "butter", match: butter, factor: 2 },
      { label: "melon seeds", match: role("melonSeeds"), factor: 4 },
      { label: "lotus paste tub", match: role("lotusTub"), factor: 5 },
      { label: "ammonium bicarbonate", match: variant(/^Ammonium bicarbonate/), factor: 3 },
      { label: "kuih bangkit mould", match: role("bundleMould"), factor: 4 },
      { label: "kuih bangkit set (bundle)", match: role("bundle"), factor: 6 },
      { label: "tapioca starch", match: variant(/^Tapioca starch/), factor: 2.5 },
      { label: "cookie press", match: variant(/^Cookie press/), factor: 3 },
      { label: "almond nibs", match: variant(/^Almond nibs/), factor: 1.5 },
    ],
  },
  raya: {
    weeks: 4,
    traffic: 1.3,
    uplift: [
      // Raya buyers take the big jar; the 500 ml jar rises only at CNY (its co-movement with lotus paste is CNY-only).
      { label: "cookie jar 1 L", match: (sku) => sku.variant === "Cookie jar" && sku.size === "1 L", factor: 6 },
      { label: "butter", match: butter, factor: 1.8 },
      { label: "ghee", match: variant(/^Ghee/), factor: 2.5 },
      { label: "date paste", match: variant(/^Date paste/), factor: 4 },
      { label: "dahlia mould", match: variant(/^Dahlia/), factor: 4 },
      { label: "cookie press", match: variant(/^Cookie press/), factor: 4 },
      { label: "pineapple jam", match: variant(/^Pineapple jam/), factor: 2 },
      { label: "pineapple tart moulds", match: variant(/^Pineapple tart mould/), factor: 2 },
      { label: "cashew nuts", match: variant(/^Cashew/), factor: 2 },
      { label: "almond slices", match: variant(/^Almond slices/), factor: 2 },
      { label: "chocolate rice", match: variant(/^Chocolate rice/), factor: 3 },
      { label: "margarine", match: variant(/^Margarine/), factor: 1.6 },
    ],
  },
  "mid-autumn": {
    weeks: 4,
    traffic: 1.1,
    uplift: [
      // Mooncake bakers buy lotus paste weighed; the tub rises only at CNY.
      { label: "white lotus paste (weighed)", match: variant(/^White lotus paste/), factor: 4 },
      { label: "red bean paste", match: variant(/^Red bean paste/), factor: 2 },
      { label: "mung bean paste", match: variant(/^Mung bean paste/), factor: 2 },
      { label: "golden syrup", match: variant(/^Golden syrup/), factor: 3 },
      { label: "melon seeds", match: role("melonSeeds"), factor: 1.5 },
    ],
  },
  deepavali: {
    weeks: 3,
    traffic: 1.12,
    uplift: [
      { label: "ghee", match: variant(/^Ghee/), factor: 3 },
      { label: "rice flour", match: role("riceFlour"), factor: 3 },
      { label: "glutinous rice flour", match: variant(/^Glutinous/), factor: 1.5 },
      { label: "white sesame", match: variant(/^White sesame/), factor: 2.5 },
      { label: "gel colours", match: variant(/^Gel colour/), factor: 1.5 },
    ],
  },
  christmas: {
    weeks: 3,
    traffic: 1.15,
    uplift: [
      { label: "whipping cream", match: role("cream"), factor: 2 },
      { label: "cooking cream", match: variant(/^Cooking cream/), factor: 1.5 },
      { label: "cocoa powder", match: variant(/^Cocoa powder/), factor: 2 },
      { label: "dark compound chocolate", match: variant(/^Dark compound/), factor: 1.8 },
      { label: "candied fruit", match: variant(/^Candied fruit/), factor: 3 },
      { label: "cream cheese", match: variant(/^Cream cheese/), factor: 1.5 },
      { label: "raisins", match: variant(/^Raisins/), factor: 2 },
      { label: "walnuts", match: variant(/^Walnuts/), factor: 1.5 },
      { label: "dried cranberries", match: variant(/^Dried cranberries/), factor: 2 },
    ],
  },
};

/** Days the shop is shut, relative to day 1 of a festival (closed days, not zero-sales days). */
export const CLOSED: Partial<Record<FestivalKey, number[]>> = { cny: [0, 1], raya: [0] };

/** Planted associations on home-baker receipts (ground truth for ticket 10). */
export const PAIRS = {
  /** P(8-inch board | 8-inch tin) on home receipts; board's own chance is its catalogue p (0.0214). */
  tinBoard: { confidence: 0.45 },
  /** Bags bought → nozzle set added w.p. 0.5; nozzle set bought → bags added w.p. 0.6. */
  pipingNozzle: { bagsToNozzle: 0.5, nozzleToBags: 0.6 },
  /** Only inside CNY windows: tart mould → pineapple jam tub. */
  tartJamCny: { confidence: 0.6 },
  /** Only in the last 28 days: matcha → white compound chocolate (an early sign). */
  earlySign: { confidence: 0.6, lastDays: 28 },
  /** On trade receipts only: shortening → bread improver; shortening forced on this share of trade receipts. */
  tradeOnly: { confidence: 0.8, shorteningShare: 0.4 },
  /** Gold leaf + gold dust brush together on exactly 2 receipts, never apart. */
  rare: { receipts: 2 },
  /** Fondant on exactly 60 receipts; the smoother on 40 of those and nowhere else. */
  fondant: { withA: 60, withBoth: 40 },
} as const;

/** Tools sold now and then: on each open day, one sale with this chance (0-2 a week). */
export const INTERMITTENT = { dayChance: 0.15, variants: ["Cake turntable", "Offset spatula", "Cooling rack", "Digital kitchen scale"] } as const;

/** Rose essence sells only on Tuesdays (chance per Tuesday); exactly 2 of the last 8 Tuesdays have one sale. */
export const TRUE_ZERO = { tuesdayChance: 0.25, lastTuesdays: 8, salesInLast: 2 } as const;

/** Items out of stock on these days: customers wanted them, the till sold none. */
export const STOCK_OUTS: { role: Role; from: string; to: string }[] = [
  { role: "cream", from: "2025-12-15", to: "2025-12-17" },
  { role: "cakeFlour", from: "2026-02-09", to: "2026-02-10" },
  { role: "tin8", from: "2026-05-11", to: "2026-05-14" },
];

/** Supplier cost moves: food drifts up monthly (assumption standing in for CPI); planted steps on top. */
export const COSTS = {
  foodDriftPerMonth: 0.002,
  nonFoodCategories: ["Tools", "Tins and trays", "Boards and boxes", "Festive packaging", "Packaging", "Bundles"],
  steps: [
    { label: "butter +12%", match: butter, from: "2025-07", factor: 1.12 },
    { label: "chocolate and cocoa +20% (cocoa bean prices)", match: (sku: Sku) => sku.category === "Chocolate and cocoa", from: "2025-03", factor: 1.2 },
  ],
  /** Shelf prices follow a cost step one month later. */
  shelfLagMonths: 1,
} as const;
