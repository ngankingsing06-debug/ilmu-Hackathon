import type { FestivalKey } from "../calendar.js";
import type { Recipe, RecipeLine } from "../recipes.js";
import { setPrice } from "../../web-sets/index.js";

/** A product as the kit planner sees it: from the shop's catalogue. */
export interface ShopItem {
  id: number;
  name: string;
  category: string | null;
  price: number;
}

export type Unit = "g" | "ml" | "pc";

export interface KitLine {
  /** The recipe's line ("Unsalted butter"). */
  ingredient: string;
  role: "ingredient" | "tool" | "packaging";
  /** What the batch needs. */
  need: { amount: number; unit: Unit };
  product: ShopItem;
  packs: number;
  lineTotal: number;
  /** matched: by code; swapped: the Owner's pick; proposed: the model's pick for a name code could not match (the Owner confirms). */
  how: "matched" | "swapped" | "proposed";
  /** A proposed match the Owner has confirmed (always true for matched and swapped). */
  confirmed: boolean;
  /** Other products that fit this line, cheapest first (for a swap). */
  choices: ShopItem[];
}

export interface KitPlan {
  recipe: string;
  title: string;
  batch: number;
  batchUnit: "pieces" | "cakes";
  lines: KitLine[];
  /** Lines the shop does not sell: shown as "you also need". */
  alsoNeed: { name: string; amount: number; unit: Unit }[];
  /** Lines the Owner took out. */
  removed: string[];
  /** Share of the recipe's lines (not removed) the shop sells. */
  soldShare: number;
  total: number;
}

export interface PlanOptions {
  batch: number;
  catalogue: ShopItem[];
  /** ingredient → product id: the Owner's swap. */
  swaps?: Record<string, number>;
  /** Ingredients the Owner took out. */
  removed?: string[];
  /** ingredient → product id: the model's proposal for a line code could not match (web recipes only). */
  proposals?: Record<string, number>;
  /** Proposed lines the Owner confirmed. */
  confirmed?: string[];
}

const WEIGHED = /\(weighed\)|\bper kg\b/i;

/** What one pack holds, read from the product's name ("Unsalted butter 250 g", "Coconut milk 1 L", "Instant yeast 3 × 11 g"). null: sold by weight or no size. */
export function packOf(name: string): { amount: number; unit: Unit } | null {
  if (WEIGHED.test(name)) return null;
  const num = (s: string) => Number(s.replace(",", "."));
  const toBase = (n: number, u: string): { amount: number; unit: Unit } => {
    const unit = u.toLowerCase();
    if (unit === "kg") return { amount: n * 1000, unit: "g" };
    if (unit === "l") return { amount: n * 1000, unit: "ml" };
    return { amount: n, unit: unit as Unit };
  };
  const times = /(\d+)\s*[×x]\s*(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/i.exec(name) ?? null;
  if (times) { const b = toBase(num(times[2]!), times[3]!); return { amount: Number(times[1]) * b.amount, unit: b.unit }; }
  const timesAfter = /(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\s*[×x]\s*(\d+)\b/i.exec(name);
  if (timesAfter) { const b = toBase(num(timesAfter[1]!), timesAfter[2]!); return { amount: Number(timesAfter[3]) * b.amount, unit: b.unit }; }
  const sizes = [...name.matchAll(/(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/gi)];
  const last = sizes.at(-1);
  if (last) return toBase(num(last[1]!), last[2]!);
  const pcs = /(\d+)\s*pcs?\b/i.exec(name);
  if (pcs) return { amount: Number(pcs[1]), unit: "pc" };
  return null;
}

const STOP = new Set(["and", "for", "the", "with", "fresh", "to", "of", "a"]);
const words = (name: string) => name.toLowerCase().replace(/\([^)]*\)/g, " ").split(/[^a-z0-9]+/).filter((w) => w.length >= 3 && !STOP.has(w));

function fits(line: RecipeLine, product: ShopItem): boolean {
  if (product.category === "Bundles") return false;
  const name = product.name.toLowerCase();
  const phrases = line.match ?? words(line.name);
  if (!phrases.length || !phrases.every((p) => name.includes(p))) return false;
  if ((line.avoid ?? []).some((p) => name.includes(p))) return false;
  if (line.kind === "count") return !WEIGHED.test(product.name);
  const pack = packOf(product.name);
  return pack !== null && pack.unit === line.unit;
}

const sen = (rm: number) => Math.round(rm * 100);

function packsFor(line: RecipeLine, need: number, product: ShopItem): number {
  if (line.kind === "count") return need;
  const pack = packOf(product.name);
  if (!pack || pack.unit !== line.unit) throw new Error(`${product.name} is not sold in whole packs of ${line.unit}: pick another product for ${line.name}`);
  return Math.max(1, Math.ceil(need / pack.amount - 1e-9));
}

function needOf(line: RecipeLine, recipe: Recipe, batch: number): number {
  if (line.kind === "count") {
    if (line.perPieces) return Math.max(1, Math.ceil(batch / line.perPieces));
    return line.perKit ?? 1;
  }
  const scaled = (line.amount * batch) / recipe.batch.size;
  return line.unit === "pc" ? Math.ceil(scaled - 1e-9) : Math.round(scaled * 10) / 10;
}

/**
 * The kit for `batch` pieces (or cakes): each recipe line mapped to the shop product that covers it in whole
 * packs at the lowest cost (fewer leftovers on a tie), the Owner's swaps and removals applied. Code does all
 * the arithmetic; a model's proposal is used only for a line code could not match, and is marked for the Owner.
 */
export function planKit(recipe: Recipe, options: PlanOptions): KitPlan {
  const batch = Math.round(options.batch);
  if (!(batch >= 1 && batch <= 2000)) throw new Error("A batch is 1 to 2000");
  const removed = recipe.lines.map((l) => l.name).filter((n) => (options.removed ?? []).includes(n));
  const byId = new Map(options.catalogue.map((p) => [p.id, p]));
  const lines: KitLine[] = [];
  const alsoNeed: KitPlan["alsoNeed"] = [];
  let counted = 0;
  for (const line of recipe.lines) {
    if (removed.includes(line.name)) continue;
    counted++;
    const need = needOf(line, recipe, batch);
    const unit: Unit = line.kind === "count" ? "pc" : line.unit;
    const candidates = options.catalogue
      .filter((p) => p.price > 0 && fits(line, p))
      .map((p) => ({ p, packs: packsFor(line, need, p) }))
      .sort((a, b) => a.packs * sen(a.p.price) - b.packs * sen(b.p.price)
        || (line.kind === "food" ? a.packs * packOf(a.p.name)!.amount - b.packs * packOf(b.p.name)!.amount : 0)
        || a.p.id - b.p.id);
    const proposal = !candidates.length && options.proposals?.[line.name] !== undefined ? byId.get(options.proposals[line.name]!) : undefined;
    const asked = options.swaps?.[line.name] !== undefined ? byId.get(options.swaps[line.name]!) : undefined;
    // Choosing the product code (or the model) picked anyway is not a swap.
    const swap = asked && asked.id !== (candidates[0]?.p ?? proposal)?.id ? asked : undefined;
    const pick = swap ?? candidates[0]?.p ?? proposal;
    if (!pick) {
      alsoNeed.push({ name: line.name, amount: need, unit });
      continue;
    }
    const packs = packsFor(line, need, pick);
    const how: KitLine["how"] = swap ? "swapped" : candidates.length ? "matched" : "proposed";
    lines.push({
      ingredient: line.name, role: line.kind === "count" ? line.role : "ingredient", need: { amount: need, unit }, product: pick, packs,
      lineTotal: (packs * sen(pick.price)) / 100, how, confirmed: how !== "proposed" || (options.confirmed ?? []).includes(line.name),
      choices: candidates.map((c) => c.p),
    });
  }
  const total = lines.reduce((n, l) => n + l.packs * sen(l.product.price), 0) / 100;
  return { recipe: recipe.key, title: recipe.title, batch, batchUnit: recipe.batch.unit, lines, alsoNeed, removed, soldShare: counted ? lines.length / counted : 0, total };
}

/** The kit's price: its lines (less the ones the customer already has) at the discount, rounded up to 10 sen (ticket 10's rule). */
export function kitPrice(input: { lines: { productId: number; packs: number; unitPrice: number }[]; discountPercent: number; without?: number[] }): { total: number; price: number; saving: number } {
  const kept = input.lines.filter((l) => !(input.without ?? []).includes(l.productId));
  if (!kept.length) throw new Error("A kit needs at least one item");
  return setPrice({ prices: kept.map((l) => (l.packs * sen(l.unitPrice)) / 100), discountPercent: input.discountPercent });
}

export interface AvailabilityRow {
  productId: number;
  /** Projected stock (ticket 11's `web_availability`). */
  projected: number;
  /** One day's forecast kept back for walk-in customers. */
  buffer: number;
  /** Already held for online orders. */
  held: number;
}

/** Offered only when every item has its packs above its buffer (after holds), for `kits` kits. */
export function kitAvailability(
  lines: { product: { id: number; name: string }; packs: number }[],
  rows: AvailabilityRow[],
  kits = 1,
): { offered: boolean; short: { productId: number; name: string }[] } {
  const short = lines.filter((l) => {
    const row = rows.find((r) => r.productId === l.product.id);
    return !row || Math.floor(row.projected - row.buffer - row.held) < l.packs * kits;
  }).map((l) => ({ productId: l.product.id, name: l.product.name }));
  return { offered: short.length === 0, short };
}

const EASE: Record<1 | 2 | 3, number> = { 1: 1, 2: 0.6, 3: 0.3 };

/**
 * The kits to suggest for a festival, best first: the share of the recipe the shop sells (most weight), how
 * easy it is to bake at home, and popularity when known. A recipe the shop sells less than half of is left out.
 */
export function recommendKits(recipes: Recipe[], festival: FestivalKey, options: { catalogue: ShopItem[]; count?: number }): { plan: KitPlan; score: number; recipe: Recipe }[] {
  return recipes
    .filter((r) => r.festivals.includes(festival))
    .map((recipe) => {
      const plan = planKit(recipe, { batch: recipe.batch.size, catalogue: options.catalogue });
      return { recipe, plan, score: 0.6 * plan.soldShare + 0.25 * EASE[recipe.difficulty] + 0.15 * (recipe.popularity ?? 0.5) };
    })
    .filter((k) => k.plan.soldShare >= 0.5)
    .sort((a, b) => b.score - a.score || a.recipe.key.localeCompare(b.recipe.key))
    .slice(0, options.count ?? 3);
}
