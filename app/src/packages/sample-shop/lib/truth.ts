/**
 * The ground truth: every planted pattern, with the values planted and the values that came out in
 * this seed's files, and the named check a later ticket turns into a test.
 */
import type { Festival } from "../festivals.js";
import type { Role, Sku } from "./catalogue.js";
import type { QuoteTruth } from "./chats.js";
import { CLOSED, INTERMITTENT, PAIRS, PERIOD, RATES, TRUE_ZERO, WINDOWS } from "./model.js";
import { rng } from "./random.js";
import { addDays, upliftOn, weekday, windowsOf, type Generated, type Receipt } from "./receipts.js";

export type Ticket = "06" | "08" | "09" | "10" | "15" | "16";

/** Named checks: what a later ticket asserts against this ground truth. Ids are stable. */
export const GROUND_TRUTH_CHECKS = {
  "pair.tin-board-8in": { tickets: ["10"], check: "8-inch round tin → 8-inch board is found, ranked in the top 3 by Wilson lower bound minus base rate, and survives Benjamini-Hochberg at 10%" },
  "pair.piping-bags-nozzle": { tickets: ["10"], check: "Piping bags ↔ nozzle set is found in both directions" },
  "pair.tart-mould-jam-cny": { tickets: ["10", "15"], check: "Pineapple tart mould → pineapple jam is found as a CNY season rule and not as an all-year rule" },
  "pair.lotus-cookie-jar-festival-only": { tickets: ["10"], check: "Lotus paste and cookie jars (both up in CNY weeks, independent within each week) are not shown: week-stratified CMH rejects them although pooled Fisher would show them" },
  "pair.butter-sugar-base-rate": { tickets: ["10"], check: "Butter and caster sugar (high base rates, independent) are not at the top of any list once the base rate is subtracted" },
  "pair.rare-vs-solid": { tickets: ["10"], check: "The pair seen on 2 of 2 receipts ranks below the pair seen on 40 of 60" },
  "pair.chance-pairs": { tickets: ["10"], check: "Among the ~200 independent pairs listed, the share shown is at most the FDR expectation (repeat over 20 seeds: mean false share ≤ 10%)" },
  "pair.trade-only": { tickets: ["10"], check: "Shortening → bread improver is absent from home-baker rules and present in the B2B (trade) rules" },
  "pair.bundle-code": { tickets: ["10"], check: "The POS bundle code's two parts (RM 0.00 lines under the bundle line) are not reported as a discovery" },
  "pair.early-sign": { tickets: ["10"], check: "Matcha → white compound chocolate, present only in the last 4 weeks, is labelled \"early sign\", not a rule" },
  "demand.festival-uplift": { tickets: ["16"], check: "Computed per-item festival uplift matches the planted uplift × traffic within tolerance (hand-worked), after removing the trend" },
  "demand.trend": { tickets: ["16"], check: "Computed growth matches the planted +8% a year within tolerance" },
  "stock.shelf-life": { tickets: ["16"], check: "A festival order never exceeds what sells within the item's shelf life (butter 60 days)" },
  "days.closed": { tickets: ["08"], check: "Closed days stay missing (not zero) in the demand history" },
  "days.stock-out": { tickets: ["08"], check: "Stock-out days stay missing (not zero) for the item out of stock; its demand that day is not learnt as 0" },
  "days.true-zero": { tickets: ["08"], check: "True zeros are zero: rose essence sold once on 2 of the last 8 Tuesdays → 0.25 a Tuesday" },
  "days.intermittent-tools": { tickets: ["08"], check: "Tools selling 0-2 a week get a rate near the planted daily chance, not a daily forecast of 0 or 1" },
  "import.decimal-lines": { tickets: ["09"], check: "Weighed-filling lines (0.25-2 kg) import and their receipts are not hidden" },
  "import.refunds-and-voids": { tickets: ["09"], check: "Refund receipts and voided lines import; refunds net out against the original sale; voids net to zero" },
  "import.trade-receipts": { tickets: ["09", "10"], check: "Trade receipts are kept apart: those marked `trade` and the unmarked ones with more than 15 lines" },
  "quotes.extraction": { tickets: ["06", "09"], check: "Reading the Supplier chats extracts every true quote (item, pack, price, minimum, valid-until, source line): precision and recall against this list" },
  "quotes.corrections": { tickets: ["06", "09"], check: "A price corrected later in the thread is replaced by the correction, not kept as a second price" },
  "quotes.over-baseline": { tickets: ["06"], check: "The quote 15% above the Supplier's own baseline is flagged" },
  "calendar.festivals": { tickets: ["15"], check: "CNY and Mid-Autumn 2027 are computed as 6 Feb and 15 Sep; Raya, Haji and Deepavali come from the confirmed (gazetted) list" },
} as const satisfies Record<string, { tickets: readonly Ticket[]; check: string }>;

export type CheckId = keyof typeof GROUND_TRUTH_CHECKS;

export interface TruthItem {
  id: CheckId;
  tickets: readonly Ticket[];
  check: string;
  planted: Record<string, unknown>;
  observed: Record<string, unknown>;
}

const round = (n: number, digits = 4) => Math.round(n * 10 ** digits) / 10 ** digits;

/** Retail baskets the way a miner sees them: not trade, not refunds; an item is in when its net quantity is above 0. */
export function basketsOf(receipts: Receipt[]) {
  const isTrade = (r: Receipt) => r.type === "trade";
  const net = (r: Receipt) => {
    const q = new Map<string, number>();
    for (const l of r.lines) q.set(l.sku.code, (q.get(l.sku.code) ?? 0) + l.quantity);
    return new Set([...q].filter(([, n]) => n > 0).map(([c]) => c));
  };
  return {
    retail: receipts.filter((r) => !isTrade(r) && r.type !== "refund").map((r) => ({ date: r.date, items: net(r) })),
    trade: receipts.filter(isTrade).map((r) => ({ date: r.date, items: net(r) })),
  };
}

export function pairStats(baskets: { items: Set<string> }[], a: string, b: string) {
  let A = 0, B = 0, AB = 0;
  for (const x of baskets) {
    const ha = x.items.has(a), hb = x.items.has(b);
    if (ha) A++;
    if (hb) B++;
    if (ha && hb) AB++;
  }
  const n = baskets.length;
  return { receipts: n, a: A, b: B, both: AB, confidence: A ? round(AB / A) : null, baseRateB: n ? round(B / n) : null, lift: A && B ? round((AB * n) / (A * B), 3) : null };
}

export function buildTruth(input: { seed: number; catalogue: Sku[]; generated: Generated; quotes: QuoteTruth[]; festivals: Festival[] }): TruthItem[] {
  const { catalogue, generated, quotes, festivals } = input;
  const role = (r: Role) => catalogue.find((s) => s.role === r)!;
  const ref = (s: Sku) => ({ sku: s.code, product: s.name });
  const { retail, trade } = basketsOf(generated.receipts);
  const cny = windowsOf(festivals).filter((w) => w.festival === "cny");
  const inCny = (d: string) => cny.some((w) => d >= w.from && d <= w.to);
  const earlyFrom = addDays(PERIOD.to, -(PAIRS.earlySign.lastDays - 1));
  const item = (id: CheckId, planted: Record<string, unknown>, observed: Record<string, unknown>): TruthItem => ({ id, ...GROUND_TRUTH_CHECKS[id], planted, observed });

  // ~200 pairs that nothing links: all-year home items with no festival uplift and no planted role.
  const plain = catalogue.filter((s) => s.p >= 0.01 && !s.role && !s.festivalOnly && festivals.every((f) => !WINDOWS[f.festival] || upliftOn(s, [f.festival]) === 1));
  const r = rng(input.seed, "chance-pairs");
  const chance = new Map<string, [Sku, Sku]>();
  while (chance.size < 200) {
    const a = r.pick(plain), b = r.pick(plain);
    if (a === b) continue;
    const [x, y] = a.code < b.code ? [a, b] : [b, a];
    chance.set(`${x.code}|${y.code}`, [x, y]);
  }

  const out: TruthItem[] = [
    item("pair.tin-board-8in", { a: ref(role("tin8")), b: ref(role("board8")), confidenceOnHomeReceipts: PAIRS.tinBoard.confidence, boardOwnChanceOnHomeReceipts: role("board8").p, allYear: true }, pairStats(retail, role("tin8").code, role("board8").code)),
    item("pair.piping-bags-nozzle", { a: ref(role("pipingBags")), b: ref(role("nozzleSet")), ...PAIRS.pipingNozzle }, { bagsToNozzle: pairStats(retail, role("pipingBags").code, role("nozzleSet").code), nozzleToBags: pairStats(retail, role("nozzleSet").code, role("pipingBags").code) }),
    item("pair.tart-mould-jam-cny", { a: ref(role("tartMould")), b: ref(role("jamTub")), confidenceInCnyWindows: PAIRS.tartJamCny.confidence, outsideCny: "independent", cnyWindows: cny }, { inCnyWindows: pairStats(retail.filter((x) => inCny(x.date)), role("tartMould").code, role("jamTub").code), outsideCnyWindows: pairStats(retail.filter((x) => !inCny(x.date)), role("tartMould").code, role("jamTub").code), allYear: pairStats(retail, role("tartMould").code, role("jamTub").code) }),
    item("pair.lotus-cookie-jar-festival-only", { a: ref(role("lotusTub")), b: ref(role("cookieJar")), withinDay: "independent draws", sharedWeeks: "CNY windows: both uplifted there (factors in demand.festival-uplift)" }, { pooled: pairStats(retail, role("lotusTub").code, role("cookieJar").code), inCnyWindows: pairStats(retail.filter((x) => inCny(x.date)), role("lotusTub").code, role("cookieJar").code), outsideCnyWindows: pairStats(retail.filter((x) => !inCny(x.date)), role("lotusTub").code, role("cookieJar").code) }),
    item("pair.butter-sugar-base-rate", { a: ref(role("butter")), b: ref(role("caster")), chanceA: role("butter").p, chanceB: role("caster").p, relation: "independent" }, pairStats(retail, role("butter").code, role("caster").code)),
    item("pair.rare-vs-solid", { rare: { a: ref(role("rareA")), b: ref(role("rareB")), receiptsWithBoth: PAIRS.rare.receipts, receiptsWithA: PAIRS.rare.receipts }, solid: { a: ref(role("fondant")), b: ref(role("smoother")), receiptsWithA: PAIRS.fondant.withA, receiptsWithBoth: PAIRS.fondant.withBoth } }, { rare: pairStats(retail, role("rareA").code, role("rareB").code), solid: pairStats(retail, role("fondant").code, role("smoother").code) }),
    item("pair.chance-pairs", { pairs: [...chance.values()].map(([a, b]) => [a.code, b.code]), relation: "independent draws, no festival uplift" }, { lifts: [...chance.values()].map(([a, b]) => pairStats(retail, a.code, b.code).lift) }),
    item("pair.trade-only", { a: ref(role("shortening")), b: ref(role("improver")), confidenceOnTradeReceipts: PAIRS.tradeOnly.confidence, onRetailReceipts: "independent" }, { trade: pairStats(trade, role("shortening").code, role("improver").code), retail: pairStats(retail, role("shortening").code, role("improver").code) }),
    item("pair.bundle-code", { bundle: ref(role("bundle")), parts: [ref(role("bundleMould")), ref(role("bundleTapioca"))], partsPrice: 0 }, { bundleReceipts: retail.filter((x) => x.items.has(role("bundle").code)).length, withBothParts: retail.filter((x) => x.items.has(role("bundle").code) && x.items.has(role("bundleMould").code) && x.items.has(role("bundleTapioca").code)).length }),
    item("pair.early-sign", { a: ref(role("matcha")), b: ref(role("whiteCompound")), from: earlyFrom, to: PERIOD.to, confidence: PAIRS.earlySign.confidence }, { before: pairStats(retail.filter((x) => x.date < earlyFrom), role("matcha").code, role("whiteCompound").code), lastWeeks: pairStats(retail.filter((x) => x.date >= earlyFrom), role("matcha").code, role("whiteCompound").code) }),
    item("demand.festival-uplift", {
      rule: "expected units = base × weekday × trend × traffic × uplift; overlapping windows take the largest uplift and traffic",
      windows: Object.fromEntries(Object.entries(WINDOWS).map(([k, w]) => [k, { weeksBefore: w.weeks, traffic: w.traffic }])),
      items: catalogue.flatMap((s) => Object.entries(WINDOWS).flatMap(([k, w]) => {
        const u = upliftOn(s, [k as Festival["festival"]]);
        if (s.festivalOnly || u === 1) return [];
        const planted = ["tartMould", "jamTub", "tin8", "board8", "pipingBags", "nozzleSet", "bundle", "bundleMould", "bundleTapioca", "cream", "cakeFlour"];
        return [{ ...ref(s), festival: k, uplift: u, traffic: w.traffic, unitsMultiplier: round(u * w.traffic, 3), cleanForTesting: !planted.includes(s.role ?? "") }];
      })),
      festivalOnly: catalogue.filter((s) => s.festivalOnly).map((s) => ({ ...ref(s), festival: s.festivalOnly })),
    }, {}),
    item("demand.trend", { growthPerYear: RATES.growthPerYear, compounding: "daily", appliesTo: "every receipt type" }, {}),
    item("stock.shelf-life", { items: catalogue.filter((s) => s.shelfLifeDays !== null).map((s) => ({ ...ref(s), shelfLifeDays: s.shelfLifeDays, chilled: s.chilled })) }, {}),
    item("days.closed", { rule: CLOSED, dates: [...generated.days.values()].filter((d) => d.closed).map((d) => d.date) }, { receiptsOnClosedDays: generated.receipts.filter((x) => generated.days.get(x.date)?.closed).length }),
    item("days.stock-out", { days: generated.stockOuts.map((s) => ({ ...ref(s.sku), date: s.date, expectedUnitsWanted: s.expectedUnits })) }, {
      linesOnStockOutDays: generated.stockOuts.reduce((n, s) => n + generated.receipts.filter((x) => x.date === s.date && x.lines.some((l) => l.sku.code === s.sku.code)).length, 0),
    }),
    (() => {
      const rose = role("roseEssence");
      const tuesdays = [...generated.days.values()].filter((d) => !d.closed && weekday(d.date) === 2).map((d) => d.date).slice(-TRUE_ZERO.lastTuesdays);
      const sold = tuesdays.filter((d) => generated.receipts.some((x) => x.date === d && x.lines.some((l) => l.sku.code === rose.code)));
      return item("days.true-zero", { ...ref(rose), soldOn: "Tuesdays only", tuesdayChance: TRUE_ZERO.tuesdayChance, lastTuesdays: tuesdays, expectedPerTuesday: TRUE_ZERO.salesInLast / TRUE_ZERO.lastTuesdays }, { lastTuesdaysWithASale: sold });
    })(),
    item("days.intermittent-tools", { items: INTERMITTENT.variants.map((v) => ref(catalogue.find((s) => s.variant === v)!)), dayChance: INTERMITTENT.dayChance, expectedPerWeek: round(INTERMITTENT.dayChance * 7, 2) }, {
      units: Object.fromEntries(INTERMITTENT.variants.map((v) => {
        const code = catalogue.find((s) => s.variant === v)!.code;
        return [code, generated.receipts.reduce((n, x) => n + x.lines.filter((l) => l.sku.code === code).reduce((m, l) => m + l.quantity, 0), 0)];
      })),
    }),
    item("import.decimal-lines", { items: catalogue.filter((s) => s.byWeight).map(ref), kgPerLine: RATES.weights.map((w) => w[0]) }, { lines: generated.receipts.reduce((n, x) => n + x.lines.filter((l) => !Number.isInteger(l.quantity)).length, 0) }),
    item("import.refunds-and-voids", { refundShare: RATES.refundShare, voidShare: RATES.voidShare, refunds: generated.receipts.filter((x) => x.type === "refund").map((x) => ({ receipt: x.id, refundOf: x.refundOf, sku: x.lines[0]!.sku.code, quantity: x.lines[0]!.quantity })) }, {
      refundReceipts: generated.receipts.filter((x) => x.type === "refund").length,
      receiptsWithAVoid: generated.receipts.filter((x) => x.tags.includes("void")).length,
    }),
    item("import.trade-receipts", { share: "about 3.5% of receipts", flaggedShare: RATES.tradeFlagged, linesAtLeast: RATES.tradeLines.min, column: "customer_type = trade" }, {
      tradeReceipts: generated.receipts.filter((x) => x.type === "trade").length,
      flagged: generated.receipts.filter((x) => x.type === "trade" && x.tradeFlag).length,
      unflagged: generated.receipts.filter((x) => x.type === "trade" && !x.tradeFlag).length,
      tradeReceiptIds: generated.receipts.filter((x) => x.type === "trade").map((x) => x.id),
    }),
    item("quotes.extraction", { quotes: quotes.map((q) => q.id) }, { count: quotes.length }),
    item("quotes.corrections", { corrections: quotes.filter((q) => q.supersedes).map((q) => ({ correct: q.id, replaces: q.supersedes })) }, {}),
    item("quotes.over-baseline", { quote: quotes.filter((q) => q.variants.includes("over-baseline-15")).map((q) => q.id), overBaseline: 1.15 }, { overBaseline: quotes.filter((q) => q.variants.includes("over-baseline-15")).map((q) => q.overBaseline) }),
    item("calendar.festivals", { festivals }, {}),
  ];
  return out;
}
