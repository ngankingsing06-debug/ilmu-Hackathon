// Ticket 17, criterion 3: each ground-truth item has a named check that tickets 06, 08, 09, 10, 15
// and 16 turn into tests. And the ground truth is true: every planted pattern is recomputed here
// from the written files (CSV and chat text), not from the generator's internals.
import { describe, expect, test } from "vitest";
import { DEFAULT_SEED, generateSampleShop, GROUND_TRUTH_CHECKS } from "../index.js";

const shop = generateSampleShop({ seed: DEFAULT_SEED });
const truth = JSON.parse(shop.files["ground-truth.json"]!);
const item = (id: string) => truth.items.find((i: { id: string }) => i.id === id);

function cells(line: string): string[] {
  const out: string[] = [];
  let cell = "", quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') { cell += '"'; i++; } else if (ch === '"') quoted = false; else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ",") { out.push(cell); cell = ""; } else cell += ch;
  }
  out.push(cell);
  return out;
}

interface Row { id: string; date: string; product: string; quantity: number; price: number; trade: boolean }
const rows: Row[] = shop.receiptParts.flatMap((p) =>
  shop.files[p]!.split("\n").slice(1).filter(Boolean).map((l) => {
    const [id, soldAt, product, quantity, price, type] = cells(l);
    return { id: id!, date: soldAt!.slice(0, 10), product: product!, quantity: Number(quantity), price: Number(price), trade: type === "trade" };
  }),
);
const receipts = new Map<string, Row[]>();
for (const r of rows) receipts.set(r.id, [...(receipts.get(r.id) ?? []), r]);
const isRefund = (id: string) => /-R\d+$/.test(id);
const isTrade = (lines: Row[]) => lines[0]!.trade || lines.length > 15;
const net = (lines: Row[]) => {
  const q = new Map<string, number>();
  for (const l of lines) q.set(l.product, (q.get(l.product) ?? 0) + l.quantity);
  return new Set([...q].filter(([, n]) => n > 0).map(([p]) => p));
};
const retail = [...receipts.values()].filter((l) => !isRefund(l[0]!.id) && !isTrade(l)).map((l) => ({ date: l[0]!.date, items: net(l) }));
const trade = [...receipts.values()].filter((l) => !isRefund(l[0]!.id) && isTrade(l)).map((l) => ({ date: l[0]!.date, items: net(l) }));
const catalogue = shop.files["catalogue.csv"]!.split("\n").slice(1).filter(Boolean).map(cells);
const name = (code: string) => catalogue.find((c) => c[0] === code)![1]!;

function stats(baskets: { items: Set<string> }[], a: string, b: string) {
  let A = 0, B = 0, AB = 0;
  for (const x of baskets) {
    if (x.items.has(a)) A++;
    if (x.items.has(b)) B++;
    if (x.items.has(a) && x.items.has(b)) AB++;
  }
  return { n: baskets.length, A, B, AB, confidence: AB / A, baseRate: B / baskets.length, lift: (AB * baskets.length) / (A * B) };
}
const cnyWindows: { from: string; to: string }[] = item("pair.tart-mould-jam-cny").planted.cnyWindows;
const inCny = (d: string) => cnyWindows.some((w) => d >= w.from && d <= w.to);

describe("every ground-truth item has a named check for a later ticket", () => {
  test("each item names a check; every check is used once; tickets 06, 08, 09, 10, 15 and 16 each get at least one", () => {
    const ids: string[] = truth.items.map((i: { id: string }) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
    expect([...ids].sort()).toEqual(Object.keys(GROUND_TRUTH_CHECKS).sort());
    for (const i of truth.items) {
      const check = GROUND_TRUTH_CHECKS[i.id as keyof typeof GROUND_TRUTH_CHECKS];
      expect(i.check).toBe(check.check);
      expect(i.tickets.length).toBeGreaterThan(0);
      for (const t of i.tickets) expect(["06", "08", "09", "10", "15", "16"]).toContain(t);
    }
    for (const t of ["06", "08", "09", "10", "15", "16"]) expect(truth.items.some((i: { tickets: string[] }) => i.tickets.includes(t))).toBe(true);
  });

  test("the research note's planted-pattern table is covered row by row", () => {
    const required = [
      "pair.tin-board-8in", "pair.piping-bags-nozzle", "pair.tart-mould-jam-cny", "pair.lotus-cookie-jar-festival-only",
      "pair.butter-sugar-base-rate", "pair.rare-vs-solid", "pair.chance-pairs", "pair.trade-only", "pair.bundle-code", "pair.early-sign",
      "demand.festival-uplift", "demand.trend", "stock.shelf-life", "days.closed", "days.stock-out", "days.true-zero",
      "import.decimal-lines", "import.refunds-and-voids", "quotes.extraction", "quotes.over-baseline", "calendar.festivals",
    ];
    for (const id of required) expect(item(id), id).toBeDefined();
  });
});

describe("the ground truth is in the files", () => {
  test("8-inch tin → 8-inch board: confidence about 0.45, board's base rate about 0.03, all year; the recorded counts are the files' counts", () => {
    const t = item("pair.tin-board-8in");
    const s = stats(retail, t.planted.a.product, t.planted.b.product);
    expect([s.A, s.B, s.AB]).toEqual([t.observed.a, t.observed.b, t.observed.both]);
    expect(s.confidence).toBeGreaterThan(0.38);
    expect(s.confidence).toBeLessThan(0.52);
    expect(s.baseRate).toBeGreaterThan(0.02);
    expect(s.baseRate).toBeLessThan(0.04);
  });

  test("piping bags ↔ nozzle set in both directions", () => {
    const t = item("pair.piping-bags-nozzle");
    expect(stats(retail, t.planted.a.product, t.planted.b.product).confidence).toBeGreaterThan(0.45);
    expect(stats(retail, t.planted.b.product, t.planted.a.product).confidence).toBeGreaterThan(0.45);
  });

  test("tart mould → jam inside CNY windows only", () => {
    const t = item("pair.tart-mould-jam-cny");
    expect(stats(retail.filter((x) => inCny(x.date)), t.planted.a.product, t.planted.b.product).confidence).toBeGreaterThan(0.45);
    expect(stats(retail.filter((x) => !inCny(x.date)), t.planted.a.product, t.planted.b.product).confidence).toBeLessThan(0.1);
  });

  test("lotus paste and cookie jars: associated when pooled, independent inside the CNY weeks", () => {
    const t = item("pair.lotus-cookie-jar-festival-only");
    expect(stats(retail, t.planted.a.product, t.planted.b.product).lift).toBeGreaterThan(1.4);
    const within = stats(retail.filter((x) => inCny(x.date)), t.planted.a.product, t.planted.b.product).lift;
    expect(within).toBeGreaterThan(0.6);
    expect(within).toBeLessThan(1.5);
  });

  test("butter and caster sugar: both common, independent", () => {
    const t = item("pair.butter-sugar-base-rate");
    const s = stats(retail, t.planted.a.product, t.planted.b.product);
    expect(s.A / s.n).toBeGreaterThan(0.1);
    expect(s.baseRate).toBeGreaterThan(0.1);
    expect(s.lift).toBeGreaterThan(0.9);
    expect(s.lift).toBeLessThan(1.1);
  });

  test("the rare pair is on exactly 2 of 2 receipts; the solid pair on 40 of 60", () => {
    const t = item("pair.rare-vs-solid");
    const rare = stats(retail, t.planted.rare.a.product, t.planted.rare.b.product);
    const solid = stats(retail, t.planted.solid.a.product, t.planted.solid.b.product);
    expect([rare.A, rare.B, rare.AB]).toEqual([2, 2, 2]);
    expect([solid.A, solid.B, solid.AB]).toEqual([60, 40, 40]);
  });

  test("the 200 listed chance pairs are independent (mean lift near 1)", () => {
    const pairs: [string, string][] = item("pair.chance-pairs").planted.pairs;
    expect(pairs).toHaveLength(200);
    const lifts = pairs.map(([a, b]) => stats(retail, name(a), name(b)).lift);
    const mean = lifts.reduce((n, l) => n + l, 0) / lifts.length;
    expect(mean).toBeGreaterThan(0.85);
    expect(mean).toBeLessThan(1.15);
  });

  test("shortening → bread improver on trade receipts, not on home bakers'", () => {
    const t = item("pair.trade-only");
    expect(stats(trade, t.planted.a.product, t.planted.b.product).confidence).toBeGreaterThan(0.7);
    expect(stats(retail, t.planted.a.product, t.planted.b.product).confidence).toBeLessThan(0.05);
  });

  test("the bundle line always carries its two parts at RM 0.00", () => {
    const t = item("pair.bundle-code");
    const withBundle = [...receipts.values()].filter((l) => l.some((x) => x.product === t.planted.bundle.product));
    expect(withBundle.length).toBeGreaterThan(20);
    for (const l of withBundle) {
      for (const part of t.planted.parts) expect(l.some((x) => x.product === part.product && x.price === 0)).toBe(true);
    }
  });

  test("matcha → white chocolate appears only in the last 4 weeks", () => {
    const t = item("pair.early-sign");
    expect(stats(retail.filter((x) => x.date >= t.planted.from), t.planted.a.product, t.planted.b.product).confidence).toBeGreaterThan(0.3);
    expect(stats(retail.filter((x) => x.date < t.planted.from), t.planted.a.product, t.planted.b.product).confidence).toBeLessThan(0.1);
  });

  test("closed days: CNY days 1-2 and Raya day 1 (research table) have no receipts at all", () => {
    const closed = ["2025-01-29", "2025-01-30", "2025-03-31", "2026-02-17", "2026-02-18", "2026-03-21"];
    expect(item("days.closed").planted.dates).toEqual(closed);
    for (const d of closed) expect(rows.some((r) => r.date === d)).toBe(false);
    expect(rows.some((r) => r.date === "2025-01-31")).toBe(true);
  });

  test("stock-out days: the item sells nothing on them, though it sells on the days around", () => {
    for (const s of item("days.stock-out").planted.days) {
      expect(rows.some((r) => r.date === s.date && r.product === s.product), `${s.product} ${s.date}`).toBe(false);
      expect(s.expectedUnitsWanted).toBeGreaterThan(0);
    }
    const first = item("days.stock-out").planted.days[0];
    expect(rows.some((r) => r.product === first.product && r.date < first.date && r.date >= "2025-12-01")).toBe(true);
  });

  test("rose essence sells on Tuesdays only, on exactly 2 of the last 8 Tuesdays", () => {
    const t = item("days.true-zero");
    const days = [...new Set(rows.filter((r) => r.product === t.planted.product).map((r) => r.date))];
    expect(days.length).toBeGreaterThan(20);
    for (const d of days) expect(new Date(`${d}T00:00:00Z`).getUTCDay()).toBe(2);
    expect(t.planted.lastTuesdays).toHaveLength(8);
    expect(t.planted.lastTuesdays.filter((d: string) => days.includes(d))).toHaveLength(2);
  });

  test("now-and-then tools sell 0-2 a week on average", () => {
    for (const tool of item("days.intermittent-tools").planted.items) {
      const units = rows.filter((r) => r.product === tool.product).reduce((n, r) => n + r.quantity, 0);
      const weeks = 795 / 7;
      expect(units / weeks).toBeGreaterThan(0.6);
      expect(units / weeks).toBeLessThan(1.5);
    }
  });

  test("trade receipts: 2-5% of receipts, all over 15 lines, some marked and some not; no other receipt has over 15 lines", () => {
    const all = [...receipts.values()].filter((l) => !isRefund(l[0]!.id));
    const marked = all.filter((l) => l[0]!.trade);
    const long = all.filter((l) => l.length > 15);
    expect(marked.every((l) => l.length > 15)).toBe(true);
    expect(long.length / all.length).toBeGreaterThan(0.02);
    expect(long.length / all.length).toBeLessThan(0.05);
    expect(marked.length).toBeGreaterThan(0);
    expect(long.length - marked.length).toBeGreaterThan(0);
    expect(long.length).toBe(item("import.trade-receipts").observed.tradeReceipts);
  });

  test("refunds: about 0.5% of retail receipts, later, of a product on the original receipt, negative; decimals only on weighed items", () => {
    const refunds = item("import.refunds-and-voids").planted.refunds;
    expect(refunds.length / retail.length).toBeGreaterThan(0.003);
    expect(refunds.length / retail.length).toBeLessThan(0.007);
    for (const r of refunds) {
      const original = receipts.get(r.refundOf)!;
      const back = receipts.get(r.receipt)!;
      expect(back[0]!.date > original[0]!.date).toBe(true);
      expect(back[0]!.quantity).toBeLessThan(0);
      expect(original.some((l) => l.product === back[0]!.product)).toBe(true);
    }
    const weighed = new Set(catalogue.filter((c) => c[8] === "yes").map((c) => c[1]));
    const decimals = rows.filter((r) => !Number.isInteger(r.quantity));
    expect(decimals.length).toBeGreaterThan(500);
    for (const r of decimals) expect(weighed.has(r.product)).toBe(true);
  });

  test("the trend: the last 12 months have about 8% more receipts than the 12 before", () => {
    const ids = [...receipts.keys()].filter((id) => !isRefund(id));
    const count = (from: string, to: string) => ids.filter((id) => receipts.get(id)![0]!.date >= from && receipts.get(id)![0]!.date <= to).length;
    const growth = count("2025-12-01", "2026-11-30") / count("2024-12-01", "2025-11-30");
    expect(growth).toBeGreaterThan(1.05);
    expect(growth).toBeLessThan(1.11);
  });

  test("festival uplift: butter in the CNY 2026 window sells at about uplift × traffic of the plain weeks around it", () => {
    const t = item("demand.festival-uplift");
    const butter = t.planted.items.find((i: { product: string; festival: string }) => i.festival === "cny" && /Lembu Emas Unsalted butter 250 g/.test(i.product));
    const w = cnyWindows.find((x) => x.from.startsWith("2026"))!;
    const plain = (d: string) => (d >= "2025-11-01" && d < "2025-12-01") || (d >= "2026-04-20" && d < "2026-05-20");
    const perDay = (pred: (d: string) => boolean) => {
      const days = new Set(rows.filter((r) => pred(r.date)).map((r) => r.date));
      return rows.filter((r) => pred(r.date) && r.product === butter.product && r.quantity > 0 && !r.trade).length / days.size;
    };
    const ratio = perDay((d) => d >= w.from && d <= w.to) / perDay(plain);
    expect(butter.unitsMultiplier).toBeCloseTo(2.7, 5);
    expect(ratio).toBeGreaterThan(2.7 * 0.8);
    expect(ratio).toBeLessThan(2.7 * 1.2);
  });

  test("butter's shelf life is 60 days", () => {
    const butter = item("stock.shelf-life").planted.items.find((i: { product: string }) => /Lembu Emas Unsalted butter 250 g/.test(i.product));
    expect(butter.shelfLifeDays).toBe(60);
  });

  test("every quote's price is written on its source line; corrections point at what they replace; one quote is 15% over baseline", () => {
    for (const q of truth.quotes) {
      let text: string;
      if (q.line !== null) text = shop.files[q.file]!.split("\n")[q.line - 1]!;
      else text = JSON.parse(shop.files[q.file]!).messages.find((m: { id: number }) => m.id === q.messageId).text;
      const stated = Number(q.statedPrice);
      expect(text.includes(stated.toFixed(2)) || text.includes(`RM ${stated}`), `${q.id}: ${text}`).toBe(true);
      expect(Math.abs(q.unitPrice * q.packUnits - q.packPrice)).toBeLessThan(0.01);
    }
    const corrected = truth.quotes.filter((q: { supersedes: string | null }) => q.supersedes);
    expect(corrected.length).toBeGreaterThanOrEqual(2);
    for (const c of corrected) expect(truth.quotes.find((q: { id: string }) => q.id === c.supersedes).supersededBy).toBe(c.id);
    const high = truth.quotes.filter((q: { overBaseline: number; supersededBy: string | null }) => !q.supersededBy && q.overBaseline >= 1.12);
    expect(high.map((q: { id: string }) => q.id)).toEqual(item("quotes.over-baseline").planted.quote);
    expect(high[0].overBaseline).toBeCloseTo(1.15, 1);
    expect(new Set(truth.quotes.map((q: { language: string }) => q.language))).toEqual(new Set(["ms", "en", "zh", "mixed"]));
  });

  test("the festival calendar in the ground truth has CNY and Mid-Autumn 2027 computed as 6 Feb and 15 Sep", () => {
    const festivals = item("calendar.festivals").planted.festivals;
    expect(festivals.find((f: { festival: string; day1: string }) => f.festival === "cny" && f.day1.startsWith("2027")).day1).toBe("2027-02-06");
    expect(festivals.find((f: { festival: string; day1: string }) => f.festival === "mid-autumn" && f.day1.startsWith("2027")).day1).toBe("2027-09-15");
  });
});
