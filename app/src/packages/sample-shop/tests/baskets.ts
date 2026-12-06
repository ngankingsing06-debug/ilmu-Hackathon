// Test helper: the sample shop's baskets as the import's basket view gives them (ticket 09), from the files.
import type { BasketReceipt } from "../../insights/index.js";
import type { SampleShop } from "../index.js";

export function cells(line: string): string[] {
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

/** The shop's baskets from its receipt files. */
export function basketsOf(shop: SampleShop): BasketReceipt[] {
  const byId = new Map<string, { date: string; trade: boolean; paid: Map<string, number>; free: Set<string> }>();
  const refunds: { of: string; product: string; quantity: number }[] = [];
  for (const part of shop.receiptParts) {
    for (const line of shop.files[part]!.split("\n").slice(1)) {
      if (!line.trim()) continue;
      const [id, soldAt, product, quantity, price, type, refundOf] = cells(line);
      const q = Number(quantity);
      if (refundOf) { refunds.push({ of: refundOf, product: product!, quantity: q }); continue; }
      let r = byId.get(id!);
      if (!r) byId.set(id!, (r = { date: soldAt!.slice(0, 10), trade: type === "trade", paid: new Map(), free: new Set() }));
      if (Number(price) === 0) r.free.add(product!);
      else r.paid.set(product!, (r.paid.get(product!) ?? 0) + q);
    }
  }
  for (const f of refunds) {
    const r = byId.get(f.of);
    if (r?.paid.has(f.product)) r.paid.set(f.product, r.paid.get(f.product)! + f.quantity);
  }
  return [...byId].flatMap(([id, r]) => {
    const all = new Set([...r.paid.keys(), ...r.free]);
    const products = [...r.paid].filter(([, q]) => q > 1e-9).map(([p]) => p);
    if (!products.length) return [];
    return [{ id, date: r.date, products, trade: r.trade || all.size > 15 }];
  });
}

/** SKU code → product name, from the catalogue file. */
export const productNames = (shop: SampleShop) =>
  new Map(shop.files["catalogue.csv"]!.split("\n").slice(1).filter(Boolean).map(cells).map((c) => [c[0]!, c[1]!]));
