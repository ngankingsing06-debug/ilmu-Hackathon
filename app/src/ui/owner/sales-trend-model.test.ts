// The Reports trend's numbers and words (seam 1 of the trend build, 2026-12-07): the summary, high and low with ties,
// the forecast and its likely range, and x-axis labels that never touch each other or the Today label.
import { describe, expect, it } from "vitest";
import { translate } from "../locale";
import { trendStrings } from "../locale-trend";
import {
  festivalLift, forecast, join, niceTop, highLow, labelWidth, matched, shiftDate, summarize, summaryText, ticks, trendIndex, weekdayOf,
  type Segment, type TrendCategoryDay, type TrendData, type TrendDay, type Words,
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
