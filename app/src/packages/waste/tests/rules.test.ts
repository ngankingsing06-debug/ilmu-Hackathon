// Ticket real-shop/20 (design pic/stockvia-shop-9-trust-and-waste.png, 48–52): which near-date batch gets which
// suggestion, the clearance and clearance-set prices, and how outcomes add up. Expected values are the design's
// worked example (butter 250 g bought at RM 7.60, shelf RM 10.50, 2 a week; cream 1 L, 1 a week), not recomputed.
import { describe, expect, test } from "vitest";
import { batchOutcome, clearancePrice, clearanceSetPrice, netKg, pickupBy, suggest, type BatchFacts } from "../index.js";

const butter = (over: Partial<BatchFacts> = {}): BatchFacts => ({
  daysLeft: 4, remaining: 6, ratePerDay: 2 / 7, shelfPrice: 10.5, unitCost: 7.6, partner: null, ...over,
});
const cream = (over: Partial<BatchFacts> = {}): BatchFacts => ({
  daysLeft: 3, remaining: 4, ratePerDay: 1 / 7, shelfPrice: 30, unitCost: 12,
  partner: { name: "Dark chocolate 500 g", price: 7.8, cost: 17.3, together: 6, weeks: 8 }, ...over,
});

describe("what a near-date batch is offered (injected clock: days left)", () => {
  test("butter 4 days out: 1 sells at usual sales, 5 would be left, all 6 cleared at RM 8.40, above the RM 7.60 paid", () => {
    const s = suggest(butter());
    expect(s).toMatchObject({ expectedSold: 1, expectedLeft: 5, clearance: { price: 8.4 }, set: null, donate: false, pull: false });
  });

  test("10 days out: nothing yet (clearance starts 4 days before the date)", () => {
    expect(suggest(butter({ daysLeft: 10 }))).toMatchObject({ clearance: null, set: null, donate: false, pull: false });
  });

  test("5 days out: no clearance yet; a slow seller is offered a set or a donation from 5 days", () => {
    expect(suggest(butter({ daysLeft: 5 })).clearance).toBeNull();
    const s = suggest(cream({ daysLeft: 5 }));
    expect(s.clearance).toBeNull();
    expect(s.set).not.toBeNull();
    expect(s.donate).toBe(true);
  });

  test("an item that sells waits for its clearance: butter 5 days out is offered no set or donation (review r2 #6, ADR-0015)", () => {
    expect(suggest(butter({ daysLeft: 5 }))).toMatchObject({ clearance: null, set: null, donate: false });
  });

  test("whether an item sells does not change from day to day: cream never gets a clearance, butter never a set or donation (review r2 #6)", () => {
    for (const daysLeft of [5, 4, 3, 2, 1, 0]) {
      const c = suggest(cream({ daysLeft }));
      expect(c.clearance, `cream ${daysLeft}`).toBeNull();
      expect(c.set, `cream ${daysLeft}`).not.toBeNull();
      const b = suggest(butter({ daysLeft }));
      expect([b.set, b.donate], `butter ${daysLeft}`).toEqual([null, false]);
      if (daysLeft <= 4) expect(b.clearance, `butter ${daysLeft}`).not.toBeNull();
    }
  });

  test("an item that sells but whose clearance cannot stay above cost gets a set or donation from 5 days", () => {
    const s = suggest(butter({ daysLeft: 5, unitCost: 10.45, partner: { name: "Plain flour 1 kg", price: 4.2, cost: 3.2, together: 4, weeks: 8 } }));
    expect(s.clearance).toBeNull();
    expect(s.donate).toBe(true);
  });

  test("cream 3 days out, 1 a week: none would go, so a clearance price alone would not clear them; set and donation instead", () => {
    const s = suggest(cream());
    expect(s).toMatchObject({ expectedSold: 0, expectedLeft: 4, clearance: null, donate: true });
    expect(s.set).toMatchObject({ partner: "Dark chocolate 500 g", total: 37.8, price: 31.8, cost: 29.3, keep: 2.5 });
  });

  test("donation only while 3 or more days remain; the set stays to the date", () => {
    const two = suggest(cream({ daysLeft: 2 }));
    expect(two.donate).toBe(false);
    expect(two.set).not.toBeNull();
    const zero = suggest(cream({ daysLeft: 0 }));
    expect(zero.donate).toBe(false);
    expect(zero.set).not.toBeNull();
  });

  test("goods sell through their date: on the date itself the clearance still runs", () => {
    expect(suggest(butter({ daysLeft: 0, remaining: 3, ratePerDay: 2 })).clearance).not.toBeNull();
  });

  test("nothing past its date is ever suggested for sale, a set or donation: the day after, Staff pull it", () => {
    for (const facts of [butter({ daysLeft: -1 }), cream({ daysLeft: -1 }), cream({ daysLeft: -5 })]) {
      expect(suggest(facts)).toMatchObject({ clearance: null, set: null, donate: false, pull: true });
    }
  });

  test("nothing would be left: nothing to suggest", () => {
    expect(suggest(butter({ remaining: 1 }))).toMatchObject({ expectedLeft: 0, clearance: null, set: null, donate: false });
  });

  test("no price paid known: no clearance and no set (cost cannot be checked); a donation may still be offered", () => {
    const s = suggest(cream({ unitCost: null }));
    expect(s.clearance).toBeNull();
    expect(s.set).toBeNull();
    expect(s.donate).toBe(true);
  });
});

describe("prices never go below cost", () => {
  test("20% off, rounded up to 10 sen: RM 10.50 → RM 8.40", () => {
    expect(clearancePrice({ shelf: 10.5, cost: 7.6 })).toBe(8.4);
  });

  test("20% off would be below cost: the lowest 10-sen price above cost instead", () => {
    expect(clearancePrice({ shelf: 10, cost: 8.95 })).toBe(9);
    expect(clearancePrice({ shelf: 10, cost: 9 })).toBe(9.1);
  });

  test("no 10-sen price between cost and shelf: no clearance", () => {
    expect(clearancePrice({ shelf: 9.1, cost: 9.05 })).toBeNull();
    expect(clearancePrice({ shelf: 10, cost: null })).toBeNull();
  });

  test("for every shelf price and cost, a clearance price is above cost and below the shelf price, in 10 sen", () => {
    for (let shelfSen = 50; shelfSen <= 6000; shelfSen += 37) {
      for (const share of [0.3, 0.6, 0.79, 0.81, 0.95, 0.99, 1.2]) {
        const cost = Math.round(shelfSen * share) / 100;
        const price = clearancePrice({ shelf: shelfSen / 100, cost });
        if (price === null) continue;
        expect(price).toBeGreaterThan(cost);
        expect(price).toBeLessThan(shelfSen / 100);
        expect(Math.round(price * 100) % 10).toBe(0);
      }
    }
  });

  test("a clearance set takes the near-date item's 20% off, never goes below the two items' cost", () => {
    expect(clearanceSetPrice({ near: { price: 30, cost: 12 }, partner: { price: 7.8, cost: 17.3 } })).toEqual({ total: 37.8, price: 31.8, cost: 29.3, keep: 2.5, discountPercent: 15.88 });
    // 20% off the near item would be below cost: held at cost, rounded up to 10 sen.
    expect(clearanceSetPrice({ near: { price: 10, cost: 9.5 }, partner: { price: 10, cost: 9.95 } })).toMatchObject({ price: 19.5, cost: 19.45 });
    // At cost there is no saving left: no set.
    expect(clearanceSetPrice({ near: { price: 10, cost: 10 }, partner: { price: 10, cost: 10 } })).toBeNull();
  });
});

describe("net weight and pickup", () => {
  test("from the shop's weight, else the pack size in the name (1 L ≈ 1 kg)", () => {
    expect(netKg("Butter 250 g", null)).toBe(0.25);
    expect(netKg("Cream 1 L", null)).toBe(1);
    expect(netKg("Plain flour 1 kg", null)).toBe(1);
    expect(netKg("Evaporated milk 390 ml", null)).toBe(0.39);
    expect(netKg("Cake board", 120)).toBe(0.12);
    expect(netKg("Cake board", null)).toBeNull();
  });

  test("pickup is worked back from the days the food bank needs: cream to Thu 10 Dec, 2 days → Tue 8 Dec, 6 pm", () => {
    expect(pickupBy("2026-12-10", 2)).toBe("2026-12-08T18:00:00+08:00");
  });
});

describe("outcomes add up", () => {
  test("butter: 5 expected left, 5 sold on clearance, 1 thrown → 4 fewer thrown (1.0 kg, RM 30.40); 1 would have sold anyway; RM 10.50 given up", () => {
    const o = batchOutcome({
      kind: "clearance", unitsAtStart: 6, expectedLeft: 5, rescueSold: 5, donated: 0, thrown: 1, remaining: 0, ended: true,
      unitCost: 7.6, kgPerUnit: 0.25, shelfPrice: 10.5, clearancePrice: 8.4,
    });
    expect(o).toEqual({
      fewerThrown: { units: 4, kg: 1, rm: 30.4 },
      byClearance: 4, bySet: 0, byDonation: 0,
      wasted: { units: 1, kg: 0.25, rm: 7.6 },
      clearanceSold: 5, wouldHaveSoldAnyway: 1, priceGivenUp: 10.5,
    });
  });

  test("cream: 4 expected left, 4 donated, none thrown → 4 fewer thrown, all by the donation (4.0 kg, RM 48.00)", () => {
    const o = batchOutcome({
      kind: "donation", unitsAtStart: 4, expectedLeft: 4, rescueSold: 0, donated: 4, thrown: 0, remaining: 0, ended: true,
      unitCost: 12, kgPerUnit: 1, shelfPrice: 30, clearancePrice: null,
    });
    expect(o.fewerThrown).toEqual({ units: 4, kg: 4, rm: 48 });
    expect(o).toMatchObject({ byDonation: 4, byClearance: 0, bySet: 0, clearanceSold: 0, priceGivenUp: 0 });
  });

  test("clearance sales are never counted whole as saved: 6 sold on clearance with 2 expected left saves 2", () => {
    const o = batchOutcome({
      kind: "clearance", unitsAtStart: 6, expectedLeft: 2, rescueSold: 6, donated: 0, thrown: 0, remaining: 0, ended: true,
      unitCost: 5, kgPerUnit: 1, shelfPrice: 10, clearancePrice: 8,
    });
    expect(o.fewerThrown.units).toBe(2);
    expect(o.clearanceSold).toBe(6);
    expect(o.wouldHaveSoldAnyway).toBe(4);
  });

  test("more thrown than expected saves nothing; what is still on the shelf after the date counts as thrown", () => {
    const o = batchOutcome({
      kind: "clearance", unitsAtStart: 6, expectedLeft: 3, rescueSold: 1, donated: 0, thrown: 2, remaining: 3, ended: true,
      unitCost: 5, kgPerUnit: 1, shelfPrice: 10, clearancePrice: 8,
    });
    expect(o.fewerThrown.units).toBe(0);
    expect(o.wasted.units).toBe(5);
  });

  test("before the date nothing counts as fewer thrown yet: the batch is not over (review r1 N-1)", () => {
    const o = batchOutcome({
      kind: "clearance", unitsAtStart: 6, expectedLeft: 5, rescueSold: 0, donated: 0, thrown: 0, remaining: 6, ended: false,
      unitCost: 7.6, kgPerUnit: 0.25, shelfPrice: 10.5, clearancePrice: 8.4,
    });
    expect(o.fewerThrown).toEqual({ units: 0, kg: 0, rm: 0 });
    expect([o.byClearance, o.bySet, o.byDonation]).toEqual([0, 0, 0]);
  });

  test("a donation batch counts only what was donated: better full-price sales are no one's credit, so 50 and 51 agree (review r1 N-1)", () => {
    const o = batchOutcome({
      kind: "donation", unitsAtStart: 4, expectedLeft: 4, rescueSold: 2, donated: 2, thrown: 0, remaining: 0, ended: true,
      unitCost: 12, kgPerUnit: 1, shelfPrice: 30, clearancePrice: null,
    });
    expect(o.byDonation).toBe(2);
    expect(o.fewerThrown).toEqual({ units: 2, kg: 2, rm: 24 });
    expect(o.fewerThrown.units).toBe(o.byClearance + o.bySet + o.byDonation);
  });
});
