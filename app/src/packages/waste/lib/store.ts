/**
 * Less waste on the shop's database (ticket real-shop/20). Owner only: the Owner's session reads costs and
 * prices; Staff's tasks are read for them here and carry dates and names only, never amounts or prices.
 */
import { BAKERY_TIME_ZONE, OWNER, type Db } from "../../db/index.js";
import { stockFor, type Lot } from "../../stock/index.js";
import { webSetsFor, type WebSet } from "../../web-sets/index.js";
import {
  amountOf, batchOutcome, DONATE_MIN_DAYS, netKg, pickupBy, RESCUE_DAYS, suggest,
  type Amount, type BatchOutcome, type Suggestion,
} from "./rules.js";

/** The basket pairs (ticket 10) a clearance set's partner is chosen from: the sets screen's mining. */
export interface PairsSource {
  weeks: number;
  rules: { from: string; to: string; both: number; score: number }[];
}

export interface WasteOptions {
  now: () => string;
  today: () => string;
  /** The shop's name, for the food bank message. */
  shop: string;
  partners?: () => Promise<PairsSource>;
}

export interface NearDateCard {
  productId: number;
  product: string;
  expiryDate: string;
  daysLeft: number;
  left: number;
  ratePerWeek: number;
  shelfPrice: number;
  unitCost: number | null;
  /** When the batch came in (the first lot of that date). */
  boughtOn: string | null;
  kgPerUnit: number | null;
  chilled: boolean;
  suggestion: Suggestion;
  /** The POS keys a clearance and a clearance set get (the Owner adds them in the POS). */
  keys: { clearance: string; set: string };
  /** The set partner's packs on the shelf, when a set is offered. */
  partnerInStock: number | null;
  dismissed: boolean;
  dismissedOn: string | null;
  /** One way per batch at a time: a clearance, a set, or a donation waiting for its pickup. null = free to choose. */
  handledBy: "clearance" | "set" | "donation" | null;
  clearing: { price: number; posKey: string; staffDone: boolean; startedOn: string } | null;
  set: { setId: number; partner: string; price: number; posKey: string | null } | null;
  donation: { offered: number; pickupBy: string; foodBank: string; staffDone: boolean } | null;
}

export interface FoodBank {
  name: string;
  whatsapp: string | null;
  leadDays: number;
}

export interface DonationDraft {
  productId: number;
  product: string;
  expiryDate: string;
  offered: number;
  kg: number | null;
  rm: number | null;
  pickupBy: string;
  foodBank: FoodBank;
  /** The prepared message the Owner sends from their own WhatsApp; Stockvia sends nothing to a food bank. */
  message: string;
  link: string;
  /** Already offered and waiting for the Owner's "Took N of M". */
  waiting: boolean;
}

export interface BatchStory {
  productId: number;
  product: string;
  expiryDate: string;
  kind: "clearance" | "set" | "donation";
  cameIn: number;
  boughtOn: string | null;
  unitCost: number | null;
  shelfPrice: number;
  clearancePrice: number | null;
  soldFullPrice: number;
  rescueSold: number;
  thrown: number;
  donated: number;
  remaining: number;
  expectedLeft: number;
  /** The day the forecast's expected left was taken (the first thing the Owner did for the batch). */
  expectedOn: string;
  ended: boolean;
  kgPerUnit: number | null;
  outcome: BatchOutcome;
}

export interface ThrownLine {
  product: string;
  expiryDate: string | null;
  amount: Amount;
}

export interface LessWaste {
  from: string;
  to: string;
  fewerThrown: Amount;
  clearance: Amount;
  sets: Amount;
  donated: Amount;
  thrown: Amount;
  thrownLines: ThrownLine[];
  clearanceSold: number;
  clearanceSoldKg: number;
  priceGivenUp: number;
  batches: BatchStory[];
}

export interface StaffTask {
  /** The record a Done or Handed over tap stamps; null for a pull (recorded in Stock rotation). */
  id: number | null;
  kind: "move" | "pickup" | "pull";
  product: string;
  expiryDate: string;
  posKey: string | null;
  foodBank: string | null;
  pickupBy: string | null;
  chilled: boolean;
}

export interface OwnerWaste {
  /** "Sell before it expires" (screen 48): batches within 5 days of their date, and those past it for Staff to pull. */
  nearDate(): Promise<NearDateCard[]>;
  /** "Clear all N": every pack of the date at one price, above cost; the POS key and the labels to print. */
  clear(productId: number, expiryDate: string): Promise<{ price: number; posKey: string; labels: number }>;
  notNow(productId: number, expiryDate: string): Promise<void>;
  /** "Make the set": a clearance set with the partner, on the shop page through the date. */
  makeSet(productId: number, expiryDate: string): Promise<WebSet>;
  foodBank(): Promise<FoodBank | null>;
  saveFoodBank(bank: FoodBank): Promise<void>;
  /** The prepared donation message (screen 49). */
  donation(productId: number, expiryDate: string): Promise<DonationDraft>;
  /** The Owner sends the message: the donation waits for the pickup, and Staff get the task. */
  offerDonation(productId: number, expiryDate: string): Promise<DonationDraft>;
  /** "Took N of M": N leave the shelf as donated; 0 = not collected, the batch is back on the list. */
  recordDonation(productId: number, expiryDate: string, taken: number): Promise<void>;
  /** "What happened to one batch" (screen 50). */
  batch(productId: number, expiryDate: string): Promise<BatchStory>;
  /** The "Less waste" card (screen 51): this month to yesterday (the whole of last month on the 1st). */
  lessWaste(): Promise<LessWaste>;
  /** The ESG summary by month, and each donation with its food bank and date. */
  esgCsv(): Promise<string>;
}

export interface StaffWaste {
  /** Today's tasks from the Owner (screen 52): dates and names only. */
  tasks(): Promise<StaffTask[]>;
  /** "Done" (moved to the clearance basket) or "Handed over" (the food bank collected). */
  done(id: number): Promise<void>;
}

const TZ = BAKERY_TIME_ZONE;
const PAST = "This batch is past its date: Staff record it thrown away. It is never sold, set or donated.";
/** A batch takes one way at a time, so nothing is counted twice. */
const ALREADY: Record<NonNullable<NearDateCard["handledBy"]>, string> = {
  clearance: "This batch is already on clearance",
  set: "This batch is already in a set on the shop page",
  donation: "This batch is already offered to the food bank",
};
const r2 = (n: number) => Math.round(n * 100) / 100;
const r3 = (n: number) => Math.round(n * 1000) / 1000;
const num = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const addDays = (date: string, n: number) => new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const localDay = (at: Date | string) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(at));
const monthDays = (date: string) => new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)), 0)).getUTCDate();
const key = (item: number, date: string) => `${item}|${date}`;

/** "Thu 10 Dec". */
export const shortDate = (date: string) =>
  new Intl.DateTimeFormat("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`)).replace(",", "");

/** CLR-BUTTER from "Butter 250 g": the first two words without digits or units, upper case. */
export function clearanceKey(product: string, prefix = "CLR"): string {
  const words = product.split(/\s+/).filter((w) => /^[A-Za-z]+$/.test(w) && !/^(g|kg|ml|l|pcs|x)$/i.test(w)).slice(0, 2);
  const body = (words.length ? words : ["ITEM"]).join("-").toUpperCase();
  return `${prefix}-${body}`.slice(0, 40);
}

interface Item {
  productId: number;
  product: string;
  price: number;
  stockItemId: number;
  ingredient: string;
  kgPerUnit: number | null;
  chilled: boolean;
}

interface Rescue {
  id: number;
  stockItemId: number;
  productId: number;
  expiryDate: string;
  kind: "clearance" | "set" | "donation";
  startedAt: string;
  unitsAtStart: number;
  expectedLeft: number;
  clearancePrice: number | null;
  posKey: string | null;
  setId: number | null;
  setPosKey: string | null;
  setPrice: number | null;
  setPartner: string | null;
  setLive: boolean;
  foodBank: string | null;
  offered: number | null;
  pickupBy: string | null;
  taken: number | null;
  recordedAt: string | null;
  staffDoneAt: string | null;
}

interface Received {
  cameIn: number;
  boughtOn: string;
  cost: number | null;
}

/** Everything one screen needs, read once. */
interface Snapshot {
  items: Item[];
  byProduct: Map<number, Item>;
  byIngredient: Map<string, Item>;
  lots: Lot[];
  received: Map<string, Received>;
  latestCost: Map<number, number | null>;
  rescues: Rescue[];
  dismissed: Map<string, string>;
}

export function wasteFor(db: Db, options: WasteOptions): { owner: OwnerWaste; staff(name: string): StaffWaste } {
  const o = db.as(OWNER);

  // Replaying the ledger is the slow read: once per screen (one instance serves one request), read again after a write here.
  let snap: Promise<Snapshot> | null = null;
  const snapshot = (): Promise<Snapshot> => (snap ??= read().catch((e: unknown) => {
    snap = null;
    throw e;
  }));
  const wrote = () => {
    snap = null;
  };

  async function read(): Promise<Snapshot> {
    const [items, lots, received, latest, rescues, dismissed] = await Promise.all([
      o.query<Record<string, unknown>>(
        `select p.id, p.name, p.price, p.stock_item_id, i.name as ingredient, w.weight_grams, coalesce(w.chilled, false) as chilled
         from products p join ingredients i on i.id = p.stock_item_id left join web_products w on w.product_id = p.id`),
      stockFor(o).lots(),
      o.query<Record<string, unknown>>(
        `select m.ingredient_id as item, m.expiry_date::text as date, sum(m.quantity) as came, min(m.occurred_at) as first,
                sum(m.quantity * l.unit_price) filter (where l.unit_price is not null) as paid,
                sum(m.quantity) filter (where l.unit_price is not null) as priced
         from stock_movements m left join delivery_lines l on l.id = m.delivery_line_id
         where m.kind = 'received' and m.expiry_date is not null group by 1, 2`),
      o.query<Record<string, unknown>>(
        `select i.id, coalesce(
           (select l.unit_price from delivery_lines l join deliveries d on d.id = l.delivery_id
            where l.ingredient_id = i.id and l.unit_price is not null order by d.received_at desc limit 1),
           (select p.unit_price from supplier_prices p where p.ingredient_id = i.id order by p.quoted_on desc limit 1)) as price
         from ingredients i`),
      o.query<Record<string, unknown>>(
        `select r.id, r.stock_item_id, r.product_id, r.expiry_date::text as expiry_date, r.kind, r.started_at, r.units_at_start, r.expected_left,
                r.clearance_price, r.pos_key, r.set_id, s.pos_key as set_pos_key, s.price as set_price, pb.name as set_partner,
                (s.id is not null and s.unpublished_at is null) as set_live, f.name as food_bank, r.offered, r.pickup_by, r.taken,
                r.recorded_at, r.staff_done_at
         from waste_rescues r left join web_sets s on s.id = r.set_id left join products pb on pb.id = s.item_b
         left join food_banks f on f.id = r.food_bank_id order by r.started_at, r.id`),
      o.query<{ item: number; date: string; at: Date }>(`select stock_item_id as item, expiry_date::text as date, dismissed_at as at from waste_dismissals`),
    ]);
    const list: Item[] = items.map((r) => ({
      productId: Number(r.id), product: String(r.name), price: Number(r.price), stockItemId: Number(r.stock_item_id), ingredient: String(r.ingredient),
      kgPerUnit: netKg(String(r.name), num(r.weight_grams)), chilled: r.chilled === true,
    }));
    return {
      items: list,
      byProduct: new Map(list.map((i) => [i.productId, i])),
      byIngredient: new Map(list.map((i) => [i.ingredient, i])),
      lots,
      received: new Map(received.map((r) => [key(Number(r.item), String(r.date)), {
        cameIn: Number(r.came), boughtOn: localDay(r.first as Date),
        cost: r.priced === null || Number(r.priced) === 0 ? null : r2(Number(r.paid) / Number(r.priced)),
      }])),
      latestCost: new Map(latest.map((r) => [Number(r.id), num(r.price)])),
      rescues: rescues.map((r) => ({
        id: Number(r.id), stockItemId: Number(r.stock_item_id), productId: Number(r.product_id), expiryDate: String(r.expiry_date),
        kind: r.kind as Rescue["kind"], startedAt: new Date(r.started_at as string).toISOString(), unitsAtStart: Number(r.units_at_start),
        expectedLeft: Number(r.expected_left), clearancePrice: num(r.clearance_price), posKey: (r.pos_key as string | null) ?? null,
        setId: num(r.set_id), setPosKey: (r.set_pos_key as string | null) ?? null, setPrice: num(r.set_price), setPartner: (r.set_partner as string | null) ?? null,
        setLive: r.set_live === true, foodBank: (r.food_bank as string | null) ?? null, offered: num(r.offered),
        pickupBy: r.pickup_by ? new Date(r.pickup_by as string).toISOString() : null, taken: num(r.taken),
        recordedAt: r.recorded_at ? new Date(r.recorded_at as string).toISOString() : null,
        staffDoneAt: r.staff_done_at ? new Date(r.staff_done_at as string).toISOString() : null,
      })),
      dismissed: new Map(dismissed.map((d) => [key(Number(d.item), d.date), localDay(d.at)])),
    };
  }

  const remainingOf = (s: Snapshot, item: Item, date: string) =>
    r3(s.lots.filter((l) => l.ingredient === item.ingredient && l.expiryDate === date).reduce((n, l) => n + l.remaining, 0));
  const costOf = (s: Snapshot, item: Item, date: string | null) =>
    (date === null ? null : s.received.get(key(item.stockItemId, date))?.cost ?? null) ?? s.latestCost.get(item.stockItemId) ?? null;
  const inStock = (s: Snapshot, item: Item, today: string) =>
    r3(s.lots.filter((l) => l.ingredient === item.ingredient && l.remaining > 0 && (l.expiryDate === null || l.expiryDate >= today)).reduce((n, l) => n + l.remaining, 0));

  /** Usual sales a day: the newest monthly forecast for this month, else the last 8 weeks of receipts. */
  async function rates(today: string): Promise<Map<number, number>> {
    const month = `${today.slice(0, 7)}-01`;
    const [forecast, sales] = await Promise.all([
      o.query<{ product: number; p50: string }>(
        `select distinct on (l.product_id) l.product_id as product, l.p50 from forecast_lines l
         where l.month = $1::date order by l.product_id, l.run_id desc`, [month]),
      o.query<{ product: number; q: string }>(
        `select l.product_id as product, sum(l.quantity) as q from sales_lines l join sales_receipts r on r.id = l.receipt_id
         where (r.sold_at at time zone '${TZ}')::date between $1::date - 56 and $1::date - 1 group by 1`, [today]),
    ]);
    const out = new Map(sales.map((r) => [Number(r.product), Math.max(0, Number(r.q)) / 56]));
    for (const f of forecast) out.set(Number(f.product), Number(f.p50) / monthDays(today));
    return out;
  }

  // Mining the receipts is the slow part: once per screen, and only when a batch could be offered a set.
  let pairsOnce: Promise<PairsSource> | null = null;
  async function partnerFor(s: Snapshot, item: Item, today: string) {
    if (!options.partners) return null;
    const pairs = await (pairsOnce ??= options.partners());
    const byName = new Map(s.items.map((i) => [i.product, i]));
    const best = pairs.rules
      .filter((r) => r.from === item.product || r.to === item.product)
      .map((r) => ({ rule: r, other: byName.get(r.from === item.product ? r.to : r.from) }))
      .filter((c): c is { rule: PairsSource["rules"][number]; other: Item } => !!c.other && c.other.price > 0 && inStock(s, c.other, today) > 0)
      .sort((a, b) => b.rule.score - a.rule.score)[0];
    if (!best) return null;
    const other = best.other;
    const cost = s.lots.filter((l) => l.ingredient === other.ingredient && l.remaining > 0).map((l) => costOf(s, other, l.expiryDate)).find((c) => c !== null) ?? costOf(s, other, null);
    return { name: other.product, price: other.price, cost, together: best.rule.both, weeks: pairs.weeks, inStock: inStock(s, other, today) };
  }

  async function card(s: Snapshot, item: Item, date: string, today: string, rate: number): Promise<NearDateCard> {
    const daysLeft = daysBetween(today, date);
    const left = remainingOf(s, item, date);
    const unitCost = costOf(s, item, date);
    const facts = { daysLeft, remaining: left, ratePerDay: rate, shelfPrice: item.price, unitCost, partner: null };
    const first = suggest(facts);
    const partner = first.clearance === null && first.expectedLeft > 0 && daysLeft >= 0 && daysLeft <= RESCUE_DAYS ? await partnerFor(s, item, today) : null;
    const suggestion = partner ? suggest({ ...facts, partner }) : first;
    const mine = s.rescues.filter((r) => r.stockItemId === item.stockItemId && r.expiryDate === date);
    const clearing = mine.find((r) => r.kind === "clearance");
    const set = mine.find((r) => r.kind === "set" && r.setLive);
    const donation = mine.find((r) => r.kind === "donation" && r.recordedAt === null);
    const dismissedOn = s.dismissed.get(key(item.stockItemId, date)) ?? null;
    const handledBy = clearing ? "clearance" : mine.some((r) => r.kind === "set") ? "set" : donation ? "donation" : null;
    return {
      productId: item.productId, product: item.product, expiryDate: date, daysLeft, left, ratePerWeek: Math.round(rate * 70) / 10,
      shelfPrice: item.price, unitCost, boughtOn: s.received.get(key(item.stockItemId, date))?.boughtOn ?? null,
      kgPerUnit: item.kgPerUnit, chilled: item.chilled, suggestion, keys: { clearance: clearanceKey(item.product), set: clearanceKey(item.product, "CLR-SET") },
      partnerInStock: suggestion.set && partner ? partner.inStock : null,
      dismissed: dismissedOn !== null, dismissedOn, handledBy,
      clearing: clearing ? { price: clearing.clearancePrice!, posKey: clearing.posKey!, staffDone: clearing.staffDoneAt !== null, startedOn: localDay(clearing.startedAt) } : null,
      set: set ? { setId: set.setId!, partner: set.setPartner ?? "", price: set.setPrice ?? 0, posKey: set.setPosKey } : null,
      donation: donation ? { offered: donation.offered!, pickupBy: donation.pickupBy!, foodBank: donation.foodBank ?? "", staffDone: donation.staffDoneAt !== null } : null,
    };
  }

  /** Clearance sets end on their date: off the shop page (the view already hides them) and off the Owner's live list. */
  async function sweep(today: string) {
    const ended = await o.query(
      `update web_sets set unpublished_by = 'Stockvia', unpublished_at = greatest($1::timestamptz, published_at)
       where clearance and sell_until < $2::date and unpublished_at is null returning id`, [options.now(), today]);
    if (ended.length) wrote();
  }

  /** `pastOk`: only for a donation already offered, whose pickup the Owner records after the date (review r1 N-2). */
  async function oneCard(productId: number, expiryDate: string, pastOk = false) {
    const today = options.today();
    const s = await snapshot();
    const item = s.byProduct.get(productId);
    if (!item) throw new Error("This item is not linked to stock");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(expiryDate)) throw new Error("Not a date");
    const c = await card(s, item, expiryDate, today, (await rates(today)).get(productId) ?? 0);
    if (c.daysLeft < 0 && !pastOk) throw new Error(PAST);
    if (c.left <= 0) throw new Error("Nothing of this date is on the shelf");
    return { s, item, c, today };
  }

  /** A donation offered for this batch and not yet recorded: its pickup may be recorded after the date. */
  async function waitingFor(productId: number, expiryDate: string): Promise<boolean> {
    const s = await snapshot();
    const item = s.byProduct.get(productId);
    return !!item && s.rescues.some((r) => r.stockItemId === item.stockItemId && r.expiryDate === expiryDate && r.kind === "donation" && r.recordedAt === null);
  }

  async function foodBank(): Promise<FoodBank | null> {
    const [b] = await o.query<{ name: string; whatsapp: string | null; lead_days: number }>(`select name, whatsapp, lead_days from food_banks limit 1`);
    return b ? { name: b.name, whatsapp: b.whatsapp, leadDays: Number(b.lead_days) } : null;
  }

  async function draft(productId: number, expiryDate: string): Promise<{ d: DonationDraft; c: NearDateCard; item: Item; bankId: number }> {
    const { s, item, c } = await oneCard(productId, expiryDate, await waitingFor(productId, expiryDate));
    const [bank] = await o.query<{ id: number; name: string; whatsapp: string | null; lead_days: number }>(`select id, name, whatsapp, lead_days from food_banks limit 1`);
    if (!bank) throw new Error("Add your food bank first");
    const waiting = s.rescues.find((r) => r.stockItemId === item.stockItemId && r.expiryDate === expiryDate && r.kind === "donation" && r.recordedAt === null);
    if (!waiting && c.handledBy) throw new Error(ALREADY[c.handledBy]);
    if (!waiting && c.daysLeft >= DONATE_MIN_DAYS && !c.suggestion.donate) {
      throw new Error("No donation for this batch now: it is expected to sell, or its clearance comes first");
    }
    if (!waiting && c.daysLeft < DONATE_MIN_DAYS) throw new Error(`A donation needs 3 days or more before the date, so the food bank can collect and hand it out`);
    const pickup = waiting?.pickupBy ? isoLocal(waiting.pickupBy) : pickupBy(expiryDate, Number(bank.lead_days));
    if (!waiting && Date.parse(pickup) < Date.parse(options.now())) throw new Error(`Too late for ${bank.name} to collect before the date: they need ${bank.lead_days} days`);
    const offered = waiting?.offered ?? c.left;
    const kg = item.kgPerUnit === null ? null : r3(offered * item.kgPerUnit);
    const kgWords = kg === null ? "" : ` (about ${Number.isInteger(kg) ? kg : kg.toFixed(1)} kg)`;
    const pickupDay = shortDate(pickup.slice(0, 10));
    const message = `Hi, this is ${options.shop}. We can give ${offered} × ${item.product}${kgWords}, sealed${item.chilled ? ", kept chilled" : ""}, expires ${shortDate(expiryDate)}. `
      + `Pickup by ${pickupDay}, 6 pm, or we drop it off${item.chilled ? " chilled" : ""}. Can you take it?`;
    const phone = (bank.whatsapp ?? "").replace(/\D/g, "");
    const d: DonationDraft = {
      productId, product: item.product, expiryDate, offered, kg, rm: c.unitCost === null ? null : r2(offered * c.unitCost), pickupBy: pickup,
      foodBank: { name: bank.name, whatsapp: bank.whatsapp, leadDays: Number(bank.lead_days) },
      message, link: `https://wa.me/${phone}?text=${encodeURIComponent(message)}`, waiting: !!waiting,
    };
    return { d, c, item, bankId: Number(bank.id) };
  }

  /** The movements of one batch after a moment: Staff's waste and donations that name its date. */
  async function batchMoves(item: Item, date: string, since: string) {
    const rows = await o.query<{ kind: string; q: string; after: string | null }>(
      `select kind, -sum(quantity) as q, -sum(quantity) filter (where occurred_at >= $3::timestamptz) as after
       from stock_movements where ingredient_id = $1 and expiry_date = $2 and kind in ('waste', 'donated') group by kind`,
      [item.stockItemId, date, since]);
    const get = (k: string) => rows.find((r) => r.kind === k);
    return {
      thrown: Number(get("waste")?.q ?? 0), thrownAfter: Number(get("waste")?.after ?? 0),
      donated: Number(get("donated")?.q ?? 0), donatedAfter: Number(get("donated")?.after ?? 0),
    };
  }

  /** Sales rung up on the clearance or set key itself (a separate POS item, not linked to stock): they leave the batch too. */
  async function keySales(keys: string[], since: string, through: string): Promise<number> {
    if (!keys.length) return 0;
    const [row] = await o.query<{ q: string }>(
      `select coalesce(sum(l.quantity), 0) as q from sales_lines l join sales_receipts r on r.id = l.receipt_id join products p on p.id = l.product_id
       where upper(p.name) = any($1::text[]) and p.stock_item_id is null and r.sold_at >= $2::timestamptz and (r.sold_at at time zone '${TZ}')::date <= $3::date`,
      [keys.map((k) => k.toUpperCase()), since, through]);
    return Number(row?.q ?? 0);
  }

  async function story(s: Snapshot, item: Item, date: string, today: string): Promise<BatchStory | null> {
    const mine = s.rescues.filter((r) => r.stockItemId === item.stockItemId && r.expiryDate === date);
    const first = mine[0];
    if (!first) return null;
    const clearing = mine.find((r) => r.kind === "clearance");
    const set = mine.find((r) => r.kind === "set");
    const kind = clearing ? "clearance" : set ? "set" : "donation";
    const rec = s.received.get(key(item.stockItemId, date));
    const moves = await batchMoves(item, date, first.startedAt);
    const keyed = await keySales([clearing?.posKey, set?.setPosKey].filter((k): k is string => !!k), first.startedAt, date);
    const remaining = Math.max(0, r3(remainingOf(s, item, date) - keyed));
    const cameIn = rec?.cameIn ?? first.unitsAtStart;
    const soldTotal = Math.max(0, r3(cameIn - remaining - moves.thrown - moves.donated));
    const rescueSold = Math.max(0, r3(first.unitsAtStart - remaining - moves.thrownAfter - moves.donatedAfter));
    const ended = date < today;
    const unitCost = costOf(s, item, date);
    const clearancePrice = clearing?.clearancePrice ?? null;
    return {
      productId: item.productId, product: item.product, expiryDate: date, kind, cameIn, boughtOn: rec?.boughtOn ?? null, unitCost,
      shelfPrice: item.price, clearancePrice, soldFullPrice: Math.max(0, r3(soldTotal - rescueSold)), rescueSold, thrown: moves.thrown,
      donated: moves.donated, remaining, expectedLeft: first.expectedLeft, expectedOn: localDay(first.startedAt), ended, kgPerUnit: item.kgPerUnit,
      outcome: batchOutcome({
        kind, unitsAtStart: first.unitsAtStart, expectedLeft: first.expectedLeft, rescueSold, donated: moves.donated, thrown: moves.thrown,
        remaining, ended, unitCost, kgPerUnit: item.kgPerUnit, shelfPrice: item.price, clearancePrice,
      }),
    };
  }

  const zero = (): Amount => ({ units: 0, kg: 0, rm: 0 });
  const add = (a: Amount, b: Amount): Amount => ({ units: r3(a.units + b.units), kg: r3((a.kg ?? 0) + (b.kg ?? 0)), rm: r2((a.rm ?? 0) + (b.rm ?? 0)) });

  /** One period: the batches whose date fell in it (with something the Owner did), and everything thrown away in it. */
  async function period(s: Snapshot, from: string, to: string, today: string): Promise<LessWaste> {
    const batches: BatchStory[] = [];
    const seen = new Set<string>();
    for (const r of s.rescues) {
      if (r.expiryDate < from || r.expiryDate > to || seen.has(key(r.stockItemId, r.expiryDate))) continue;
      seen.add(key(r.stockItemId, r.expiryDate));
      const item = s.byProduct.get(r.productId);
      const b = item && (await story(s, item, r.expiryDate, today));
      if (b) batches.push(b);
    }
    batches.sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.product.localeCompare(b.product));
    const thrownRows = await o.query<{ item: number; date: string | null; q: string }>(
      `select ingredient_id as item, expiry_date::text as date, -sum(quantity) as q from stock_movements
       where kind = 'waste' and (occurred_at at time zone '${TZ}')::date between $1::date and $2::date group by 1, 2 order by 1, 2`, [from, to]);
    const byItem = new Map(s.items.map((i) => [i.stockItemId, i]));
    const thrownLines: ThrownLine[] = thrownRows.flatMap((t) => {
      const item = byItem.get(Number(t.item));
      return item ? [{ product: item.product, expiryDate: t.date, amount: amountOf(Number(t.q), item.kgPerUnit, costOf(s, item, t.date)) }] : [];
    });
    const sum = (f: (b: BatchStory) => number) => batches.reduce((a, b) => add(a, amountOf(f(b), b.kgPerUnit, b.unitCost)), zero());
    const clearance = sum((b) => b.outcome.byClearance);
    const sets = sum((b) => b.outcome.bySet);
    const donated = sum((b) => b.outcome.byDonation);
    return {
      from, to,
      fewerThrown: add(add(clearance, sets), donated),
      clearance, sets, donated,
      thrown: thrownLines.reduce((a, t) => add(a, t.amount), zero()),
      thrownLines,
      clearanceSold: r3(batches.reduce((n, b) => n + b.outcome.clearanceSold, 0)),
      clearanceSoldKg: r3(batches.reduce((n, b) => n + b.outcome.clearanceSold * (b.kgPerUnit ?? 0), 0)),
      priceGivenUp: r2(batches.reduce((n, b) => n + b.outcome.priceGivenUp, 0)),
      batches,
    };
  }

  const owner: OwnerWaste = {
    async nearDate() {
      const today = options.today();
      await sweep(today);
      const [s, rate] = await Promise.all([snapshot(), rates(today)]);
      const batches = new Map<string, { item: Item; date: string }>();
      for (const lot of s.lots) {
        const item = s.byIngredient.get(lot.ingredient);
        if (!item || lot.remaining <= 0 || lot.expiryDate === null || daysBetween(today, lot.expiryDate) > RESCUE_DAYS) continue;
        batches.set(key(item.stockItemId, lot.expiryDate), { item, date: lot.expiryDate });
      }
      const cards: NearDateCard[] = [];
      for (const { item, date } of batches.values()) {
        const c = await card(s, item, date, today, rate.get(item.productId) ?? 0);
        const s1 = c.suggestion;
        if (c.daysLeft >= 0 && !s1.clearance && !s1.set && !s1.donate && !c.clearing && !c.set && !c.donation) continue;
        cards.push(c);
      }
      return cards.sort((a, b) => Number(a.daysLeft < 0) - Number(b.daysLeft < 0) || a.expiryDate.localeCompare(b.expiryDate) || a.product.localeCompare(b.product));
    },

    async clear(productId, expiryDate) {
      const { item, c } = await oneCard(productId, expiryDate);
      if (c.handledBy) throw new Error(ALREADY[c.handledBy]);
      if (c.dismissed) throw new Error("You tapped Not now for this batch");
      const price = c.suggestion.clearance?.price;
      if (price === undefined) throw new Error("No clearance for this batch now: it is not 4 days or less from its date, or no price above what you paid is lower than the shelf price");
      const posKey = clearanceKey(item.product);
      await o.query(
        `insert into waste_rescues (stock_item_id, product_id, expiry_date, kind, started_at, started_by, units_at_start, expected_left, rate_per_week,
                                    shelf_price, unit_cost, clearance_price, pos_key)
         values ($1, $2, $3, 'clearance', $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
        [item.stockItemId, productId, expiryDate, options.now(), o.actor.name, c.left, c.suggestion.expectedLeft, c.ratePerWeek, item.price, c.unitCost, price, posKey]);
      wrote();
      return { price, posKey, labels: c.left };
    },

    async notNow(productId, expiryDate) {
      const item = (await snapshot()).byProduct.get(productId);
      if (!item) throw new Error("This item is not linked to stock");
      await o.query(`insert into waste_dismissals (stock_item_id, expiry_date, dismissed_at) values ($1, $2, $3) on conflict do nothing`, [item.stockItemId, expiryDate, options.now()]);
      wrote();
    },

    async makeSet(productId, expiryDate) {
      const { item, c } = await oneCard(productId, expiryDate);
      if (c.handledBy) throw new Error(ALREADY[c.handledBy]);
      if (c.dismissed) throw new Error("You tapped Not now for this batch");
      const offer = c.suggestion.set;
      if (!offer) throw new Error("No clearance set for this batch now: no partner bought with it is in stock, or no set price is lower without going below cost");
      return o.transaction(async (tx) => {
        const set = await webSetsFor(tx).publish({
          a: item.product, b: offer.partner, discountPercent: offer.discountPercent, posKey: clearanceKey(item.product, "CLR-SET"),
          evidence: { clearance: true, expiryDate, together: offer.together, weeks: offer.weeks, cost: offer.cost },
          evidenceText: `Short date: ${item.product} dated ${shortDate(expiryDate)}. Bought together on ${offer.together} receipts in ${offer.weeks} weeks.`,
          at: options.now(), clearance: { itemsCost: offer.cost, sellUntil: expiryDate },
        });
        await tx.query(
          `insert into waste_rescues (stock_item_id, product_id, expiry_date, kind, started_at, started_by, units_at_start, expected_left, rate_per_week, shelf_price, unit_cost, set_id)
           values ($1, $2, $3, 'set', $4, $5, $6, $7, $8, $9, $10, $11)`,
          [item.stockItemId, productId, expiryDate, options.now(), tx.actor.name, c.left, c.suggestion.expectedLeft, c.ratePerWeek, item.price, c.unitCost, set.id]);
        return set;
      }).finally(wrote);
    },

    foodBank,

    async saveFoodBank(bank) {
      const name = bank.name.trim();
      if (!name || name.length > 100) throw new Error("Give the food bank's name");
      const whatsapp = bank.whatsapp?.trim() || null;
      if (whatsapp !== null && !/^\+?[0-9][0-9 -]{5,19}$/.test(whatsapp)) throw new Error("A WhatsApp number is digits, spaces, - and an optional +");
      if (!(Number.isInteger(bank.leadDays) && bank.leadDays >= 0 && bank.leadDays <= 14)) throw new Error("Days they need is 0 to 14");
      const updated = await o.query(`update food_banks set name = $1, whatsapp = $2, lead_days = $3 returning id`, [name, whatsapp, bank.leadDays]);
      if (!updated.length) await o.query(`insert into food_banks (name, whatsapp, lead_days, added_at) values ($1, $2, $3, $4)`, [name, whatsapp, bank.leadDays, options.now()]);
      wrote();
    },

    donation: async (productId, expiryDate) => (await draft(productId, expiryDate)).d,

    async offerDonation(productId, expiryDate) {
      const { d, c, item, bankId } = await draft(productId, expiryDate);
      if (d.waiting) return d;
      await o.query(
        `insert into waste_rescues (stock_item_id, product_id, expiry_date, kind, started_at, started_by, units_at_start, expected_left, rate_per_week,
                                    shelf_price, unit_cost, food_bank_id, offered, pickup_by)
         values ($1, $2, $3, 'donation', $4, $5, $6, $7, $8, $9, $10, $11, $12, $13)`,
        [item.stockItemId, productId, expiryDate, options.now(), o.actor.name, c.left, c.suggestion.expectedLeft, c.ratePerWeek, item.price, c.unitCost, bankId, d.offered, d.pickupBy]);
      wrote();
      return { ...d, waiting: true };
    },

    async recordDonation(productId, expiryDate, taken) {
      const { s, item, c } = await oneCard(productId, expiryDate, await waitingFor(productId, expiryDate));
      const open = s.rescues.find((r) => r.stockItemId === item.stockItemId && r.expiryDate === expiryDate && r.kind === "donation" && r.recordedAt === null);
      if (!open) throw new Error("No donation is waiting for this batch");
      if (!(Number.isInteger(taken) && taken >= 0)) throw new Error("Took is a whole number");
      if (taken > open.offered!) throw new Error("That is more than was offered");
      if (taken > c.left) throw new Error("That is more than is on the shelf");
      const now = options.now();
      await o.transaction(async (tx) => {
        // Claimed first: a second "Donated ✓" at the same time finds it recorded and changes nothing (review r2 #5).
        const claimed = await tx.query(`update waste_rescues set taken = $2, recorded_at = $3 where id = $1 and recorded_at is null returning id`, [open.id, taken, now]);
        if (!claimed.length) throw new Error("This donation is already recorded");
        if (taken > 0) {
          await tx.query(`insert into stock_movements (ingredient_id, quantity, kind, occurred_at, expiry_date, note) values ($1, $2, 'donated', $3, $4, $5)`,
            [item.stockItemId, -taken, donatedAt(open, now), expiryDate, `Donated to ${open.foodBank ?? "a food bank"}`.slice(0, 200)]);
        }
      }).finally(wrote);
    },

    async batch(productId, expiryDate) {
      const s = await snapshot();
      const item = s.byProduct.get(productId);
      const b = item && (await story(s, item, expiryDate, options.today()));
      if (!b) throw new Error("Nothing was done for this batch");
      return b;
    },

    async lessWaste() {
      const today = options.today();
      const to = addDays(today, -1);
      return period(await snapshot(), `${to.slice(0, 7)}-01`, to, today);
    },

    async esgCsv() {
      const today = options.today();
      const yesterday = addDays(today, -1);
      const s = await snapshot();
      const wasteMonths = await o.query<{ m: string }>(
        `select distinct to_char((occurred_at at time zone '${TZ}')::date, 'YYYY-MM') as m from stock_movements where kind = 'waste'`);
      const months = [...new Set([...s.rescues.map((r) => r.expiryDate.slice(0, 7)), ...wasteMonths.map((w) => w.m)])]
        .filter((m) => `${m}-01` <= yesterday).sort();
      const n = (v: number | null) => (v === null ? "" : String(r3(v)));
      const lines = ["month,sold_on_clearance_units,sold_on_clearance_kg,fewer_thrown_than_expected_kg,fewer_thrown_than_expected_rm_at_cost,of_which_clearance_kg,of_which_sets_kg,of_which_donated_kg,thrown_away_kg,thrown_away_rm_at_cost,price_given_up_rm,co2e_kg"];
      for (const m of months) {
        const end = `${m}-${String(monthDays(`${m}-01`)).padStart(2, "0")}`;
        const p = await period(s, `${m}-01`, end < yesterday ? end : yesterday, today);
        lines.push([m, n(p.clearanceSold), n(p.clearanceSoldKg), n(p.fewerThrown.kg), n(p.fewerThrown.rm), n(p.clearance.kg), n(p.sets.kg), n(p.donated.kg),
          n(p.thrown.kg), n(p.thrown.rm), n(p.priceGivenUp), ""].join(","));
      }
      lines.push("", "donated_on,food_bank,product,expiry_date,units,kg,rm_at_cost");
      for (const r of s.rescues.filter((x) => x.kind === "donation" && (x.taken ?? 0) > 0)) {
        const item = s.byProduct.get(r.productId);
        if (!item) continue;
        const a = amountOf(r.taken!, item.kgPerUnit, costOf(s, item, r.expiryDate));
        lines.push([localDay(donatedAt(r, r.recordedAt!)), csvCell(r.foodBank ?? ""), csvCell(item.product), r.expiryDate, n(a.units), n(a.kg), n(a.rm)].join(","));
      }
      lines.push("", csvCell("Fewer thrown than expected = what the forecast expected left on the date minus what was thrown away; clearance sales are listed apart and never counted whole. RM is what the shop paid, not profit. co2e_kg is left empty: no Malaysian per-kg factor for food waste was found (result/research/2026-12-07-food-banks-and-waste-factors.md), so none is made up."));
      return `${lines.join("\n")}\n`;
    },
  };

  return {
    owner,
    staff(name: string): StaffWaste {
      return {
        async tasks() {
          const today = options.today();
          await sweep(today);
          const s = await snapshot();
          const out: StaffTask[] = [];
          for (const r of s.rescues) {
            const item = s.byProduct.get(r.productId);
            if (!item || r.expiryDate < today || r.staffDoneAt !== null) continue;
            if (r.kind === "clearance") out.push({ id: r.id, kind: "move", product: item.product, expiryDate: r.expiryDate, posKey: r.posKey, foodBank: null, pickupBy: null, chilled: item.chilled });
            if (r.kind === "donation" && r.recordedAt === null) out.push({ id: r.id, kind: "pickup", product: item.product, expiryDate: r.expiryDate, posKey: null, foodBank: r.foodBank, pickupBy: r.pickupBy ? isoLocal(r.pickupBy) : null, chilled: item.chilled });
          }
          const pulls = new Map<string, StaffTask>();
          for (const lot of s.lots) {
            const item = s.byIngredient.get(lot.ingredient);
            if (!item || lot.remaining <= 0 || lot.expiryDate === null || lot.expiryDate >= today) continue;
            // Handed over to the food bank but not yet recorded by the Owner: those packs are gone, nothing to pull.
            const handedOver = s.rescues.filter((r) => r.stockItemId === item.stockItemId && r.expiryDate === lot.expiryDate && r.kind === "donation"
              && r.recordedAt === null && r.staffDoneAt !== null).reduce((n, r) => n + (r.offered ?? 0), 0);
            if (remainingOf(s, item, lot.expiryDate) - handedOver <= 0) continue;
            const posKey = s.rescues.find((r) => r.stockItemId === item.stockItemId && r.expiryDate === lot.expiryDate && r.kind === "clearance")?.posKey ?? null;
            pulls.set(key(item.stockItemId, lot.expiryDate), { id: null, kind: "pull", product: item.product, expiryDate: lot.expiryDate, posKey, foodBank: null, pickupBy: null, chilled: item.chilled });
          }
          return [...out, ...[...pulls.values()].sort((a, b) => a.expiryDate.localeCompare(b.expiryDate) || a.product.localeCompare(b.product))];
        },
        async done(id) {
          if (!Number.isInteger(id)) throw new Error("Not a task");
          const done = await o.query(
            `update waste_rescues set staff_done_at = $2, staff_done_by = $3
             where id = $1 and staff_done_at is null and kind in ('clearance', 'donation') and expiry_date >= $4::date returning id`,
            [id, options.now(), name.slice(0, 100) || "Staff", options.today()]);
          wrote();
          if (!done.length) throw new Error("This task is already done");
        },
      };
    },
  };
}

/**
 * When a donation left the shop: Staff's Handed over tap, else the moment it was recorded but no later than the
 * pickup time it was offered for (so a pickup recorded after the date still falls within it; review r1 N-2).
 */
function donatedAt(r: Pick<Rescue, "staffDoneAt" | "pickupBy">, recordedAt: string): string {
  if (r.staffDoneAt) return r.staffDoneAt;
  const recorded = new Date(recordedAt).toISOString();
  return r.pickupBy && Date.parse(r.pickupBy) < Date.parse(recorded) ? r.pickupBy : recorded;
}

/** An instant as Malaysia time with its offset: 2026-12-08T18:00:00+08:00. */
function isoLocal(at: string): string {
  const d = new Date(Date.parse(at) + 8 * 3_600_000);
  return `${d.toISOString().slice(0, 19)}+08:00`;
}

/** A cell starting with = + - @ (or a tab or CR) is a formula to a spreadsheet: names come from the POS, so prefix ' (review r2 #14). */
function csvCell(v: string): string {
  const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}
