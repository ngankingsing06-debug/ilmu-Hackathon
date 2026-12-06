/**
 * The delivery options of a cart, decided entirely in code (spec "Delivery options (online payment on)"; ticket
 * real-shop/12). Nothing here calls a model or the network: it takes the carriers' quotes as facts and returns
 * up to 3 options with true labels and the facts each line on the page is worded from.
 *
 *   1. Drop what cannot carry this cart: a chilled item drops every courier (EasyParcel's prohibited list) and
 *      every Lalamove trip estimated over 60 minutes; a box over the motorcycle's limits drops the motorcycle.
 *   2. Fastest (earliest typical arrival; ties: the cheaper), then the cheapest of the rest (ties: the faster),
 *      then the cheapest left from a carrier not shown yet.
 *   3. Labels only when they are true for this cart, and only when there is something to compare with.
 * Pickup is never one of these: it is its own line on the page, so it never hides the cheapest delivery.
 */

export interface DeliveryCandidate {
  kind: "lalamove" | "courier";
  /** Who carries it ("Lalamove", "J&T Express"): "another carrier" means another one of these. */
  carrier: string;
  /** Lalamove: its service type ("MOTORCYCLE", "CAR"); a courier: its service name. */
  service: string;
  serviceId: string;
  /** RM, the carrier's quote. */
  price: number;
  /** Lalamove's quotation gives a distance, not a time. */
  distanceM?: number | null;
}

export interface DeliveryChoiceInput {
  /** ISO time of the request. */
  now: string;
  /** Opening hours (0 = Sunday); none: the shop is treated as open. */
  hours: { weekday: number; opens: string; closes: string }[];
  cart: { chilled: boolean; weightKg: number; longestCm: number | null };
  /** The Owner's handling fee on every carrier option, and the chilled packing fee. */
  fees: { handling: number; chilled: number };
  candidates: DeliveryCandidate[];
  /** Why a source of quotes gave none (timeout, refusal); every source failing gives "prices unavailable". */
  failed: string[];
}

/** When it arrives: today at a time, another day at a time (Lalamove), or the typical working days (couriers). */
export type Arrives = { kind: "today" | "on"; at: string } | { kind: "days"; min: number; max: number };

export type DeliveryLabel = "fastest" | "cheapest" | "another";

export interface DeliveryOption {
  kind: DeliveryCandidate["kind"];
  carrier: string;
  service: string;
  serviceId: string;
  /** What the customer pays for delivery: the carrier's quote + the handling fee (+ the chilled fee). */
  price: number;
  carrierPrice: number;
  handlingFee: number;
  chilledFee: number;
  /** Packed in an insulated bag with an ice pack (a line on the page and on Staff's checklist). */
  chilled: boolean;
  arrives: Arrives;
  labels: DeliveryLabel[];
  distanceM: number | null;
}

/** Why the page offers fewer options (each worded by the page from a template). */
export type DeliveryNote = "chilled_no_courier" | "chilled_too_far" | "prices_unavailable";

export interface DeliveryChoice {
  options: DeliveryOption[];
  notes: DeliveryNote[];
}

/** Lalamove: 15 minutes for the driver to arrive, then 20 km/h in town [rule of thumb; checked against the first real trips]. */
export const DRIVER_ARRIVES_MIN = 15;
export const TOWN_KMH = 20;
/** A chilled item goes by Lalamove only for a trip of this many minutes or less. */
export const CHILLED_MAX_MIN = 60;
/** Lalamove's motorcycle: about 10 kg [lalamove.com/en-my] and a box of 50 cm a side [unverified]. */
export const MOTORCYCLE_MAX_KG = 10;
export const MOTORCYCLE_MAX_CM = 50;

/**
 * The typical working days of each courier: EasyParcel's quote has no delivery time, so the team fills this
 * table at setup [defaults from the couriers' own Peninsular Malaysia claims, to be checked by the team].
 */
const COURIER_DAYS: [RegExp, number, number][] = [
  [/ninja/i, 1, 2],
  [/j\s*&\s*t|j&t/i, 2, 3],
  [/pos\s*laju|poslaju/i, 1, 3],
  [/city-?link/i, 1, 3],
  [/dhl/i, 1, 3],
  [/flash/i, 2, 3],
  [/skynet/i, 1, 3],
  [/gdex/i, 1, 3],
];
const DEFAULT_DAYS: [number, number] = [2, 4];

export function courierDays(carrier: string): { min: number; max: number } {
  const hit = COURIER_DAYS.find(([pattern]) => pattern.test(carrier));
  return hit ? { min: hit[1], max: hit[2] } : { min: DEFAULT_DAYS[0], max: DEFAULT_DAYS[1] };
}

/**
 * Malaysian postcodes, by the ranges the states use [from Pos Malaysia's state allocation, by memory: checked
 * against Pos Malaysia's list before the page goes live]. Checked before any outside call is made.
 */
const POSTCODE_RANGES: [number, number][] = [
  [1000, 2800], [5000, 9810], [10000, 14400], [15000, 18500], [20000, 24300], [25000, 28800], [30000, 36810],
  [39000, 39200], [40000, 48300], [49000, 49000], [50000, 60000], [62000, 62988], [63000, 68100], [69000, 69000],
  [70000, 73509], [75000, 78309], [79000, 86900], [87000, 87033], [88000, 91309], [93000, 98859],
];

export function isMalaysianPostcode(postcode: string): boolean {
  if (!/^[0-9]{5}$/.test(postcode)) return false;
  const n = Number(postcode);
  return POSTCODE_RANGES.some(([from, to]) => n >= from && n <= to);
}

/**
 * Lalamove's Malaysian cities by postcode [developers.lalamove.com: Kuala Lumpur (Klang Valley), Johor Bahru,
 * Penang & Northern States, East Coast; the postcode edges are our reading]. A trip is quoted only inside one.
 */
const LALAMOVE_CITIES: [string, [number, number][]][] = [
  ["klang-valley", [[40000, 48300], [50000, 60000], [62000, 62988], [63000, 68100]]],
  ["johor-bahru", [[79000, 81900]]],
  ["penang-north", [[1000, 2800], [5000, 9810], [10000, 14400], [30000, 36810]]],
  ["east-coast", [[15000, 18500], [20000, 24300], [25000, 28800]]],
];

export function lalamoveCity(postcode: string): string | null {
  if (!isMalaysianPostcode(postcode)) return null;
  const n = Number(postcode);
  return LALAMOVE_CITIES.find(([, ranges]) => ranges.some(([from, to]) => n >= from && n <= to))?.[0] ?? null;
}

/** The weight band a courier quote is cached under: 1, 2, 3, 5, 10, 20 kg, then every 10 kg. */
export function weightBand(kg: number): number {
  for (const band of [1, 2, 3, 5, 10, 20]) if (kg <= band) return band;
  return Math.ceil(kg / 10) * 10;
}

// --- Time, in Malaysia (UTC+8 all year) -------------------------------------------------------------------

const MYT = 8 * 3_600_000;
const HALF_HOUR = 30 * 60_000;
const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));
/** Midnight in Malaysia of the day `t` (UTC ms) falls on, as UTC ms. */
const mytMidnight = (t: number) => Math.floor((t + MYT) / 86_400_000) * 86_400_000 - MYT;
const weekdayOf = (t: number) => new Date(t + MYT).getUTCDay();

/**
 * When a packed order can leave: the next half hour after `now`, inside opening hours (the next opening time
 * when the shop is closed then). Without opening hours: the next half hour.
 */
export function readyAt(now: string, hours: DeliveryChoiceInput["hours"]): number {
  const t = new Date(now).getTime();
  const next = Math.floor(t / HALF_HOUR) * HALF_HOUR + HALF_HOUR;
  if (!hours.length) return next;
  for (let day = 0; day < 8; day += 1) {
    const midnight = mytMidnight(next) + day * 86_400_000;
    const open = hours.find((h) => h.weekday === weekdayOf(midnight));
    if (!open) continue;
    const opens = midnight + minutesOf(open.opens) * 60_000;
    const closes = midnight + minutesOf(open.closes) * 60_000;
    const at = Math.max(next, Math.ceil(opens / HALF_HOUR) * HALF_HOUR);
    if (at < closes) return at;
  }
  return next;
}

/** A courier's typical arrival for ranking: the last of its working days (Mon–Fri) after the ready day, 6 pm. */
function courierArrival(ready: number, days: { max: number }): number {
  let day = mytMidnight(ready);
  for (let left = days.max; left > 0;) {
    day += 86_400_000;
    const w = weekdayOf(day);
    if (w !== 0 && w !== 6) left -= 1;
  }
  return day + 18 * 3_600_000;
}

/** Lalamove's trip in minutes: the driver's 15 minutes plus the distance at 20 km/h. null without a distance. */
export const tripMinutes = (distanceM: number | null | undefined) =>
  typeof distanceM === "number" && Number.isFinite(distanceM) && distanceM >= 0 ? DRIVER_ARRIVES_MIN + (distanceM / 1000 / TOWN_KMH) * 60 : null;

const money = (n: number) => Math.round(n * 100) / 100;

export function chooseDelivery(input: DeliveryChoiceInput): DeliveryChoice {
  const notes: DeliveryNote[] = [];
  const ready = readyAt(input.now, input.hours);
  const { chilled, weightKg, longestCm } = input.cart;

  if (!input.candidates.length && input.failed.length) return { options: [], notes: ["prices_unavailable"] };

  type Ranked = DeliveryOption & { arrival: number };
  const ranked: Ranked[] = [];
  let tooFar = false;
  for (const c of input.candidates) {
    if (!(c.price >= 0) || !Number.isFinite(c.price)) continue;
    let arrival: number;
    let arrives: Arrives;
    if (c.kind === "courier") {
      if (chilled) continue;
      const days = courierDays(c.carrier);
      arrival = courierArrival(ready, days);
      arrives = { kind: "days", min: days.min, max: days.max };
    } else {
      if (c.service === "MOTORCYCLE" && (weightKg > MOTORCYCLE_MAX_KG || (longestCm ?? 0) > MOTORCYCLE_MAX_CM)) continue;
      const minutes = tripMinutes(c.distanceM);
      // No distance: no time can be promised, so no option (and none at all for a chilled cart).
      if (minutes === null || (chilled && minutes > CHILLED_MAX_MIN)) {
        if (chilled) tooFar = true;
        continue;
      }
      arrival = ready + Math.round(minutes) * 60_000;
      arrives = { kind: mytMidnight(arrival) === mytMidnight(new Date(input.now).getTime()) ? "today" : "on", at: new Date(arrival).toISOString() };
    }
    const chilledFee = chilled ? money(input.fees.chilled) : 0;
    const handlingFee = money(input.fees.handling);
    ranked.push({
      kind: c.kind, carrier: c.carrier, service: c.service, serviceId: c.serviceId, carrierPrice: money(c.price), handlingFee, chilledFee,
      price: money(c.price + handlingFee + chilledFee), chilled, arrives, labels: [], distanceM: c.distanceM ?? null, arrival,
    });
  }
  if (chilled && input.candidates.some((c) => c.kind === "courier")) notes.push("chilled_no_courier");
  if (tooFar) notes.push("chilled_too_far");
  if (!ranked.length) return { options: [], notes: input.failed.length && !input.candidates.length ? ["prices_unavailable"] : notes };

  const fastest = [...ranked].sort((a, b) => a.arrival - b.arrival || a.price - b.price)[0]!;
  const rest = ranked.filter((o) => o !== fastest);
  const cheapest = [...rest].sort((a, b) => a.price - b.price || a.arrival - b.arrival)[0];
  const picked: Ranked[] = [fastest, ...(cheapest ? [cheapest] : [])];
  const another = [...rest]
    .filter((o) => o !== cheapest && !picked.some((p) => p.carrier === o.carrier))
    .sort((a, b) => a.price - b.price || a.arrival - b.arrival)[0];
  if (another) picked.push(another);

  // A label is a claim about this cart's candidates: made only when there is something to compare with.
  if (ranked.length > 1) {
    const soonest = Math.min(...ranked.map((o) => o.arrival));
    const lowest = Math.min(...ranked.map((o) => o.price));
    for (const o of picked) {
      if (o.arrival === soonest && o === fastest) o.labels.push("fastest");
      if (o.price === lowest && (o === fastest || o === cheapest)) o.labels.push("cheapest");
      if (o === another) o.labels.push("another");
    }
  }
  return { options: picked.map(({ arrival: _arrival, ...o }) => o), notes };
}
