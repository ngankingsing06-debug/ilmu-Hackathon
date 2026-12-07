// Size variants on the customer shelves (pic/v3-customer/02, screens 5 and 6). Presentation only: the shop's
// items stay separate products with their own price and band; the shelf shows the sizes of one product as one row
// ("4 sizes · from RM 12.90") and the product page links the sizes with chips.

/** The unit a size is measured in, and how many base units one of it is (kg → g, L → ml). */
const UNITS: Record<string, { label: string; base: string; times: number }> = {
  inches: { label: "in", base: "in", times: 1 },
  inch: { label: "in", base: "in", times: 1 },
  in: { label: "in", base: "in", times: 1 },
  '"': { label: "in", base: "in", times: 1 },
  kg: { label: "kg", base: "g", times: 1000 },
  g: { label: "g", base: "g", times: 1 },
  ml: { label: "ml", base: "ml", times: 1 },
  l: { label: "L", base: "ml", times: 1000 },
  lb: { label: "lb", base: "lb", times: 1 },
  m: { label: "m", base: "m", times: 1 },
};

/** The words a size's unit may be written with, longest first ("ml" before "m"); search reads sizes with them too. */
export const SIZE_UNIT_WORDS = Object.keys(UNITS).sort((a, b) => b.length - a.length);

/** The label of a unit word ("inches" → "in", "L" → "L"), or undefined for a word that is not a unit. */
export const unitLabel = (word: string): string | undefined => UNITS[word.toLowerCase()]?.label;

const ALTERNATIVES = SIZE_UNIT_WORDS.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|");

// A number and a unit standing as their own word: "6-inch", "8 in", 9", "500 g", "1.5kg", "1 L".
const SIZE = new RegExp(`(?<=^|\\s)(\\d+(?:\\.\\d+)?)\\s*-?\\s*(${ALTERNATIVES})(?=$|[\\s,.;)])`, "i");

export interface Size {
  /** "6 in", "500 g", "1 L". */
  label: string;
  /** The name without its size: "Round cake tin". */
  rest: string;
  /** For ordering sizes: the unit's base ("g" for kg too) and the amount in it. */
  base: string;
  amount: number;
}

/** The size written in a product's name, or null when it has none. */
export function sizeOf(name: string): Size | null {
  const m = SIZE.exec(name);
  if (!m) return null;
  const unit = UNITS[m[2]!.toLowerCase()]!;
  const value = Number(m[1]);
  const rest = `${name.slice(0, m.index)} ${name.slice(m.index + m[0].length)}`.replace(/\s+/g, " ").replace(/[\s,;-]+$/, "").trim();
  if (!rest) return null;
  return { label: `${m[1]} ${unit.label}`, rest, base: unit.base, amount: value * unit.times };
}

interface Sized {
  id: number;
  name: string;
  price: number;
  category: string | null;
}

export type SizeChoice<P> = { label: string; product: P };
export type ShelfRow<P> =
  | { kind: "one"; product: P }
  | { kind: "sizes"; name: string; from: number; sizes: SizeChoice<P>[] };

const keyOf = (category: string | null, rest: string) => `${category ?? ""}\u0000${rest.toLowerCase().replace(/\s+/g, " ")}`;
const bySize = (a: Size, b: Size) => a.base.localeCompare(b.base) || a.amount - b.amount;

/**
 * A shelf's products as rows: products of one category whose names differ only by the size are one row (two or
 * more of them), smallest first, where the first of them stood; every other product is a row of its own.
 */
export function groupVariants<P extends Sized>(products: P[]): ShelfRow<P>[] {
  const sized = products.map((product) => ({ product, size: sizeOf(product.name) }));
  const families = new Map<string, { product: P; size: Size }[]>();
  for (const s of sized) {
    if (!s.size) continue;
    const key = keyOf(s.product.category, s.size.rest);
    families.set(key, [...(families.get(key) ?? []), { product: s.product, size: s.size }]);
  }
  const rows: ShelfRow<P>[] = [];
  const placed = new Set<string>();
  for (const s of sized) {
    const key = s.size ? keyOf(s.product.category, s.size.rest) : null;
    const family = key ? families.get(key)! : [];
    if (!key || family.length < 2) {
      rows.push({ kind: "one", product: s.product });
      continue;
    }
    if (placed.has(key)) continue;
    placed.add(key);
    const sizes = [...family].sort((a, b) => bySize(a.size, b.size));
    rows.push({ kind: "sizes", name: sizes[0]!.size.rest, from: Math.min(...sizes.map((f) => f.product.price)), sizes: sizes.map((f) => ({ label: f.size.label, product: f.product })) });
  }
  return rows;
}

/** Every size of `product` among `products` (itself included), smallest first; empty when it comes in one size. */
export function sizesOf<P extends Sized>(product: P, products: P[]): SizeChoice<P>[] {
  const own = sizeOf(product.name);
  if (!own) return [];
  const row = groupVariants(products.filter((p) => p.category === product.category)).find(
    (r) => r.kind === "sizes" && r.sizes.some((s) => s.product.id === product.id),
  );
  return row?.kind === "sizes" ? row.sizes : [];
}
