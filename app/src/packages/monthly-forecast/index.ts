/**
 * Monthly demand forecast and buy plan (result/demand-forecast/README.md).
 *
 * The model runs in Python on an export of this database (`./export.ts`); its forecast is saved here with
 * `saveForecastRun`. What to buy is worked out when the plan is read, against the stock ledger as it is then:
 * buy = forecast (p50) + safety stock − stock expected on the 1st, rounded up to the Supplier's pack. Owner only,
 * like prices.
 */
import { BAKERY_TIME_ZONE, type Session } from "../db/index.js";

export interface ForecastLine {
  /** The product's name as in `products.name`. */
  product: string;
  /** YYYY-MM. */
  month: string;
  /** Middle of the month's forecast, retail + trade, in selling units. */
  p50: number;
  retailP50: number;
  /** Kept against a forecast miss until the next delivery can arrive (lead days + order cycle). */
  safetyStock: number;
  /** Demand until the next delivery + safety stock: the month's first order fills up to this. */
  orderUpTo: number;
  /** 0 < level < 1, e.g. 0.95 for an A item. */
  serviceLevel: number;
  /** One line a person can read: where the number comes from. */
  why: string;
}

export interface ForecastRun {
  /** YYYY-MM-DD: the last day of sales the model saw. */
  asOf: string;
  source: string;
  method: Record<string, unknown>;
  backtest: Record<string, unknown>;
  lines: ForecastLine[];
}

export interface SavedRun {
  runId: number;
  lines: number;
  /** Names in the forecast that are not products of this shop: left out. */
  unknownProducts: string[];
}

export interface BuyLine {
  product: string;
  month: string;
  runId: number;
  /** The product's default Supplier through its stock item; null when none is set up. */
  supplier: string | null;
  leadDays: number | null;
  cycleDays: number | null;
  p50: number;
  safetyStock: number;
  orderUpTo: number;
  /** From the stock ledger now; null when the product has no stock item (nothing to subtract). */
  onHand: number | null;
  /** Forecast sales between the last day the POS imports cover and the 1st of the month: not in the ledger yet. */
  sellsBefore: number;
  /** What sells before the 1st beyond on hand + incoming: still to be bought before the month (the daily Buy list). */
  shortBefore: number;
  /** Confirmed or sent purchase orders not received yet, due by the end of the month. */
  incoming: number;
  /** What should be on the shelf on the 1st: on hand − sells before + incoming, never below 0; null without a stock item. */
  opening: number | null;
  /** p50 + safety stock − opening, never below 0. */
  buyUnits: number;
  /** The Supplier's pack; 1 (by the unit) when no pack is known. */
  unitsPerPack: number;
  packLabel: string | null;
  packs: number;
  orderUnits: number;
  /** True when the month needs less than a quarter of one pack: no pack is bought, buy one only if a customer asks. */
  smallNeed: boolean;
  /** The newest price per unit any Supplier gave for the item (supplier_prices); null when none is known. */
  unitCost: number | null;
  /** orderUnits × unitCost, rounded to sen; null when the price is not known. */
  cost: number | null;
  why: string;
}

/** A pack is not bought for a need under this share of it: the pack would last four months or more. */
export const SMALL_NEED_SHARE = 0.25;

/** Larger than any real month's units, and inside the database's numeric(14,3). */
const MAX_UNITS = 1e9;
/** A load may name a few products the shop no longer has; more than this share means the wrong shop or file. */
const MAX_UNKNOWN_SHARE = 0.05;

const MONTH = /^\d{4}-(0[1-9]|1[0-2])$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

function check(line: ForecastLine, i: number): void {
  const where = `forecast line ${i + 1} (${line.product})`;
  if (!MONTH.test(line.month)) throw new Error(`${where}: month must be YYYY-MM, got "${line.month}"`);
  for (const key of ["p50", "retailP50", "safetyStock", "orderUpTo"] as const) {
    if (!Number.isFinite(line[key]) || line[key] < 0) throw new Error(`${where}: ${key} must be a number >= 0`);
    if (line[key] > MAX_UNITS) throw new Error(`${where}: ${key} is ${line[key]}, more than ${MAX_UNITS} units`);
  }
  if (line.retailP50 > line.p50 + 1e-3) throw new Error(`${where}: retailP50 is more than p50`);
  if (!(line.serviceLevel > 0 && line.serviceLevel < 1)) throw new Error(`${where}: serviceLevel must be between 0 and 1`);
  if (!line.why.trim() || line.why.length > 500) throw new Error(`${where}: why must be 1 to 500 characters`);
}

const shopToday = () => new Date().toLocaleDateString("en-CA", { timeZone: BAKERY_TIME_ZONE });

/**
 * Save one forecast in one transaction: a bad line saves nothing. Refused: a forecast from the future (it would
 * win over every later run), the same product twice in a month, and a file whose products are mostly not this
 * shop's (more than 5% unknown, unless `allowUnknown`; never an empty run).
 */
export async function saveForecastRun(
  session: Session, run: ForecastRun, options: { today?: string; allowUnknown?: boolean } = {},
): Promise<SavedRun> {
  if (!DAY.test(run.asOf)) throw new Error(`asOf must be YYYY-MM-DD, got "${run.asOf}"`);
  const today = options.today ?? shopToday();
  if (run.asOf > today) throw new Error(`asOf ${run.asOf} is after today (${today}): a forecast cannot have seen future sales`);
  run.lines.forEach(check);
  const seen = new Set<string>();
  for (const l of run.lines) {
    const key = `${l.product}|${l.month}`;
    if (seen.has(key)) throw new Error(`${l.product} appears twice for ${l.month}: nothing saved`);
    seen.add(key);
  }
  return session.transaction(async (tx) => {
    const names = [...new Set(run.lines.map((l) => l.product))];
    const known = await tx.query<{ id: number; name: string }>(`select id, name from products where name = any($1::text[])`, [names]);
    const idOf = new Map(known.map((p) => [p.name, p.id]));
    const unknown = names.filter((n) => !idOf.has(n));
    if (!known.length) throw new Error(`none of the ${names.length} products is in this shop: nothing saved (wrong shop or file?)`);
    if (unknown.length > MAX_UNKNOWN_SHARE * names.length && !options.allowUnknown) {
      throw new Error(`${unknown.length} of ${names.length} products are not in this shop (e.g. ${unknown.slice(0, 3).join(", ")}): nothing saved. Load with allowUnknown to save the rest`);
    }
    const [saved] = await tx.query<{ id: number }>(
      `insert into forecast_runs (as_of, source, method, backtest) values ($1, $2, $3::jsonb, $4::jsonb) returning id`,
      [run.asOf, run.source, JSON.stringify(run.method), JSON.stringify(run.backtest)],
    );
    const lines = run.lines.filter((l) => idOf.has(l.product));
    if (lines.length) {
      await tx.query(
        `insert into forecast_lines (run_id, product_id, month, p50, retail_p50, safety_stock, order_up_to, service_level, why)
         select $1, product_id, (month || '-01')::date, p50, retail_p50, safety_stock, order_up_to, service_level, why
         from unnest($2::bigint[], $3::text[], $4::numeric[], $5::numeric[], $6::numeric[], $7::numeric[], $8::numeric[], $9::text[])
           as l (product_id, month, p50, retail_p50, safety_stock, order_up_to, service_level, why)`,
        [saved!.id, lines.map((l) => idOf.get(l.product)), lines.map((l) => l.month), lines.map((l) => l.p50),
          lines.map((l) => l.retailP50), lines.map((l) => l.safetyStock), lines.map((l) => l.orderUpTo),
          lines.map((l) => l.serviceLevel), lines.map((l) => l.why)],
      );
    }
    return { runId: saved!.id, lines: lines.length, unknownProducts: unknown };
  });
}

/** Take a run back (a wrong file, a bad model): its lines go with it, and older runs count again. */
export async function retireForecastRun(session: Session, runId: number): Promise<{ lines: number }> {
  return session.transaction(async (tx) => {
    const [n] = await tx.query<{ lines: number }>(`select count(*)::int as lines from forecast_lines where run_id = $1`, [runId]);
    const gone = await tx.query(`delete from forecast_runs where id = $1 returning id`, [runId]);
    if (!gone.length) throw new Error(`there is no forecast run ${runId}`);
    return { lines: n!.lines };
  });
}

const MONTH_DAYS = (month: string) => new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
const nextMonth = (month: string) => {
  const d = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};

/**
 * What to buy for `month` (YYYY-MM) from the newest forecast that covers it, by Supplier and product.
 *
 * The 1st of the month is what matters, not today: opening stock = the ledger now − what the forecast says sells
 * between the last day the POS imports cover and the 1st (pro rata from the stored months) + purchase orders
 * already confirmed or sent and due by the end of the month. `today` is used only when no sales were imported.
 */
export async function buyPlan(session: Session, month: string, options: { today?: string } = {}): Promise<BuyLine[]> {
  if (!MONTH.test(month)) throw new Error(`month must be YYYY-MM, got "${month}"`);
  if (options.today !== undefined && !DAY.test(options.today)) throw new Error(`today must be YYYY-MM-DD, got "${options.today}"`);
  const rows = await session.query<Omit<BuyLine, "buyUnits" | "packs" | "orderUnits" | "unitsPerPack" | "sellsBefore" | "shortBefore" | "opening" | "smallNeed" | "cost"> & { unitsPerPack: number | null; productId: number }>(
    `with newest as (
       -- Per product: a newer run that covers only some products must not hide the others.
       select distinct on (f.product_id) f.run_id, f.product_id from forecast_lines f join forecast_runs r on r.id = f.run_id
       where f.month = ($1 || '-01')::date order by f.product_id, r.as_of desc, r.id desc
     )
     select p.id as "productId", p.name as product, $1 as month, f.run_id as "runId", s.name as supplier, s.lead_days as "leadDays",
            s.order_cycle_days as "cycleDays", f.p50, f.safety_stock as "safetyStock", f.order_up_to as "orderUpTo",
            case when p.stock_item_id is null then null
                 else coalesce((select sum(m.quantity) from stock_movements m where m.ingredient_id = p.stock_item_id), 0)
            end as "onHand",
            case when p.stock_item_id is null then 0
                 else coalesce((select sum(l.quantity) from purchase_order_lines l join purchase_orders o on o.id = l.order_id
                                where l.ingredient_id = p.stock_item_id and o.status in ('confirmed', 'sent')
                                  and o.deliver_on < (($1 || '-01')::date + interval '1 month')), 0)
            end as incoming,
            coalesce(si.units_per_pack, i.pack_size) as "unitsPerPack", si.pack_label as "packLabel", f.why,
            (select sp.unit_price::float8 from supplier_prices sp where sp.ingredient_id = i.id
             order by sp.quoted_on desc, sp.id desc limit 1) as "unitCost"
     from forecast_lines f
     join newest n on n.run_id = f.run_id and n.product_id = f.product_id
     join products p on p.id = f.product_id
     left join ingredients i on i.id = p.stock_item_id
     left join suppliers s on s.id = i.default_supplier_id
     left join lateral (
       select x.units_per_pack, x.pack_label from supplier_items x
       where x.ingredient_id = i.id and x.supplier_id = s.id order by x.id limit 1
     ) si on true
     where f.month = ($1 || '-01')::date
     order by s.name nulls last, p.name`,
    [month],
  );
  const sellsBefore = await salesBefore(session, month, options.today);
  return rows.map(({ productId, ...r }) => {
    const unitsPerPack = r.unitsPerPack && r.unitsPerPack > 0 ? r.unitsPerPack : 1;
    const before = round3(sellsBefore(productId, r.p50));
    const left = r.onHand === null ? null : round3(r.onHand - before + r.incoming);
    const opening = left === null ? null : Math.max(0, left);
    const buyUnits = Math.max(0, round3(r.p50 + r.safetyStock - (opening ?? 0)));
    const smallNeed = buyUnits > 0 && unitsPerPack > 1 && buyUnits < SMALL_NEED_SHARE * unitsPerPack;
    // Round up, but 84.0000001 units of a 12-pack is still 7 packs; and 0 is 0, not -0.
    const packs = buyUnits > 0 && !smallNeed ? Math.ceil(buyUnits / unitsPerPack - 1e-9) : 0;
    const unitCost = r.unitCost === null ? null : Number(r.unitCost);
    const cost = unitCost === null ? null : Math.round(packs * unitsPerPack * unitCost * 100) / 100;
    return { ...r, unitsPerPack, sellsBefore: before, shortBefore: left === null ? 0 : Math.max(0, -left), opening, buyUnits, packs, orderUnits: packs * unitsPerPack, smallNeed, unitCost, cost };
  });
}

/** The day after the last imported sale (YYYY-MM-DD), or null when no sale is imported. */
export async function salesCountedFrom(session: Session): Promise<string | null> {
  const [last] = await session.query<{ day: string | null }>(
    `select to_char(max(sold_at at time zone $1) + interval '1 day', 'YYYY-MM-DD') as day from sales_receipts`, [BAKERY_TIME_ZONE],
  );
  return last?.day ?? null;
}

/** The newest forecast run that covers `month` (the one most of the plan's lines come from), or null. */
export async function newestRun(session: Session, month: string): Promise<{ id: number; asOf: string; madeAt: string; backtest: Record<string, unknown> } | null> {
  if (!MONTH.test(month)) throw new Error(`month must be YYYY-MM, got "${month}"`);
  const [row] = await session.query<{ id: number; asOf: string; madeAt: string; backtest: Record<string, unknown> }>(
    `select r.id, to_char(r.as_of, 'YYYY-MM-DD') as "asOf", r.made_at::text as "madeAt", r.backtest from forecast_runs r
     where exists (select 1 from forecast_lines f where f.run_id = r.id and f.month = ($1 || '-01')::date)
     order by r.as_of desc, r.id desc limit 1`,
    [month],
  );
  return row ? { ...row, id: Number(row.id) } : null;
}

/**
 * Forecast sales from the day after the last imported sale up to the 1st of `month`, per product. Each month in
 * between uses its own newest forecast, pro rata by days; a month with no forecast uses the target month's.
 */
async function salesBefore(session: Session, month: string, today?: string): Promise<(productId: number, targetP50: number) => number> {
  const [last] = await session.query<{ day: string | null }>(
    `select to_char(max(sold_at at time zone $1) + interval '1 day', 'YYYY-MM-DD') as day from sales_receipts`, [BAKERY_TIME_ZONE],
  );
  const now = today ?? shopToday();
  const from = last?.day ?? now;
  // Started by the sales imported, or by the calendar when the imports stopped (review r3 E1): mid-month, a whole
  // month's plan would buy the days already gone.
  if (from > `${month}-01` || now > `${month}-01`) {
    throw new Error(`${month} has started (today ${now}, sales counted from ${from}): plan a month ahead; the daily Buy list orders for this one`);
  }
  const months: { month: string; days: number }[] = [];
  for (let m = from.slice(0, 7); m < month; m = nextMonth(m)) {
    const days = MONTH_DAYS(m);
    months.push({ month: m, days: m === from.slice(0, 7) ? days - Number(from.slice(8, 10)) + 1 : days });
  }
  if (!months.length) return () => 0;
  const rows = await session.query<{ productId: number; month: string; p50: number }>(
    `select distinct on (f.product_id, f.month) f.product_id as "productId", to_char(f.month, 'YYYY-MM') as month, f.p50
     from forecast_lines f join forecast_runs r on r.id = f.run_id
     where f.month = any($1::date[])
     order by f.product_id, f.month, r.as_of desc, r.id desc`,
    [months.map((m) => `${m.month}-01`)],
  );
  const p50 = new Map(rows.map((r) => [`${r.productId}|${r.month}`, Number(r.p50)]));
  const targetDays = MONTH_DAYS(month);
  return (productId, targetP50) =>
    months.reduce((sum, m) => {
      const monthP50 = p50.get(`${productId}|${m.month}`) ?? (targetP50 * MONTH_DAYS(m.month)) / targetDays;
      return sum + (monthP50 * m.days) / MONTH_DAYS(m.month);
    }, 0);
}

const round3 = (x: number) => Math.round(x * 1000) / 1000;
