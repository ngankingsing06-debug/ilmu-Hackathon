// Ticket real-shop/10, ground truth `pair.chance-pairs` as the check names it: repeated over 20 seeds, the
// mean share of shown home-baker pairs that are false stays within the 10% false-discovery rate. False =
// any shown pair that is not planted (the generator draws every other item independently), so this also
// counts festival co-movements and the ~200 listed chance pairs. About 3 s a seed.
import { expect, test } from "vitest";
import { findPairRules } from "../../insights/index.js";
import { generateSampleShop } from "../index.js";
import { basketsOf, productNames } from "./baskets.js";

const PLANTED = ["pair.tin-board-8in", "pair.piping-bags-nozzle", "pair.tart-mould-jam-cny", "pair.rare-vs-solid", "pair.early-sign"];

test("pair.chance-pairs over 20 seeds: mean false share of shown pairs ≤ 10%, and of the listed chance pairs ≤ 10%", { timeout: 300_000 }, () => {
  const falseShares: number[] = [];
  const chanceShares: number[] = [];
  for (let seed = 1; seed <= 20; seed++) {
    const shop = generateSampleShop({ seed });
    const items = shop.groundTruth.items;
    const planted = new Set(items.filter((i) => PLANTED.includes(i.id)).flatMap((i) => {
      const p = i.planted as any;
      const pairs = i.id === "pair.rare-vs-solid" ? [[p.rare.a, p.rare.b], [p.solid.a, p.solid.b]] : [[p.a, p.b]];
      return pairs.map(([a, b]: { product: string }[]) => [a!.product, b!.product].sort().join("|"));
    }));
    const baskets = basketsOf(shop);
    const last = baskets.reduce((d, r) => (r.date > d ? r.date : d), "");
    const asOf = new Date(Date.parse(`${last}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
    const mined = findPairRules({ receipts: baskets, asOf });
    const shown = new Set([...mined.home.rules, ...mined.home.earlySigns].map((r) => [r.from, r.to].sort().join("|")));
    const wrong = [...shown].filter((k) => !planted.has(k));
    falseShares.push(shown.size ? wrong.length / shown.size : 0);
    const nameOf = new Map(shop.products.map((p) => [p.name, p.name]));
    const codes = new Map(shop.files["catalogue.csv"]!.split("\n").slice(1).filter(Boolean).map((l) => [l.split(",")[0]!, l.split(",")[1]!]));
    const chance = ((items.find((i) => i.id === "pair.chance-pairs")!.planted as any).pairs as [string, string][])
      .map(([x, y]) => [nameOf.get(codes.get(x)!) ?? codes.get(x)!, codes.get(y)!].sort().join("|"));
    chanceShares.push(chance.filter((k) => shown.has(k)).length / chance.length);
  }
  const mean = (xs: number[]) => xs.reduce((n, x) => n + x, 0) / xs.length;
  console.log(`false share per seed: ${falseShares.map((x) => x.toFixed(2)).join(" ")}; mean ${mean(falseShares).toFixed(3)}; chance pairs shown ${mean(chanceShares).toFixed(4)}`);
  expect(mean(falseShares)).toBeLessThanOrEqual(0.1);
  expect(mean(chanceShares)).toBeLessThanOrEqual(0.1);
});
