/**
 * The sample shop's receipts, day by day. Home-baker baskets are independent draws per item
 * (P(item) = p × festival uplift), so any pair not planted below is independent by construction and
 * every item's expected units scale exactly with the day's receipts and its uplift. Receipts that
 * would be empty are never printed (that keeps each item's expected count and pairwise independence).
 */
import { festivalCalendar, type Festival, type FestivalKey } from "../festivals.js";
import type { Role, Sku } from "./catalogue.js";
import { CLOSED, INTERMITTENT, PAIRS, PERIOD, RATES, STOCK_OUTS, TRUE_ZERO, WINDOWS } from "./model.js";
import { priceOn } from "./prices.js";
import { rng, type Rng } from "./random.js";

export type LineKind = "sale" | "bundle-part" | "void-scan" | "void-cancel" | "refund";
export type ReceiptType = "home" | "walk-in" | "trade" | "intermittent" | "true-zero" | "refund";

export interface Line {
  sku: Sku;
  quantity: number;
  unitPrice: number;
  kind: LineKind;
}

export interface Receipt {
  id: string;
  date: string;
  /** Seconds after local midnight. */
  second: number;
  type: ReceiptType;
  tradeFlag: boolean;
  lines: Line[];
  refundOf?: string;
  /** Planted things this receipt carries (for the ground truth). */
  tags: string[];
}

export interface DayInfo {
  date: string;
  closed: boolean;
  /** Festival windows the date is in (pre-festival weeks). */
  windows: FestivalKey[];
  traffic: number;
  trend: number;
}

export const addDays = (date: string, days: number) => new Date(Date.parse(`${date}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
export const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
export function datesBetween(from: string, to: string): string[] {
  const out: string[] = [];
  for (let d = from; d <= to; d = addDays(d, 1)) out.push(d);
  return out;
}
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export function festivalsForPeriod(): Festival[] {
  return festivalCalendar(Number(PERIOD.from.slice(0, 4)), Number(PERIOD.to.slice(0, 4)) + 1);
}

/** The pre-festival window [day1 − weeks×7, day1 − 1] of each festival that has one. */
export function windowsOf(festivals: Festival[]) {
  return festivals.flatMap((f) => {
    const w = WINDOWS[f.festival];
    return w ? [{ festival: f.festival, day1: f.day1, from: addDays(f.day1, -7 * w.weeks), to: addDays(f.day1, -1) }] : [];
  });
}

export function dayInfo(festivals: Festival[]): Map<string, DayInfo> {
  const windows = windowsOf(festivals);
  const closed = new Set(festivals.flatMap((f) => (CLOSED[f.festival] ?? []).map((n) => addDays(f.day1, n))));
  const out = new Map<string, DayInfo>();
  for (const date of datesBetween(PERIOD.from, PERIOD.to)) {
    const inWindows = windows.filter((w) => date >= w.from && date <= w.to).map((w) => w.festival);
    out.set(date, {
      date,
      closed: closed.has(date),
      windows: inWindows,
      traffic: Math.max(1, ...inWindows.map((k) => WINDOWS[k]!.traffic)),
      trend: (1 + RATES.growthPerYear) ** (daysBetween(PERIOD.from, date) / 365.25),
    });
  }
  return out;
}

/** An item's uplift on a day: the largest factor among the windows the day is in; festival-only items are 0 outside theirs. */
export function upliftOn(sku: Sku, windows: FestivalKey[]): number {
  if (sku.festivalOnly) return windows.includes(sku.festivalOnly) ? 1 : 0;
  let u = 1;
  for (const k of windows) for (const rule of WINDOWS[k]!.uplift) if (rule.match(sku)) u = Math.max(u, rule.factor);
  return u;
}

function receiptSecond(r: Rng): number {
  for (;;) {
    const peak = r.weighted(RATES.peaks, (p) => p.weight);
    const minute = peak.at + r.normal() * peak.sd;
    if (minute >= RATES.opens && minute < RATES.closes) return Math.floor(minute) * 60 + r.int(0, 59);
  }
}

function quantity(r: Rng, sku: Sku): number {
  if (sku.byWeight) return r.weighted(RATES.weights, (w) => w[1])[0];
  const x = r.next();
  const [p1, p2, p3] = RATES.quantity;
  if (x < p1) return 1;
  if (x < p1 + p2) return 2;
  if (x < p1 + p2 + p3) return 3;
  return r.int(4, 6);
}

export interface Generated {
  receipts: Receipt[];
  days: Map<string, DayInfo>;
  festivals: Festival[];
  /** Expected units wanted on each stock-out day (the demand the till could not sell). */
  stockOuts: { sku: Sku; date: string; expectedUnits: number }[];
}

export function generateReceipts(seed: number, catalogue: Sku[]): Generated {
  const festivals = festivalsForPeriod();
  const days = dayInfo(festivals);
  const byRole = (role: Role) => catalogue.find((s) => s.role === role)!;
  const cnyWindows = windowsOf(festivals).filter((w) => w.festival === "cny");
  const inCny = (date: string) => cnyWindows.some((w) => date >= w.from && date <= w.to);
  const stockOutOn = new Map<string, Set<string>>();
  for (const s of STOCK_OUTS) for (const d of datesBetween(s.from, s.to)) {
    if (!stockOutOn.has(d)) stockOutOn.set(d, new Set());
    stockOutOn.get(d)!.add(byRole(s.role).code);
  }
  const isOut = (sku: Sku, date: string) => stockOutOn.get(date)?.has(sku.code) ?? false;
  const homeItems = catalogue.filter((s) => s.p > 0);
  const walkInItems = catalogue.filter((s) => s.walkIn > 0);
  const walkInTotal = walkInItems.reduce((n, s) => n + s.walkIn, 0);
  const tradeItems = catalogue.filter((s) => s.trade && s.p > 0);
  const tin8 = byRole("tin8"), board8 = byRole("board8"), bags = byRole("pipingBags"), nozzle = byRole("nozzleSet");
  const mould = byRole("tartMould"), jam = byRole("jamTub"), matcha = byRole("matcha"), white = byRole("whiteCompound");
  const shortening = byRole("shortening"), improver = byRole("improver");
  const bundle = byRole("bundle"), bundleMould = byRole("bundleMould"), bundleTapioca = byRole("bundleTapioca");
  const boardBase = board8.p;
  const boardAdd = 1 - (1 - PAIRS.tinBoard.confidence) / (1 - boardBase);
  const earlyFrom = addDays(PERIOD.to, -(PAIRS.earlySign.lastDays - 1));

  const receipts: Receipt[] = [];
  const stockOuts: Generated["stockOuts"] = [];
  const line = (sku: Sku, qty: number, date: string, kind: LineKind = "sale", factor = 1): Line => ({
    sku, quantity: qty, kind, unitPrice: kind === "bundle-part" ? 0 : Math.round(priceOn(sku, date) * factor * 100) / 100,
  });

  for (const day of days.values()) {
    if (day.closed) continue;
    const r = rng(seed, `day:${day.date}`);
    const scale = RATES.weekday[weekday(day.date)]! * day.trend * day.traffic;
    const u = new Map(catalogue.map((s) => [s.code, upliftOn(s, day.windows)]));
    const today: Receipt[] = [];
    const out = stockOutOn.get(day.date);
    const receipt = (type: ReceiptType, lines: Line[], tags: string[] = [], tradeFlag = false): Receipt => ({
      id: "", date: day.date, second: receiptSecond(r), type, tradeFlag, lines, tags,
    });

    // Home bakers: each item independently.
    const homeCount = r.poisson(RATES.homePerDay * scale);
    for (let k = 0; k < homeCount; k++) {
      const chosen = new Set<Sku>();
      for (const s of homeItems) if (r.chance(Math.min(1, s.p * u.get(s.code)!))) chosen.add(s);
      const tags: string[] = [];
      const had = new Set(chosen);
      if (had.has(tin8) && !had.has(board8) && r.chance(boardAdd)) { chosen.add(board8); tags.push("pair:tin-board"); }
      if (had.has(bags) && !had.has(nozzle) && r.chance(PAIRS.pipingNozzle.bagsToNozzle)) { chosen.add(nozzle); tags.push("pair:bags-nozzle"); }
      if (had.has(nozzle) && !had.has(bags) && r.chance(PAIRS.pipingNozzle.nozzleToBags)) { chosen.add(bags); tags.push("pair:nozzle-bags"); }
      if (had.has(mould) && !had.has(jam) && inCny(day.date) && r.chance(PAIRS.tartJamCny.confidence)) { chosen.add(jam); tags.push("pair:mould-jam-cny"); }
      if (had.has(matcha) && !had.has(white) && day.date >= earlyFrom && r.chance(PAIRS.earlySign.confidence)) { chosen.add(white); tags.push("pair:early-sign"); }
      if (!chosen.size) continue;
      const lines: Line[] = [];
      for (const s of chosen) {
        lines.push(line(s, quantity(r, s), day.date));
        if (s === bundle) lines.push(line(bundleMould, 1, day.date, "bundle-part"), line(bundleTapioca, 1, day.date, "bundle-part"));
      }
      today.push(receipt("home", lines, tags));
    }

    // Walk-ins: one item each, item i with expected count walkInPerDay × scale × share_i × u_i.
    const walkInMean = RATES.walkInPerDay * scale * walkInItems.reduce((n, s) => n + (s.walkIn / walkInTotal) * u.get(s.code)!, 0);
    const walkInCount = r.poisson(walkInMean);
    for (let k = 0; k < walkInCount; k++) {
      const s = r.weighted(walkInItems, (x) => x.walkIn * u.get(x.code)!);
      today.push(receipt("walk-in", [line(s, quantity(r, s), day.date)]));
    }

    // Trade: more than 15 lines, carton quantities, trade price; some marked by the POS.
    const tradeCount = r.poisson(RATES.tradePerDay * RATES.tradeWeekday[weekday(day.date)]! * day.trend * day.traffic);
    for (let k = 0; k < tradeCount; k++) {
      const n = r.int(RATES.tradeLines.min, RATES.tradeLines.max);
      const chosen = new Set<Sku>();
      if (r.chance(PAIRS.tradeOnly.shorteningShare)) chosen.add(shortening);
      // Items out of stock today are not offered, so a trade receipt keeps its 16+ lines.
      const pool = tradeItems.filter((s) => u.get(s.code)! > 0 && !out?.has(s.code));
      while (chosen.size < n) chosen.add(r.weighted(pool, (s) => s.p * u.get(s.code)!));
      const tags: string[] = [];
      if (chosen.has(shortening) && !chosen.has(improver) && r.chance(PAIRS.tradeOnly.confidence)) { chosen.add(improver); tags.push("pair:trade-only"); }
      const tradeQuantity = (s: Sku) => {
        const wanted = s.byWeight ? r.int(2, 10) : r.pick(RATES.tradeQuantities);
        const cap = Math.max(1, Math.floor(RATES.tradeLineMaxRm / (priceOn(s, day.date) * RATES.tradePriceFactor)));
        return Math.min(wanted, cap);
      };
      const lines = [...chosen].map((s) => line(s, tradeQuantity(s), day.date, "sale", RATES.tradePriceFactor));
      today.push(receipt("trade", lines, tags, r.chance(RATES.tradeFlagged)));
    }

    // Tools that sell now and then.
    for (const v of INTERMITTENT.variants) {
      const sku = catalogue.find((s) => s.variant === v)!;
      if (r.chance(INTERMITTENT.dayChance)) today.push(receipt("intermittent", [line(sku, 1, day.date)], ["intermittent"]));
    }

    // Stock-outs: the demand was there, the till sold none.
    if (out) {
      for (const code of out) {
        const sku = catalogue.find((s) => s.code === code)!;
        const expected = RATES.homePerDay * scale * sku.p * u.get(code)! + RATES.walkInPerDay * scale * (sku.walkIn / walkInTotal) * u.get(code)!;
        stockOuts.push({ sku, date: day.date, expectedUnits: Math.round(expected * 100) / 100 });
      }
      for (const rc of today) rc.lines = rc.lines.filter((l) => !out.has(l.sku.code));
    }
    receipts.push(...today.filter((rc) => rc.lines.length > 0));
  }

  plantInjected(seed, catalogue, receipts, days);
  plantVoids(seed, catalogue, receipts, isOut);
  plantRefunds(seed, receipts, days, isOut);
  number(receipts);
  return { receipts, days, festivals, stockOuts };
}

/** Rare pairs, the fondant 40-of-60 pair and the Tuesday-only rose essence. */
function plantInjected(seed: number, catalogue: Sku[], receipts: Receipt[], days: Map<string, DayInfo>) {
  const r = rng(seed, "injected");
  const byRole = (role: Role) => catalogue.find((s) => s.role === role)!;
  const home = receipts.filter((rc) => rc.type === "home" && rc.lines.length < 8);
  const used = new Set<Receipt>();
  const take = (n: number) => {
    const picked: Receipt[] = [];
    while (picked.length < n) {
      const rc = r.pick(home);
      if (used.has(rc)) continue;
      used.add(rc);
      picked.push(rc);
    }
    return picked;
  };
  for (const rc of take(PAIRS.rare.receipts)) {
    rc.lines.push({ sku: byRole("rareA"), quantity: 1, unitPrice: priceOn(byRole("rareA"), rc.date), kind: "sale" }, { sku: byRole("rareB"), quantity: 1, unitPrice: priceOn(byRole("rareB"), rc.date), kind: "sale" });
    rc.tags.push("pair:rare");
  }
  const fondant = take(PAIRS.fondant.withA);
  fondant.forEach((rc, i) => {
    rc.lines.push({ sku: byRole("fondant"), quantity: 1, unitPrice: priceOn(byRole("fondant"), rc.date), kind: "sale" });
    rc.tags.push("pair:fondant");
    if (i < PAIRS.fondant.withBoth) {
      rc.lines.push({ sku: byRole("smoother"), quantity: 1, unitPrice: priceOn(byRole("smoother"), rc.date), kind: "sale" });
      rc.tags.push("pair:fondant-smoother");
    }
  });

  // Rose essence: Tuesdays only; exactly `salesInLast` of the last 8 open Tuesdays have one sale.
  const rose = byRole("roseEssence");
  const tuesdays = [...days.values()].filter((d) => !d.closed && weekday(d.date) === 2).map((d) => d.date);
  const last = tuesdays.slice(-TRUE_ZERO.lastTuesdays);
  const lastWithSale = new Set<string>();
  while (lastWithSale.size < TRUE_ZERO.salesInLast) lastWithSale.add(r.pick(last));
  for (const date of tuesdays) {
    const sells = last.includes(date) ? lastWithSale.has(date) : r.chance(TRUE_ZERO.tuesdayChance);
    if (!sells) continue;
    const dr = rng(seed, `rose:${date}`);
    receipts.push({ id: "", date, second: 12 * 3600 + dr.int(0, 5 * 3600), type: "true-zero", tradeFlag: false, tags: ["true-zero"], lines: [{ sku: rose, quantity: 1, unitPrice: priceOn(rose, date), kind: "sale" }] });
  }
}

/** A cashier scans an item and voids it on the same receipt: +1 then −1. */
function plantVoids(seed: number, catalogue: Sku[], receipts: Receipt[], isOut: (sku: Sku, date: string) => boolean) {
  const r = rng(seed, "voids");
  const items = catalogue.filter((s) => !s.byWeight && s.p > 0 && s.role !== "bundle");
  for (const rc of receipts) {
    if (rc.type !== "home" || !r.chance(RATES.voidShare)) continue;
    const sku = r.weighted(items, (s) => s.p);
    if (isOut(sku, rc.date)) continue;
    const price = priceOn(sku, rc.date);
    rc.lines.push({ sku, quantity: 1, unitPrice: price, kind: "void-scan" }, { sku, quantity: -1, unitPrice: price, kind: "void-cancel" });
    rc.tags.push("void");
  }
}

/** A customer brings one line back 1-5 open days later: a new receipt with a negative quantity. */
function plantRefunds(seed: number, receipts: Receipt[], days: Map<string, DayInfo>, isOut: (sku: Sku, date: string) => boolean) {
  const r = rng(seed, "refunds");
  const refunds: Receipt[] = [];
  for (const rc of receipts) {
    // Trade, now-and-then tools and the Tuesday-only item are never refunded (their ground truth stays exact).
    if (rc.type !== "home" && rc.type !== "walk-in") continue;
    if (!r.chance(RATES.refundShare)) continue;
    // Lines whose counts are planted exactly (rare pair, fondant, the bundle) are never refunded.
    const sold = rc.lines.filter((l) => l.kind === "sale" && !["rareA", "rareB", "fondant", "smoother", "bundle"].includes(l.sku.role ?? ""));
    if (!sold.length) continue;
    const back = r.pick(sold);
    let date = addDays(rc.date, r.int(1, 5));
    while (days.get(date)?.closed) date = addDays(date, 1);
    if (!days.has(date) || isOut(back.sku, date)) continue;
    refunds.push({
      id: "", date, second: receiptSecond(r), type: "refund", tradeFlag: false, tags: ["refund"], refundOf: "",
      lines: [{ sku: back.sku, quantity: -back.quantity, unitPrice: back.unitPrice, kind: "refund" }],
    });
    // Linked after numbering (ids do not exist yet).
    (refunds[refunds.length - 1] as Receipt & { original?: Receipt }).original = rc;
  }
  receipts.push(...refunds);
}

/** Order by time and give POS receipt numbers: SMP-yymmdd-nnnn (refunds SMP-yymmdd-Rnnnn). */
function number(receipts: Receipt[]) {
  receipts.sort((a, b) => a.date.localeCompare(b.date) || a.second - b.second);
  let date = "";
  let n = 0;
  for (const rc of receipts) {
    if (rc.date !== date) {
      date = rc.date;
      n = 0;
    }
    n++;
    rc.id = `SMP-${rc.date.slice(2).replace(/-/g, "")}-${rc.type === "refund" ? "R" : ""}${String(n).padStart(4, "0")}`;
  }
  for (const rc of receipts as (Receipt & { original?: Receipt })[]) {
    if (rc.original) {
      rc.refundOf = rc.original.id;
      delete rc.original;
    }
  }
}
