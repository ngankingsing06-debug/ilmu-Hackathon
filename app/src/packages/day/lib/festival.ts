/**
 * Festival stock in the shop (ticket real-shop/16): reads the sales history, stock, orders, prices and
 * the Owner's uplift answers, and hands them to the pure `festival-stock` package. The "CNY: what to stock"
 * screen and the Buy list's season buy both read `festivalStock`, so they show the same numbers.
 */
import { BAKERY_TIME_ZONE, type Session } from "../../db/index.js";
import { kitDemandFor } from "../../festival-kits/demand.js";
import { festivalKeyOf, sellingWindows, SHORT_NAME, type FestivalKey } from "../../festival-dates/index.js";
import { festivalSlug, trackedFestivals, type Blurb } from "../../festival-tracker/index.js";
import {
  explainItem, itemKind, MIN_WINDOW_COVERAGE, noKits, planFestivalOrder, predictFestivalDemand, shortDay, units,
  type DayDemand, type DayRange, type FestivalOrder, type ItemDemand, type ItemKind, type ItemSales, type Phrase,
} from "../../festival-stock/index.js";
import { retailDemand, type ProductDay } from "../../forecast/index.js";
import { salesFor } from "../../sales/index.js";
import { addDays, daysWithoutReceipts, sameCategory, upliftOn, type Uplift } from "./retail-days.js";

/**
 * Units of a product the published Festival Kits will sell in a window. By default the published kits
 * (ticket real-shop/15's `kitDemandFor(session).expectedKitDemand`), so the "what to stock" list and the
 * Buy list's season buy read the same kit numbers; tests may pass their own.
 */
export type ShopKitDemand = (productId: number, window: DayRange) => number | Promise<number>;

/** Festivals whose selling weeks start within this many days (or have started) are coming up: 8 weeks, as ticket 15's alert. */
export const LOOKAHEAD_DAYS = 56;
/** An item the festival raises by at least this much (or sells only then) is bought for the season; the rest stay on their cycle. */
export const RAISED = 1.1;

/** A festival coming up, for the Buy list's cards and the season buy. */
export interface FestivalSeason {
  /** As the screens say it: the Owner's uplift name when there is one, else the short name ("CNY"). */
  festival: string;
  /** "cny", "raya", … or the code of a festival the holiday list brought ("valentines-day"). */
  key: string | null;
  day1: string | null;
  /** The selling weeks (or the Owner's uplift days when the festival is not in the sales history). */
  from: string;
  until: string;
  /** Last year's selling weeks were imported (at least half their days). */
  inHistory: boolean;
  /** The Owner's uplift rows for it (setup day 8). */
  categories: string[];
  factors: number[];
  /** What ILMU wrote for it from the holiday list (festival-tracker); null for a date from the built-in calendar. */
  look: FestivalLook | null;
}

/** A tracked festival's card: its icon, one line in each language, and whether its date may still move. */
export interface FestivalLook {
  /** The festival's name in each language (ILMU's). */
  names: Blurb;
  icon: string;
  blurb: Blurb;
  tentative: boolean;
  /** The date before the list moved it, until the Owner ticks the new one. */
  movedFrom: string | null;
  confirmed: boolean;
}

export interface FestivalStockItem {
  productId: number;
  product: string;
  /** The stock item (what is ordered). */
  item: string;
  ingredientId: number;
  unit: string;
  category: string | null;
  supplier: string | null;
  kind: ItemKind;
  /** Days it keeps; null when it does not go off. */
  shelfDays: number | null;
  /** The festival raises it (uplift ≥ 1.1 or sold only then): the season buy covers it; otherwise it stays on its cycle. */
  raised: boolean;
  demand: ItemDemand;
  order: FestivalOrder;
  stock: number;
  onOrder: number;
  packSize: number;
  lead: number;
  /** The first order's demand by day (from `from`): the Buy list orders exactly this. */
  firstLines: { date: string; quantity: number }[];
  phrases: Phrase[];
  /** One plain line (English). */
  text: string;
  /** How the Buy list's line starts when the season buy is open. */
  note: string;
}

export interface FestivalStock {
  festival: string;
  key: string;
  day1: string;
  /** The selling weeks predicted, and last year's (null when not in the sales history). */
  window: DayRange;
  lastYear: DayRange | null;
  inHistory: boolean;
  /** The whole shop's sales against the same weeks last year; null without the history. */
  shopTrend: number | null;
  today: string;
  /** The first day the orders cover, and the last day the POS imports cover. */
  from: string;
  salesTo: string | null;
  /** Raised items first (largest expected demand first), then the rest. */
  items: FestivalStockItem[];
}

const DAY = `(r.sold_at at time zone '${BAKERY_TIME_ZONE}')::date`;

async function upliftRows(session: Session, from: string): Promise<Uplift[]> {
  return (await session.query<Uplift>(
    `select festival, category, from_day as from, to_day as to, factor from festive_uplifts where to_day >= $1 order by from_day, id`,
    [from],
  )).map((u) => ({ ...u, factor: Number(u.factor) }));
}

const yearOf = (date: string) => Number(date.slice(0, 4));

interface Window { festival: string; day1: string; from: string; to: string; name: string; look: FestivalLook | null }

/** Which festival a name means: one of the six the code knows, or the code a tracked festival got from its name. */
const keyOf = (name: string): string | null => festivalKeyOf(name) ?? festivalSlug(name);

/**
 * Selling windows of the years around `date`: the festivals tracked from the holiday list (festival-tracker, user
 * 2026-12-07), and the built-in calendar for a festival and year the list has not given yet. Only the Owner's
 * session reads the tracked ones.
 */
async function windowsAround(session: Session, date: string): Promise<Window[]> {
  const builtIn: Window[] = sellingWindows(yearOf(date) - 3, yearOf(date) + 1).map((w) => ({ ...w, name: SHORT_NAME[w.festival as FestivalKey], look: null }));
  if (session.actor.role !== "owner") return builtIn;
  const tracked: Window[] = (await trackedFestivals(session, { from: `${yearOf(date) - 3}-01-01`, to: `${yearOf(date) + 1}-12-31` })).map((f) => ({
    festival: f.key, day1: f.day1, from: f.from, to: f.to, name: f.name,
    look: { names: f.names, icon: f.icon, blurb: f.blurb, tentative: f.tentative, movedFrom: f.movedFrom, confirmed: f.confirmed },
  }));
  const has = (w: Window) => tracked.some((t) => t.festival === w.festival && yearOf(t.day1) === yearOf(w.day1));
  return [...builtIn.filter((w) => !has(w)), ...tracked].sort((a, b) => a.day1.localeCompare(b.day1) || a.festival.localeCompare(b.festival));
}

/** The next selling window of `key` not over on `from`, and the one before it. */
function occurrences(key: string, from: string, windows: Window[]) {
  const mine = windows.filter((w) => w.festival === key);
  const next = mine.find((w) => w.to >= from) ?? null;
  const prev = next ? mine.filter((w) => w.day1 < next.day1).at(-1) ?? null : null;
  return { next, prev };
}

async function openDays(session: Session, range: DayRange): Promise<Set<string>> {
  return new Set(await salesFor(session).datesWithSales(range));
}

const covered = (open: Set<string>, w: DayRange) => {
  let n = 0;
  let k = 0;
  for (let d = w.from; d <= w.to; d = addDays(d, 1), n++) if (open.has(d)) k++;
  return n > 0 && k >= MIN_WINDOW_COVERAGE * n;
};

/** Festivals coming up on `from`: the calendar's within LOOKAHEAD_DAYS, and every season the Owner gave an uplift for. */
export async function festivalSeasons(session: Session, { from }: { from: string }): Promise<FestivalSeason[]> {
  const windows = await windowsAround(session, from);
  const rows = await upliftRows(session, from);
  const out: FestivalSeason[] = [];
  const add = async (season: Omit<FestivalSeason, "inHistory">) => {
    const prev = season.key ? occurrences(season.key, from, windows).prev : null;
    out.push({ ...season, inHistory: prev ? covered(await openDays(session, prev), prev) : false });
  };
  const named = new Map<string, Uplift[]>();
  for (const r of rows) named.set(r.festival, [...(named.get(r.festival) ?? []), r]);
  for (const w of windows) {
    if (w.to < from || w.from > addDays(from, LOOKAHEAD_DAYS)) continue;
    if (out.some((s) => s.key === w.festival)) continue;
    const name = [...named.keys()].find((n) => keyOf(n) === w.festival);
    const mine = name ? named.get(name)! : [];
    if (name) named.delete(name);
    await add({ festival: name ?? w.name, key: w.festival, day1: w.day1, from: w.from, until: mine.length ? maxTo(mine) : w.to, ...owner(mine), look: w.look });
  }
  for (const [name, mine] of named) {
    const key = keyOf(name);
    const next = key ? occurrences(key, from, windows).next : null;
    await add({ festival: name, key: next ? key : null, day1: next?.day1 ?? null, from: mine.map((u) => u.from).sort()[0]!, until: maxTo(mine), ...owner(mine), look: next?.look ?? null });
  }
  return out.sort((a, b) => a.until.localeCompare(b.until) || a.festival.localeCompare(b.festival));
}

const maxTo = (rows: Uplift[]) => rows.map((u) => u.to).sort().at(-1)!;
const owner = (rows: Uplift[]) => ({ categories: [...new Set(rows.map((u) => u.category))], factors: [...new Set(rows.map((u) => u.factor))].sort((a, b) => a - b) });

/** Which coming festival a name (or key) means: the Owner's name, the short name or the key. */
export function findSeason(seasons: FestivalSeason[], name: string): FestivalSeason | null {
  const exact = seasons.find((s) => s.festival === name || s.key === name);
  if (exact) return exact;
  const key = festivalKeyOf(name);
  return key ? seasons.find((s) => s.key === key) ?? null : null;
}

/**
 * How much of each stocked item to have for a festival (ticket real-shop/16). Owner only. `today` is the
 * day of the decision: orders cover from tomorrow and arrive after each Supplier's lead days.
 */
export async function festivalStock(
  session: Session,
  { closeMinute, today, festival, kitDemand = kitDemandFor(session).expectedKitDemand }: { closeMinute: number; today: string; festival: string; kitDemand?: ShopKitDemand },
): Promise<FestivalStock | null> {
  if (session.actor.role !== "owner") throw new Error("Only the Owner sees festival stock");
  const from = addDays(today, 1);
  const season = findSeason(await festivalSeasons(session, { from }), festival);
  if (!season?.key) return null;
  const windows = await windowsAround(session, from);
  const { next, prev } = occurrences(season.key, from, windows);
  if (!next) return null;
  const sales = salesFor(session, { retail: true });
  const salesTo = await sales.coveredUntil();
  const asOf = salesTo === null ? from : addDays(salesTo, 1);
  const inHistory = season.inHistory && prev !== null;
  const rows = (await upliftRows(session, from)).filter((u) => keyOf(u.festival) === season.key || u.festival === season.festival);
  // Not in the history: the Owner's uplift days are the season (ticket 08's banner); else the calendar's weeks.
  const window: DayRange = !inHistory && rows.length ? { from: rows.map((u) => u.from).sort()[0]!, to: maxTo(rows) } : { from: next.from, to: next.to };
  const lastYear = inHistory ? { from: prev!.from, to: prev!.to } : null;

  // Two years of daily units and purchase lines, for every product (others give category and shop figures).
  const historyFrom = [addDays(asOf, -26 * 7 - 364), ...(lastYear ? [addDays(lastYear.from, -12 * 7)] : [])].sort()[0]!;
  const range = { from: historyFrom, to: addDays(asOf, -1) };
  const open = await openDays(session, range);
  const daily = await session.query<{ product_id: number; day: string; units: number; lines: number }>(
    `select l.product_id, ${DAY} as day, sum(l.quantity) as units, count(*)::int as lines
     from sales_lines l join sales_receipts r on r.id = l.receipt_id
     where ${DAY} between $1 and $2 and l.quantity > 0 group by 1, 2`,
    [range.from, range.to],
  );
  const stockOuts = await sales.stockOutDays(range);
  const products = await session.query<{ id: number; name: string; category: string | null }>(`select id, name, category from products order by name`);
  const byProduct = new Map<number, { units: Map<string, number>; lines: Map<string, number> }>();
  for (const row of daily) {
    const p = byProduct.get(Number(row.product_id)) ?? { units: new Map(), lines: new Map() };
    p.units.set(row.day, Number(row.units));
    p.lines.set(row.day, Number(row.lines));
    byProduct.set(Number(row.product_id), p);
  }
  const seriesOf = (p: { id: number; name: string; category: string | null }): ItemSales => {
    const out = new Set(stockOuts.get(p.name) ?? []);
    const sold = byProduct.get(Number(p.id));
    const days = new Map<string, number>();
    const lines = new Map<string, number>();
    for (const d of open) {
      if (out.has(d)) continue;
      days.set(d, sold?.units.get(d) ?? 0);
      lines.set(d, sold?.lines.get(d) ?? 0);
    }
    return { id: Number(p.id), name: p.name, category: p.category, days, lines };
  };

  const items = await session.query<{
    productId: number; product: string; category: string | null; price: number | null; ingredientId: number; item: string; unit: string;
    shelfDays: number | null; supplier: string | null; lead: number | null; packSize: number; cost: number | null; onHand: number;
  }>(
    `select p.id as "productId", p.name as product, p.category, p.price, i.id as "ingredientId", i.name as item, i.unit,
            i.usual_shelf_days as "shelfDays", s.name as supplier, s.lead_days as lead,
            coalesce((select min(si.units_per_pack) from supplier_items si where si.ingredient_id = i.id and si.supplier_id = i.default_supplier_id), i.pack_size) as "packSize",
            (select sp.unit_price from supplier_prices sp where sp.ingredient_id = i.id and sp.supplier_id = i.default_supplier_id order by sp.quoted_on desc limit 1) as cost,
            coalesce((select sum(m.quantity) from stock_movements m where m.ingredient_id = i.id), 0) as "onHand"
     from products p join ingredients i on i.id = p.stock_item_id left join suppliers s on s.id = i.default_supplier_id
     order by p.name`,
  );
  const linkedIds = new Set(items.map((i) => Number(i.productId)));
  const kits = new Map<number, number>();
  for (const i of items) kits.set(Number(i.productId), Math.max(0, Number(await kitDemand(Number(i.productId), { from: window.from < from ? from : window.from, to: window.to })) || 0));
  // A season already under way: only its days still to come.
  const ahead: DayRange = { from: window.from < from ? from : window.from, to: window.to };
  const prediction = predictFestivalDemand({
    festival: season.festival, thisYear: ahead, lastYear, festivalWindows: windows, asOf,
    items: products.filter((p) => linkedIds.has(Number(p.id))).map(seriesOf),
    others: products.filter((p) => !linkedIds.has(Number(p.id))).map(seriesOf),
    ownerUplift: (category) => {
      const mine = rows.filter((u) => sameCategory(u.category, category));
      return mine.length ? Math.max(...mine.map((u) => u.factor)) : null;
    },
    kitDemand: (productId) => kits.get(productId) ?? 0,
  });

  // Normal days before the window: the Buy list's own forecast (8 weeks, zero-filled, festive days and the Owner's uplifts).
  const modelRange = { from: addDays(from, -70), to: addDays(from, -1) };
  const history = new Map<string, ProductDay[]>();
  for (const d of await sales.history(modelRange)) history.set(d.product, [...(history.get(d.product) ?? []), { date: d.date, produced: d.produced, producedIsEstimate: d.producedIsEstimate, sales: d.sales }]);
  const missing = await daysWithoutReceipts(sales, modelRange);
  const modelStockOuts = await sales.stockOutDays(modelRange);
  const projectFrom = salesTo === null ? from : [addDays(salesTo, 1), addDays(from, -70)].sort().at(-1)!;
  const uplifts = await upliftRows(session, projectFrom);
  const festive = new Map(
    (await session.query<{ day: string; factor: number }>(`select day, factor from festive_days where day >= $1`, [projectFrom])).map((f) => [f.day, Number(f.factor)]),
  );
  const held = new Map((await session.query<{ product_id: number; held: number }>(`select product_id, held from online_reserved($1::timestamptz)`, [`${today}T23:59:59+08:00`]))
    .map((h) => [Number(h.product_id), Number(h.held)]));
  const onOrder = new Map((await session.query<{ ingredient_id: number; quantity: number }>(
    `select l.ingredient_id, sum(l.quantity) as quantity from purchase_order_lines l join purchase_orders o on o.id = l.order_id
     where o.status in ('confirmed', 'sent') and o.deliver_on between $1 and $2 group by 1`,
    [from, window.to],
  )).map((r) => [Number(r.ingredient_id), Number(r.quantity)]));

  const result: FestivalStockItem[] = items.map((row) => {
    const d = prediction.items.find((x) => x.id === Number(row.productId))!;
    const model = retailDemand({ history: history.get(row.product) ?? [], asOf: from, missingDates: [...missing, ...(modelStockOuts.get(row.product) ?? [])], options: { closeMinute } });
    const normal = (day: string): DayDemand => {
      const m = model.on(day);
      const f = (festive.get(day) ?? 1) * upliftOn(uplifts, row.category, day);
      return { mean: m.mean * f, variance: m.variance * f * f };
    };
    const demandOn = (day: string): DayDemand => (day < window.from ? normal(day) : day <= window.to ? { mean: d.daily, variance: d.dailyVariance } : { mean: d.after, variance: normal(day).variance });
    let soldSince = 0;
    for (let day = projectFrom; day < from; day = addDays(day, 1)) soldSince += normal(day).mean;
    const stock = Math.max(0, Number(row.onHand) - soldSince - (held.get(Number(row.productId)) ?? 0));
    const lead = row.lead ?? 1;
    const shelfDays = row.shelfDays === null ? null : Number(row.shelfDays);
    const packSize = Number(row.packSize);
    const kind = itemKind({ festivalOnly: d.source === "festival-only", shelfDays });
    const order = planFestivalOrder({
      kind, from, arrives: addDays(today, lead), lead, window, demandOn, shelfDays,
      price: row.price === null ? null : Number(row.price), cost: row.cost === null ? null : Number(row.cost),
      stock, onOrder: onOrder.get(Number(row.ingredientId)) ?? 0, packSize,
    });
    // The first order's demand by day: the normal days, then the festival's, up to what the first order brings.
    const firstLines: { date: string; quantity: number }[] = [];
    let left = order.first;
    for (let day = from; left > 1e-9 && day <= window.to; day = addDays(day, 1)) {
      const q = Math.min(left, demandOn(day).mean);
      if (q > 0) firstLines.push({ date: day, quantity: q });
      left -= q;
    }
    if (left > 1e-9) firstLines.push({ date: firstLines.at(-1)?.date ?? from, quantity: left });
    const raised = d.expected > 0 && (d.source === "festival-only" || (d.uplift ?? 1) >= RAISED);
    const { phrases, text } = explainItem(d, order, { festival: season.festival, unit: row.unit, from: ahead.from, until: window.to, shelfDays, packSize });
    return {
      productId: Number(row.productId), product: row.product, item: row.item, ingredientId: Number(row.ingredientId), unit: row.unit, category: row.category,
      supplier: row.supplier, kind, shelfDays, raised, demand: d, order, stock, onOrder: onOrder.get(Number(row.ingredientId)) ?? 0, packSize, lead, firstLines,
      phrases, text, note: buyNote(season.festival, window.to, d, order, shelfDays),
    };
  });
  result.sort((a, b) => Number(b.raised) - Number(a.raised) || b.demand.expected - a.demand.expected || a.product.localeCompare(b.product));
  return {
    festival: season.festival, key: season.key, day1: next.day1, window, lastYear, inHistory: prediction.inHistory, shopTrend: prediction.shopTrend,
    today, from, salesTo, items: result,
  };
}

/** The start of a season-buy line on the Buy list (the line's own arithmetic follows it). */
function buyNote(festival: string, until: string, d: ItemDemand, o: FestivalOrder, shelfDays: number | null): string {
  const sure = `${Math.round(o.level * 100)}% sure`;
  const basis = d.source === "owner" ? `with your ×${d.uplift} uplift`
    : d.source === "festival-only" ? `sold only at ${festival} last time${d.trendSource === "recent" ? "" : `, ${trendWords(d.trend)}`}`
    : `last ${festival} ×${Math.round(d.uplift! * 10) / 10}${d.trendSource === "recent" ? "" : `, ${trendWords(d.trend)}`}`;
  const cap = o.capped ? `, no more than sells in ${shelfDays} days` : "";
  const topUp = o.topUp ? `; top up about ${units(o.topUp.quantity)} on ${shortDay(o.topUp.orderOn)}` : "";
  return `${festival} season buy to ${shortDay(until)} ${basis}, ${sure}${cap}${topUp}`;
}

const trendWords = (t: number) => {
  const p = Math.round((t - 1) * 100);
  return p === 0 ? "level with last year" : p > 0 ? `+${p}% on last year` : `−${-p}% on last year`;
};
