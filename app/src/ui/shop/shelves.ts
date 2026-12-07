// The Shop tab's shelves (pic/v3-customer/02, screen 4): the shop's categories split into Ingredients and Bakeware &
// tools, read from the category's name in English, Malay or Chinese. Presentation only: the shop's data has no side.
import { groupVariants } from "./variants";

export type Side = "ingredients" | "bakeware";

// Whole words (with plurals), so "pandan" is not a pan and "Japanese" not a jar.
const BAKEWARE_WORDS = /\b(?:tools?|tins?|trays?|moulds?|molds?|boards?|box(?:es)?|packag\w*|decor\w*|jars?|bags?|nozzles?|cutters?|pans?|bakeware|alat|acuan|loyang|kotak|bekas|hiasan|pembungkus\w*)\b/i;
// Chinese has no spaces between words: tools, moulds, boxes, packaging, bakeware, trays, decorating.
const BAKEWARE_ZH = /工具|模|盒|包装|器具|烤盘|装饰/;

/** The side a category's shelf is on; a category with no name, or one not recognised, is Ingredients. */
export function shelfSide(category: string | null): Side {
  const name = category?.trim() ?? "";
  return name && (BAKEWARE_WORDS.test(name) || BAKEWARE_ZH.test(name)) ? "bakeware" : "ingredients";
}

export interface Shelf {
  /** The category as the shop wrote it; "" for products without one. */
  category: string;
  count: number;
  /** A few of its products (one name for all the sizes of one), for the line under the shelf's name. */
  names: string[];
}

/** One side's shelves in the order the shop lists them, with how many products each has. */
export function shelvesOf<P extends { id: number; name: string; price: number; category: string | null }>(products: P[], side: Side): Shelf[] {
  const byShelf = new Map<string, P[]>();
  for (const p of products) {
    if (shelfSide(p.category) !== side) continue;
    const key = p.category ?? "";
    byShelf.set(key, [...(byShelf.get(key) ?? []), p]);
  }
  return [...byShelf].map(([category, items]) => ({
    category,
    count: items.length,
    names: groupVariants(items).slice(0, 3).map((r) => (r.kind === "one" ? r.product.name : r.name)),
  }));
}

// A picture for a row, read from the product's name, else its shelf. The first match wins, so the specific words
// (pineapple before jam, piping bag before bag) come first.
const PICTURES: [RegExp, string][] = [
  [/pineapple|nanas/, "🍍"],
  [/\b(?:piping|nozzles?|spatula|whisk|rolling|scraper|turntable|rack|scale|brush|smoother|tools?|alat)\b|工具/, "🥄"],
  [/\b(?:flour|starch|premix|tepung)\b|面粉/, "🌾"],
  [/\b(?:butter|ghee|margarine|shortening|fats?|mentega)\b|牛油|黄油/, "🧈"],
  [/\b(?:sugar|syrup|gula)\b|糖/, "🍬"],
  [/\b(?:chocolate|cocoa|couverture|coklat)\b|巧克力/, "🍫"],
  [/\b(?:cream|milk|cheese|mascarpone|dairy|susu)\b|奶/, "🥛"],
  [/\beggs?\b|telur|蛋/, "🥚"],
  [/\b(?:nuts?|almonds?|cashews?|walnuts?|pecans?|peanuts?|seeds?|sesame|raisins?|cranberries|fruits?|coconut)\b/, "🥜"],
  [/\b(?:jam|pastes?|kaya|lotus|beans?|fillings?)\b/, "🫙"],
  [/\b(?:yeast|powder|soda|tartar|gelatine|agar|improver|bicarbonate|leavening)\b/, "🧪"],
  [/\b(?:essences?|extract|flavour|colours?|emulsion)\b/, "💧"],
  [/\b(?:sprinkles?|fondant|gold|decor\w*|hiasan)\b/, "✨"],
  [/\bround\b.*\btins?\b/, "⭕"],
  [/\bsquare\b.*\btins?\b/, "⬛"],
  [/\b(?:tins?|trays?|pans?|loyang)\b|烤盘/, "🍰"],
  [/\b(?:moulds?|molds?|press|cutters?|acuan)\b|模/, "🍪"],
  [/\b(?:boards?|box(?:es)?|kotak)\b|盒/, "📦"],
  [/\b(?:jars?|packag\w*|cases|paper|containers?|bags?|bekas)\b|包装/, "🎁"],
];

/** The picture tile of a product row (no photo of its own): from its name, else its shelf, else a shopping bag. */
export function productIcon(name: string, category: string | null): string {
  for (const text of [name, category ?? ""]) {
    const lower = text.toLowerCase();
    const hit = PICTURES.find(([pattern]) => pattern.test(lower));
    if (hit) return hit[1];
  }
  return "🛍️";
}
