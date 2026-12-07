// The Reports trend's numbers and words (seam 1 of the trend build, 2026-12-07): the summary, high and low with ties,
// the forecast and its likely range, and x-axis labels that never touch each other or the Today label.
import { describe, expect, it } from "vitest";
import { translate } from "../locale";
import { trendStrings } from "../locale-trend";
import {
  bucketHighLow, buckets, compareShift, dayReason, daysBetween, linePath, festivalLift, forecast, forecastBuckets, join, monthForecastDays, predictionNotes, niceTop, highLow, labelWidth, matched, shiftDate,
  summarize, summaryText, ticks, trendIndex, unitFor, weekdayOf,
  type Bucket, type Segment, type TrendCategoryDay, type TrendData, type TrendDay, type TrendNextMonth, type Words,
} from "./sales-trend-model";

const TODAY = "2026-12-07"; // a Monday
const PERIOD = { from: "2026-11-10", to: TODAY };

function day(date: string, shop: number, trade: number): TrendDay {
  return {
    date, revenue: shop + trade, receipts: 10, units: 20, tradeRevenue: trade, tradeReceipts: trade ? 1 : 0, tradeUnits: trade ? 5 : 0,
    unmarkedTrade: 0, bigReceipts: 0, bigRevenue: 0, bigTrade: 0, largest: trade || shop,
  };
}

/** 13 Oct – 7 Dec. Previous 28 days: shop 100 and trade 300 a day (Cakes 300, Bread 100); this range: 90 and 250
 * (Cakes 220, Bread 120). No import on 5–7 Dec, as the sample shop's POS export ends on Fri 4 Dec. */
function shop(): TrendData {
  const days: TrendDay[] = [], categories: TrendCategoryDay[] = [];
  for (let date = "2026-10-13"; date <= "2026-12-04"; date = shiftDate(date, 1)) {
    const now = date >= PERIOD.from;
    days.push(day(date, now ? 90 : 100, now ? 250 : 300));
    categories.push({ date, category: "Cakes", revenue: now ? 220 : 300, tradeRevenue: now ? 200 : 250 });
    categories.push({ date, category: "Bread", revenue: now ? 120 : 100, tradeRevenue: now ? 50 : 50 });
  }
  return { from: "2026-10-13", today: TODAY, days, categories, covered: [{ from: "2026-10-13", to: "2026-12-04" }], importedTo: "2026-12-04" };
}

const words: Words = {
  t: (key, values) => translate("en", key, values),
  percent: (share) => (share * 100).toFixed(1) + "%",
  whole: (amount) => Math.round(amount).toLocaleString("en-MY"),
  longDate: (date) => new Date(date + "T00:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }),
};
const plain = (parts: Segment[]) => parts.map((p) => p.strong ? `**${p.text}**` : p.text).join("");

describe("the summary", () => {
  it("splits the change by customer, the bigger mover first, with each one's share of the drop and the category that moved most", () => {
    const index = trendIndex(shop());
    const summary = summarize(index, PERIOD, { categories: true });
    expect(plain(summaryText(summary, words))).toBe(
      "Revenue is **down 15.0%** vs the previous 28 days (25 days with a POS import in both): " +
      "trade orders **down 16.7%** (RM 1,250 less, 83% of the drop); shop customers **down 10.0%** (RM 250 less, 17% of the drop). " +
      "Biggest category drop: **Cakes**, RM 2,000 less.");
    expect(plain(summaryText(summary, words, { brief: true }))).toBe(
      "Revenue is **down 15.0%**: trade orders down 16.7% (83% of the drop), shop customers down 10.0% (17% of the drop).");
  });

  it("says a customer type had no sales in either period, rather than calling it new", () => {
    const data = shop();
    for (const row of data.days) Object.assign(row, day(row.date, row.date >= PERIOD.from ? 90 : 100, 0));
    expect(plain(summaryText(summarize(trendIndex(data), PERIOD, { categories: false }), words))).toBe(
      "Revenue is **down 10.0%** vs the previous 28 days (25 days with a POS import in both): " +
      "shop customers **down 10.0%** (RM 250 less, 100% of the drop); no trade orders in either period.");
  });

  it("never names products with no category as the category that moved most", () => {
    const data = shop();
    for (const row of data.categories) if (row.category === "Cakes") row.category = "";
    const text = plain(summaryText(summarize(trendIndex(data), PERIOD, { categories: true }), words));
    expect(text).not.toContain("Biggest category drop");
    expect(text).not.toContain("**Bread**");
  });

  it("gives no share to a customer type that moved against the whole, and no category for one product", () => {
    const data = shop();
    for (const row of data.days) if (row.date >= PERIOD.from) Object.assign(row, day(row.date, 130, 250)); // shop up, trade down
    const summary = summarize(trendIndex(data), PERIOD, { categories: false });
    expect(plain(summaryText(summary, words))).toBe(
      "Revenue is **down 5.0%** vs the previous 28 days (25 days with a POS import in both): " +
      "trade orders **down 16.7%** (RM 1,250 less); shop customers **up 30.0%** (RM 750 more).");
  });

  it("says plainly when there is nothing to compare: no earlier import, or none in the range", () => {
    const data = shop();
    data.days = data.days.filter((row) => row.date >= PERIOD.from);
    expect(plain(summaryText(summarize(trendIndex(data), PERIOD, { categories: true }), words))).toBe(
      "Nothing to compare with yet: sales were first imported on Tue 10 Nov, so the previous 28 days have no POS import.");
    data.days = data.days.filter((row) => row.date < PERIOD.from);
    expect(plain(summaryText(summarize(trendIndex(data), PERIOD, { categories: true }), words))).toBe(
      "No POS import in this range yet, so there is nothing to compare.");
  });

  it("asks to read it loosely when under 7 days can be compared", () => {
    const week = { from: "2026-12-01", to: TODAY };
    const text = plain(summaryText(summarize(trendIndex(shop()), week, { categories: false }), words));
    expect(text).toContain("(4 days with a POS import in both)");
    expect(text).toMatch(/Only 4 days can be compared, so read this loosely\.$/);
  });

  it("compares matched days only", () => {
    const values = [1, 2, null, 4, 10, null, 30, 40];
    expect(matched(values, 4, 4)).toMatchObject({ n: 2, current: 50, previous: 5, diff: 45 });
  });
});

describe("plain words", () => {
  it("says one day in the singular and the day before for a 1-day range", () => {
    const one = { from: "2026-12-04", to: "2026-12-04" };
    expect(plain(summaryText(summarize(trendIndex(shop()), one, { categories: false }), words))).toBe(
      "Revenue is **unchanged** vs the day before: trade orders **unchanged**; shop customers **unchanged**.");
  });

  it("says nothing sold in either period, rather than calling it new (review app r2 important 1)", () => {
    const data = shop();
    for (const row of data.days) Object.assign(row, day(row.date, 0, 0));
    const summary = summarize(trendIndex(data), PERIOD, { categories: false });
    expect(plain(summaryText(summary, words))).toBe("No sales in this range or the previous 28 days.");
    expect(plain(summaryText(summary, words, { brief: true }))).toBe("No sales in this range or the previous 28 days.");
    expect(plain(summaryText(summarize(trendIndex(data), { from: "2026-12-04", to: "2026-12-04" }, { categories: false }), words)))
      .toBe("No sales on this day or the day before.");
  });

  it("does not ask to read 1 day loosely on a phone either", () => {
    const one = summarize(trendIndex(shop()), { from: "2026-12-04", to: "2026-12-04" }, { categories: false });
    expect(plain(summaryText(one, words, { brief: true }))).not.toContain("loosely");
  });

  it("shows the trend's own words in Chinese and Malay: no other strings file overrides them (review app r2 nit 2)", () => {
    for (const [key, [zh, ms]] of Object.entries(trendStrings)) {
      expect(translate("zh", key), key).toBe(zh);
      expect(translate("ms", key), key).toBe(ms);
    }
  });

  it("puts no space after a Chinese full stop", () => {
    expect(join("营收跌 9.5%。", "跌最多的分类：面粉。")).toBe("营收跌 9.5%。跌最多的分类：面粉。");
    expect(join("Revenue is down.", "Biggest drop.")).toBe("Revenue is down. Biggest drop.");
  });

  it("tops the axis just above the highest value (review app r1: a 39.9k peak got an 80k axis)", () => {
    expect(niceTop(39_900 * 1.02)).toBe(48_000);
    expect(niceTop(22_200 * 1.02)).toBe(24_000);
    expect(niceTop(33_100 * 1.02)).toBe(40_000);
    expect(niceTop(31 * 1.02)).toBe(32);
  });
});

describe("closed days", () => {
  it("are days an import covers with no receipt, and not days no import covers", () => {
    const data = shop();
    data.days = data.days.filter((d) => d.date !== "2026-11-17");
    const index = trendIndex(data);
    expect(index.closed(index.at("2026-11-17"))).toBe(true);
    expect(index.closed(index.at("2026-12-06"))).toBe(false);
    expect(index.closed(index.at("2026-11-18"))).toBe(false);
  });
});

describe("highest and lowest day", () => {
  it("finds ties and labels only when the days differ", () => {
    expect(highLow([5, 9, 9, 3, null, 3, 3], 0, 7)).toEqual({
      kind: "days", imported: [0, 1, 2, 3, 5, 6], labelled: true,
      high: { value: 9, days: [1, 2] }, low: { value: 3, days: [3, 5, 6] },
    });
    expect(highLow([4, 4, 4], 0, 3)).toMatchObject({ kind: "days", labelled: false });
    expect(highLow([0, 0, null], 0, 3)).toEqual({ kind: "zero", imported: 2 });
    expect(highLow([null, null], 0, 2)).toEqual({ kind: "none" });
  });
});

describe("the forecast", () => {
  /** 8 weeks to today (a Monday), Mondays at `monday` and other days alternating `a` / `b` week by week. */
  const weeks = (monday: number, a: number, b: number) => {
    const values: (number | null)[] = [];
    for (let i = 0; i < 56; i++) values.push(i % 7 === 0 ? monday : Math.floor(i / 7) % 2 ? a : b);
    return values; // index 55 is today; index i is a Monday when i % 7 === 0, so tomorrow (56) is one
  };

  it("is each weekday's mean over 8 weeks, with a 10%–90% range from how much those days varied", () => {
    const steady = forecast(weeks(100, 50, 50), 55)!;
    expect(steady.days.map((v) => Math.round(v))).toEqual([100, 50, 50, 50, 50, 50, 50]);
    expect(steady).toMatchObject({ sum: 400, low: 400, high: 400, sparse: false });
    const wobbly = forecast(weeks(100, 40, 60), 55)!;
    // 6 days of 40/60 alternating: variance 800 / 7 each; sd of the sum √(6 × 114.29) = 26.19
    expect(wobbly.sum).toBe(400);
    expect(wobbly.low).toBeCloseTo(400 - 1.28 * Math.sqrt(6 * 800 / 7), 6);
    expect(wobbly.high).toBeCloseTo(400 + 1.28 * Math.sqrt(6 * 800 / 7), 6);
  });

  it("is one flat daily average for something sold on fewer than 1 day in 4", () => {
    const values = Array.from({ length: 56 }, (_, i) => i % 10 === 3 ? 30 : 0);
    const flat = forecast(values, 55)!;
    expect(flat.sparse).toBe(true);
    expect(new Set(flat.days).size).toBe(1);
    expect(flat.sum).toBeCloseTo(7 * 180 / 56, 6);
  });

  it("is not given with under 2 weeks of imports", () => {
    expect(forecast([...Array(50).fill(null), 5, 5, 5, 5, 5, 5], 55)).toBeNull();
  });
});

describe("the notes under the chart, as short bullets (user 2026-12-07, pic/reports-trend/05)", () => {
  const big = (bigReceipts: number, bigTrade: number, largest = 2000) => ({ bigReceipts, bigTrade, largest });
  const rm0 = (v: number) => `RM ${v}`;

  it("says why the highest day was high in one line: its big orders, and whether they were trade", () => {
    expect(dayReason(big(6, 6), { low: false, usual: null, rm0 })).toEqual([{ key: "{n} trade orders over RM 1,000", values: { n: 6 } }]);
    expect(dayReason(big(1, 1), { low: false, usual: null, rm0 })).toEqual([{ key: "1 trade order over RM 1,000", values: { n: 1 } }]);
    expect(dayReason(big(3, 1), { low: false, usual: null, rm0 })).toEqual([{ key: "{n} orders over RM 1,000, {trade} of them trade", values: { n: 3, trade: 1 } }]);
    expect(dayReason(big(2, 0), { low: false, usual: null, rm0 })).toEqual([{ key: "{n} orders over RM 1,000", values: { n: 2 } }]);
    expect(dayReason(big(0, 0, 141), { low: false, usual: null, rm0 })).toEqual([{ key: "No order over RM 1,000; the largest was {amount}", values: { amount: "RM 141" } }]);
  });

  it("reads the lowest day against a usual same weekday, when there is one", () => {
    expect(dayReason(big(0, 0, 141), { low: true, usual: { weekday: "Wednesday", amount: "RM 18.7k" }, rm0 })).toEqual([
      { key: "No order over RM 1,000", values: {} },
      { key: "A usual {weekday} makes {usual}", values: { weekday: "Wednesday", usual: "RM 18.7k" } },
    ]);
    expect(dayReason(big(0, 0, 141), { low: true, usual: null, rm0 })).toEqual([{ key: "No order over RM 1,000", values: {} }]);
  });

  const outlook = { days: [], sum: 93200, low: 64300, high: 122100, sparse: false, usual: 13400, recent: 17300 };
  const k = (v: number) => `RM ${(v / 1000).toFixed(1)}k`;

  it("gives the prediction's total and range, how it is worked out, and whether sales run faster than usual", () => {
    expect(predictionNotes(outlook, { short: k, festival: null })).toEqual([
      { title: { key: "About {amount} over the 7 days", values: { amount: "RM 93.2k" } }, text: { key: "Likely between {low} and {high}", values: { low: "RM 64.3k", high: "RM 122.1k" } } },
      { title: { key: "How it is worked out", values: {} }, text: { key: "Each day is the same weekday's average over the last 8 weeks", values: {} } },
      { title: { key: "Selling faster lately", values: {} }, text: { key: "Last week {recent} a day, usual {usual}", values: { recent: "RM 17.3k", usual: "RM 13.4k" } } },
    ]);
  });

  it("says slower too, and nothing when the last week is within 10% of usual", () => {
    const slower = predictionNotes({ ...outlook, recent: 11000 }, { short: k, festival: null });
    expect(slower.at(-1)!.title.key).toBe("Selling slower lately");
    const steady = predictionNotes({ ...outlook, recent: 14000 }, { short: k, festival: null });
    expect(steady.map((n) => n.title.key)).toEqual(["About {amount} over the 7 days", "How it is worked out"]);
  });

  it("explains a sparse item's flat daily average", () => {
    expect(predictionNotes({ ...outlook, sparse: true, recent: 13400 }, { short: k, festival: null })[1]!.text.key)
      .toBe("Sold on fewer than 1 day in 4, so each day is the daily average of the last 8 weeks");
  });

  it("tells the festival last, and says it is not added", () => {
    const up = predictionNotes({ ...outlook, recent: 13400 }, { short: k, festival: { name: "Christmas", to: "Thu 24 Dec", pct: "40.8%", up: true } });
    expect(up.at(-1)).toEqual({
      title: { key: "{festival} not added", values: { festival: "Christmas" } },
      text: { key: "Last year these weeks sold {pct} more. Adding it made past festival weeks less accurate, so it is left out", values: { pct: "40.8%" } },
    });
    const down = predictionNotes({ ...outlook, recent: 13400 }, { short: k, festival: { name: "Christmas", to: "Thu 24 Dec", pct: "5%", up: false } });
    expect(down.at(-1)!.text.key).toBe("Last year these weeks sold {pct} less. Adding it made past festival weeks less accurate, so it is left out");
    const unknown = predictionNotes({ ...outlook, recent: 13400 }, { short: k, festival: { name: "Christmas", to: "Thu 24 Dec", pct: null, up: true } });
    expect(unknown.at(-1)).toEqual({
      title: { key: "{festival} until {to}", values: { festival: "Christmas", to: "Thu 24 Dec" } },
      text: { key: "Last year's sales are not imported, so how it changes sales is not known yet", values: {} },
    });
  });

  it("has every new line in Chinese and Malay", () => {
    const keys = [
      "{n} trade orders over RM 1,000", "1 trade order over RM 1,000", "{n} orders over RM 1,000, {trade} of them trade", "{n} orders over RM 1,000",
      "1 order over RM 1,000", "No order over RM 1,000; the largest was {amount}", "No order over RM 1,000", "A usual {weekday} makes {usual}",
      "About {amount} over the 7 days", "Likely between {low} and {high}", "How it is worked out", "Each day is the same weekday's average over the last 8 weeks",
      "Sold on fewer than 1 day in 4, so each day is the daily average of the last 8 weeks", "Selling faster lately", "Selling slower lately",
      "Last week {recent} a day, usual {usual}", "{festival} not added", "{festival} until {to}",
      "Last year these weeks sold {pct} more. Adding it made past festival weeks less accurate, so it is left out",
      "Last year these weeks sold {pct} less. Adding it made past festival weeks less accurate, so it is left out",
      "Last year's sales are not imported, so how it changes sales is not known yet",
      "Highs and lows", "Prediction · {from} – {to}", "Prediction", "prediction",
    ];
    for (const key of keys) {
      expect(trendStrings[key], key).toBeDefined();
      expect(translate("zh", key), key).not.toBe(key);
      expect(translate("ms", key), key).not.toBe(key);
    }
  });
});

describe("last year's festival weeks", () => {
  const values = new Map<string, number>(), normal: string[] = [];
  for (let d = "2025-09-11"; d < "2025-12-04"; d = shiftDate(d, 1)) { values.set(d, 100); normal.push(d); }
  for (let d = "2025-12-04"; d <= "2025-12-24"; d = shiftDate(d, 1)) values.set(d, 150);
  it("are the selling weeks' weekday mean over the normal weeks' (ADR: told, not added to the forecast)", () => {
    expect(festivalLift(values, { from: "2025-12-04", to: "2025-12-24" }, normal)).toBeCloseTo(1.5, 6);
  });
  it("are unknown with under half the selling weeks or 4 normal weeks imported", () => {
    const half = new Map([...values].filter(([d]) => d < "2025-12-14"));
    expect(festivalLift(half, { from: "2025-12-04", to: "2025-12-24" }, normal)).toBeNull();
    expect(festivalLift(values, { from: "2025-12-04", to: "2025-12-24" }, normal.slice(-20))).toBeNull();
  });
});

describe("x-axis labels", () => {
  const overlapFree = (shown: { x: number; text: string; anchor: string }[], todayX: number | null, right: number) => {
    const box = (x: number, w: number, anchor: string) => anchor === "start" ? [x, x + w] : anchor === "end" ? [x - w, x] : [x - w / 2, x + w / 2];
    const boxes = shown.map((t) => box(t.x, labelWidth(t.text), t.anchor));
    if (todayX !== null) boxes.push(box(todayX, labelWidth("Today") + 6, right - todayX < 22 ? "end" : "middle"));
    boxes.sort((a, b) => a[0]! - b[0]!);
    return boxes.every((b, i) => i === 0 || boxes[i - 1]![1]! + 8 <= b[0]!);
  };
  const layout = (len: number, width: number, short: boolean, withToday: boolean) => {
    const slots = len + (withToday ? 7 : 0), left = 40, right = width - 8;
    const x = (i: number) => left + i * (right - left) / (slots - 1);
    const label = (i: number) => { const d = shiftDate(PERIOD.to, i - len + 1); return short ? `Mon ${new Date(d + "T00:00:00Z").getUTCDate()}` : `${new Date(d + "T00:00:00Z").getUTCDate()} Nov`; };
    const todayX = withToday ? x(len - 1) : null;
    const out = ticks({ slots, short, x, label, isMonday: (i) => weekdayOf(shiftDate(PERIOD.to, i - len + 1)) === 1, left, right, todayX });
    return { out, todayX, right };
  };

  it("never touch each other or the Today label, on a phone or a desktop, short or long", () => {
    for (const [len, width] of [[7, 313], [7, 1056], [14, 313], [28, 313], [28, 1056], [56, 313], [56, 1056]] as const) {
      for (const withToday of [true, false]) {
        const { out, todayX, right } = layout(len, width, len <= 14, withToday);
        const shown = out.filter((t) => t.shown);
        expect(shown.length, `${len} days at ${width}px`).toBeGreaterThan(0);
        expect(overlapFree(shown, todayX, right), `${len} days at ${width}px`).toBe(true);
      }
    }
  });

  it("labels every day of a week on a desktop, and keeps the newest day on a phone", () => {
    expect(layout(7, 1056, true, false).out.map((t) => t.i)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(layout(7, 313, true, true).out.at(-1)!.i).toBe(13);
  });
});

describe("6 months and 1 year, one point per week (user 2026-12-07, pic/reports-trend/08)", () => {
  const index = trendIndex(shop()), values = index.series("revenue");
  const start = index.at(PERIOD.from), len = 28;
  const at = { date: index.date, closed: index.closed };
  const show = (b: Bucket[]) => b.map((x) => [index.date(x.first), index.date(x.last), x.days, x.complete, x.value, x.prev]);

  it("a range over 92 days is drawn each week; up to 92 days, each day", () => {
    expect([unitFor(7), unitFor(31), unitFor(92), unitFor(93), unitFor(184), unitFor(365)]).toEqual(["day", "day", "day", "week", "week", "week"]);
  });

  it("Compare sets each day under the same weekday: the previous period moved back whole weeks", () => {
    expect([compareShift(5), compareShift(7), compareShift(28), compareShift(31), compareShift(184), compareShift(365)]).toEqual([5, 7, 28, 28, 182, 364]);
  });

  it("weeks run Monday to Sunday; a week cut by the range or missing an import is a part week", () => {
    // Tue 10 Nov – Mon 7 Dec at RM 340 a day, RM 400 a day before; nothing imported after Fri 4 Dec.
    expect(show(buckets(values, start, len, "week", { ...at, shift: compareShift(len) }))).toEqual([
      ["2026-11-10", "2026-11-15", 6, false, 2040, 2400],
      ["2026-11-16", "2026-11-22", 7, true, 2380, 2800],
      ["2026-11-23", "2026-11-29", 7, true, 2380, 2800],
      ["2026-11-30", "2026-12-06", 7, false, 1700, 2800],
      ["2026-12-07", "2026-12-07", 1, false, null, 400],
    ]);
  });

  it("a day the shop was closed is known: its week is whole", () => {
    const data = shop();
    data.days = data.days.filter((d) => d.date !== "2026-11-18");
    const closed = trendIndex(data);
    const week = buckets(closed.series("revenue"), start, len, "week", { date: closed.date, closed: closed.closed, shift: 28 })[1]!;
    expect([week.complete, week.value]).toEqual([true, 2040]);
  });

  it("months are calendar months, the best day of each is kept", () => {
    const month = buckets(values, start, len, "month", { ...at, shift: len });
    expect(show(month)).toEqual([
      ["2026-11-10", "2026-11-30", 21, false, 7140, 8400],
      ["2026-12-01", "2026-12-07", 7, false, 1360, 2800],
    ]);
    expect(index.date(month[0]!.best!)).toBe("2026-11-10");
  });

  it("a month is compared with the same calendar month back, a week with the same weekdays", () => {
    const span = (b: Bucket) => [index.date(b.prevFirst), index.date(b.prevLast)];
    const month = buckets(values, start, len, "month", { ...at, shift: 28, months: 1 });
    expect(month.map(span)).toEqual([["2026-10-10", "2026-10-30"], ["2026-11-01", "2026-11-07"]]);
    // A whole month against a whole month: November (30 days) 6 months back is all of May (31).
    const november = buckets(values, index.at("2026-11-01"), 30, "month", { ...at, shift: 28, months: 6 });
    expect(november.map(span)).toEqual([["2026-05-01", "2026-05-31"]]);
    const week = buckets(values, start, len, "week", { ...at, shift: 28 });
    expect(span(week[1]!)).toEqual(["2026-10-19", "2026-10-25"]);
  });

  it("the line goes straight from point to point, never bending into a value nobody sold", () => {
    expect(linePath([[0, 40], [10, 5.556], [20, 40]])).toBe("M0,40 L10,5.56 L20,40");
  });

  it("the highest and lowest are whole weeks only, and only when 3 differ", () => {
    const b = (value: number | null, complete: boolean) => ({ first: 0, last: 0, days: 7, complete, value, prev: null, prevFirst: 0, prevLast: 0, best: null });
    expect(bucketHighLow([b(9999, false), b(5, true), b(9, true), b(1, true), b(0.5, false)])).toEqual({ high: 2, low: 3 });
    expect(bucketHighLow([b(5, true), b(9, true), b(1, false)])).toBeNull();
    expect(bucketHighLow([b(5, true), b(5, true), b(5, true)])).toBeNull();
  });
});

describe("next month on the week and month charts (pic/reports-trend/09)", () => {
  // 8 weeks to Fri 4 Dec 2026: Saturdays sell 200, other days 100.
  const from = "2026-10-10", date = (i: number) => shiftDate(from, i), through = daysBetween(from, "2026-12-04");
  const values = Array.from({ length: through + 1 }, (_, i) => (weekdayOf(date(i)) === 6 ? 200 : 100));
  const nm: TrendNextMonth = { month: "2027-01", run: { asOf: "2026-12-04", wape: 0.24 }, thisMonth: 3500, next: 3800, lastYear: 3600, materials: null };
  const at = (d: string) => daysBetween(from, d);

  it("spreads each month's RM over its days by weekday share, from the day after the last import to the end of next month", () => {
    const days = monthForecastDays(values, date, through, nm);
    expect(Math.min(...days.keys())).toBe(at("2026-12-05"));
    expect(Math.max(...days.keys())).toBe(at("2027-01-31"));
    const jan = [...days].filter(([i]) => date(i).startsWith("2027-01")).reduce((s, [, v]) => s + v, 0);
    expect(jan).toBeCloseTo(3800, 6);
    // A Saturday is twice a weekday.
    expect(days.get(at("2027-01-02"))! / days.get(at("2027-01-04"))!).toBeCloseTo(2, 6);
    // December's rest is December's share of its days: 27 of 31 days, 4 of its 4 Saturdays fall after the 4th.
    const dec = [...days].filter(([i]) => date(i).startsWith("2026-12")).reduce((s, [, v]) => s + v, 0);
    expect(dec).toBeCloseTo((3500 * (23 * 100 + 4 * 200)) / (27 * 100 + 4 * 200), 6);
  });

  it("no forecast run, or imports that stopped before this month began: nothing to draw", () => {
    expect(monthForecastDays(values, date, through, { ...nm, run: null }).size).toBe(0);
    expect(monthForecastDays(values, date, at("2026-11-20"), nm).size).toBe(0);
  });

  it("a week or month that has begun counts what it sold so far plus the forecast of its other days", () => {
    const days = monthForecastDays(values, date, through, nm);
    const weeks = forecastBuckets(days, values, "week", date);
    expect(date(weeks[0]!.first)).toBe("2026-11-30");
    expect(weeks[0]!.sold).toBe(500);
    expect(weeks[0]!.value).toBeCloseTo(500 + days.get(at("2026-12-05"))! + days.get(at("2026-12-06"))!, 6);
    expect(date(weeks.at(-1)!.first)).toBe("2027-01-25");
    const months = forecastBuckets(days, values, "month", date);
    expect(months.map((b) => [date(b.first), b.sold])).toEqual([["2026-12-01", 400], ["2027-01-01", null]]);
    expect(months[1]!.value).toBeCloseTo(3800, 6);
  });
});
