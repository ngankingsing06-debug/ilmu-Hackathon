/**
 * The month's buy plan (result/demand-forecast/README.md §8–9): the newest monthly forecast, less the stock
 * expected on the 1st, in each Supplier's packs, grouped by Supplier with the day the first order must go.
 * Read-only: the orders themselves still go through the daily Buy list and the Suppliers' quotes. Owner only.
 */
import { OWNER, type Db } from "../../db/index.js";
import { buyPlan, newestRun, salesCountedFrom, type BuyLine } from "../../monthly-forecast/index.js";

export interface MonthlyPlanLine {
  product: string;
  packs: number;
  packLabel: string | null;
  unitsPerPack: number;
  orderUnits: number;
  /** Forecast sales in the month (P50) and the safety stock kept until the next delivery. */
  p50: number;
  safetyStock: number;
  /** Expected on the shelf on the 1st; null without a stock item. */
  opening: number | null;
  onHand: number | null;
  sellsBefore: number;
  incoming: number;
  buyUnits: number;
  /** RM at the newest Supplier price; null when no price is known. */
  cost: number | null;
  /**
   * The month's first order: up to the order-up-to level (demand until the next delivery + safety stock) less the
   * stock on the 1st, in packs, never more than the month's. The rest comes in later orders, every order cycle.
   */
  firstPacks: number;
  firstCost: number | null;
  /**
   * The forecast's safety stock was worked out for other lead days + order cycle than the Supplier has now (the
   * Supplier was changed after the forecast): its safety stock is out of date until the forecast is run again.
   */
  staleCover: boolean;
  why: string;
}

export interface MonthlyPlanSupplier {
  /** null: products with no Supplier set up (bought by the unit). */
  name: string | null;
  leadDays: number | null;
  cycleDays: number | null;
  /** The day the first order must be sent so it arrives by the 1st (lead days before). */
  orderBy: string | null;
  /** orderBy has passed: ordered today, it arrives on `arrives`, after the 1st. */
  late: boolean;
  arrives: string | null;
  buying: MonthlyPlanLine[];
  /** Under a quarter of a pack: no pack bought, one only if a customer asks. */
  smallNeed: MonthlyPlanLine[];
  /** Items of this Supplier with enough stock for the month. */
  covered: number;
  /** The whole month's packs and RM (first order + the later ones). */
  packs: number;
  cost: number;
  unpriced: number;
  firstPacks: number;
  firstCost: number;
}

export interface MonthlyPlanPage {
  month: string;
  today: string;
  /** Why there is no plan for the month (it has started, or no forecast is saved); null when there is one. */
  refused: string | null;
  run: { id: number; asOf: string; wape: number | null; baselineWape: number | null } | null;
  totals: { items: number; buying: number; packs: number; cost: number; unpriced: number; p50: number };
  /** Before the 1st, these items sell more than is on hand and ordered: the daily Buy list orders them first. */
  gap: { items: number; units: number };
  /** The day after the last imported sale; `salesStale` when that is more than 3 days before today. */
  salesFrom: string | null;
  salesStale: boolean;
  /** Items whose Supplier changed lead days or order cycle after the forecast (see MonthlyPlanLine.staleCover). */
  staleCover: number;
  suppliers: MonthlyPlanSupplier[];
}

export interface OwnerMonthlyPlan {
  /** `month` YYYY-MM; the month after today when left out. */
  page(month?: string): Promise<MonthlyPlanPage>;
}

const addDays = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
export const nextMonth = (today: string) => {
  const y = Number(today.slice(0, 4)), m = Number(today.slice(5, 7));
  return m === 12 ? `${y + 1}-01` : `${y}-${String(m + 1).padStart(2, "0")}`;
};
const round2 = (x: number) => Math.round(x * 100) / 100;

/** The test score saved with the run: WAPE one month ahead, this model and the 56-day mean (the app's daily level). */
export function scores(backtest: Record<string, unknown>): { wape: number | null; baselineWape: number | null } {
  const test = (backtest.scores as Record<string, Record<string, number>> | undefined)?.["test h=1.0"];
  return { wape: typeof test?.blend === "number" ? test.blend : null, baselineWape: typeof test?.mean_56d_no_uplift === "number" ? test.mean_56d_no_uplift : null };
}

const MONTH_DAYS = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

/**
 * The cover the forecast used, read back from its own numbers (order-up-to = p50 × cover ÷ days + safety stock),
 * against the Supplier's lead days + order cycle now. Small p50s are too coarse to tell: left alone.
 */
function staleCover(l: BuyLine, days: number): boolean {
  if (l.leadDays === null || l.cycleDays === null || l.p50 < 1) return false;
  const used = ((l.orderUpTo - l.safetyStock) * days) / l.p50;
  const now = l.leadDays + l.cycleDays;
  return Math.abs(used - now) > Math.max(1, 0.05 * now);
}

function view(l: BuyLine, days: number): MonthlyPlanLine {
  // A Supplier who delivers once a month or less: the first order is the month's.
  const first = l.packs === 0 ? 0
    : (l.cycleDays ?? days) >= days ? l.packs
    : Math.min(l.packs, Math.ceil(Math.max(0, l.orderUpTo - (l.opening ?? 0)) / l.unitsPerPack - 1e-9));
  return {
    product: l.product, packs: l.packs, packLabel: l.packLabel, unitsPerPack: l.unitsPerPack, orderUnits: l.orderUnits,
    p50: l.p50, safetyStock: l.safetyStock, opening: l.opening, onHand: l.onHand, sellsBefore: l.sellsBefore, incoming: l.incoming,
    buyUnits: l.buyUnits, cost: l.cost, firstPacks: first,
    firstCost: l.unitCost === null ? null : round2(first * l.unitsPerPack * l.unitCost),
    staleCover: staleCover(l, days), why: l.why,
  };
}

export function monthlyPlanScreens(db: Db, clock: { today: () => string }): OwnerMonthlyPlan {
  const session = db.as(OWNER);
  return {
    async page(asked) {
      const today = clock.today();
      const month = asked ?? nextMonth(today);
      const salesFrom = await salesCountedFrom(session);
      const empty: MonthlyPlanPage = {
        month, today, refused: null, run: null, gap: { items: 0, units: 0 }, suppliers: [],
        salesFrom, salesStale: salesFrom !== null && addDays(salesFrom, 3) < today, staleCover: 0,
        totals: { items: 0, buying: 0, packs: 0, cost: 0, unpriced: 0, p50: 0 },
      };
      if (month < today.slice(0, 7)) return { ...empty, refused: "This month is over." };
      const run = await newestRun(session, month);
      if (!run) return { ...empty, refused: "No forecast is saved for this month yet." };
      let lines: BuyLine[];
      try {
        lines = await buyPlan(session, month, { today });
      } catch (error) {
        if (/has started/.test((error as Error).message)) return { ...empty, run: { id: run.id, asOf: run.asOf, ...scores(run.backtest) }, refused: "This month has started: the daily Buy list orders for it." };
        throw error;
      }
      const days = MONTH_DAYS(month);
      const groups = new Map<string | null, BuyLine[]>();
      for (const l of lines) groups.set(l.supplier, [...(groups.get(l.supplier) ?? []), l]);
      const suppliers = [...groups].map(([name, ls]): MonthlyPlanSupplier => {
        const buying = ls.filter((l) => l.packs > 0).map((l) => view(l, days));
        const lead = ls[0]!.leadDays;
        const due = lead === null || name === null ? null : addDays(`${month}-01`, -lead);
        // Past the day: still order today, but say when it comes (review r3 E2).
        const late = due !== null && due < today;
        return {
          name, leadDays: lead, cycleDays: ls[0]!.cycleDays,
          orderBy: due, late, arrives: late ? addDays(today, lead!) : null,
          buying: buying.sort((a, b) => (b.cost ?? 0) - (a.cost ?? 0) || b.packs - a.packs),
          smallNeed: ls.filter((l) => l.smallNeed).map((l) => view(l, days)),
          covered: ls.filter((l) => l.packs === 0 && !l.smallNeed).length,
          packs: buying.reduce((n, l) => n + l.packs, 0),
          cost: round2(buying.reduce((n, l) => n + (l.cost ?? 0), 0)),
          unpriced: buying.filter((l) => l.cost === null).length,
          firstPacks: buying.reduce((n, l) => n + l.firstPacks, 0),
          firstCost: round2(buying.reduce((n, l) => n + (l.firstCost ?? 0), 0)),
        };
      }).sort((a, b) => (a.name === null ? 1 : 0) - (b.name === null ? 1 : 0) || (a.orderBy ?? "").localeCompare(b.orderBy ?? "") || b.cost - a.cost);
      const short = lines.filter((l) => l.shortBefore > 0);
      return {
        month, today, refused: null,
        run: { id: run.id, asOf: run.asOf, ...scores(run.backtest) },
        totals: {
          items: lines.length,
          buying: suppliers.reduce((n, s) => n + s.buying.length, 0),
          packs: suppliers.reduce((n, s) => n + s.packs, 0),
          cost: round2(suppliers.reduce((n, s) => n + s.cost, 0)),
          unpriced: suppliers.reduce((n, s) => n + s.unpriced, 0),
          p50: Math.round(lines.reduce((n, l) => n + l.p50, 0)),
        },
        gap: { items: short.length, units: Math.round(short.reduce((n, l) => n + l.shortBefore, 0)) },
        salesFrom, salesStale: empty.salesStale,
        staleCover: lines.filter((l) => staleCover(l, days)).length,
        suppliers,
      };
    },
  };
}
