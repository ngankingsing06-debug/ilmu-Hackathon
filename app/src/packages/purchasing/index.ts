/**
 * Purchasing: what to order, from planned production, Recipes and stock (proposal §7 ⑦).
 *
 *   need      = Σ planned production until the next delivery × Recipe quantity
 *   shortfall = need + buffer − usable stock − deliveries on the way
 *   order     = shortfall rounded up to whole packs
 *
 * Pure arithmetic: no database, no I/O. The result is a suggestion; the Owner can change any
 * quantity afterwards (`repriceOrder`) and decides what is actually ordered.
 *
 * Quantities are rounded to 3 decimals and money (RM) to 2, so float noise never shows.
 */
import { assertConsistent, assertPackSize } from "./lib/checks.js";
import { explainLine } from "./lib/explanation.js";
import { ingredientNeeds } from "./lib/needs.js";
import { compareNames, compareSuppliers } from "./lib/ordering.js";
import { roundQuantity, wholePacks } from "./lib/rounding.js";
import { lineTotal, orderTotal } from "./lib/totals.js";

export { shortBeforeDelivery } from "./lib/usable.js";
export { compareQuotes, type Quote, type QuoteComparison, type QuoteOption } from "./lib/quotes.js";
export { compareOrder, type ItemQuote, type OrderComparison, type OrderNeed, type QuotedOrder } from "./lib/order.js";

/** Everything the purchase suggestion is computed from. Quantities of an ingredient are all in its own `unit`. */
export interface PurchaseInput {
  /** Planned production until the next delivery, already summed per product. */
  production: { product: string; quantity: number }[];
  /** Recipes, one row per product and ingredient: how much of the ingredient one unit of the product uses. */
  recipes: { product: string; ingredient: string; quantityPerUnit: number }[];
  /** Every ingredient the bakery stocks, each listed once. Every Recipe ingredient must be here. */
  ingredients: {
    name: string;
    /** Unit the ingredient is counted in, e.g. "kg", "l", "pcs". */
    unit: string;
    /** How much one pack from the Supplier holds, in `unit`. Orders are whole packs. */
    packSize: number;
    /** Safety quantity the Owner wants on top. */
    buffer: number;
    /** Stock on hand that will not expire before it is used. */
    usable: number;
    /** Already ordered, arriving before it is needed. */
    incoming: number;
    /** The Supplier this ingredient is ordered from; null when none is set yet. */
    supplier: string | null;
    /** RM per unit (not per pack); null when unknown. */
    unitPrice: number | null;
    /** Most units to have once the order is in (usable + incoming + order): whole packs past it are not ordered. */
    limit?: number;
  }[];
}

/** One ingredient to order, with the numbers that led to it. */
export interface PurchaseLine {
  ingredient: string;
  unit: string;
  /** Σ planned production × Recipe quantity; 0 for an ingredient no Recipe uses. */
  need: number;
  buffer: number;
  usable: number;
  incoming: number;
  /** need + buffer − usable − incoming. Only lines with shortfall > 0 are returned. */
  shortfall: number;
  /** Math.ceil(shortfall ÷ packSize). */
  packs: number;
  /** packs × packSize. */
  orderQuantity: number;
  supplier: string | null;
  unitPrice: number | null;
  /** orderQuantity × unitPrice, 2 decimals; null when the price is unknown. */
  lineTotal: number | null;
  /** The arithmetic in words, e.g. "Need 38 kg + buffer 5 kg − 12 kg in stock − 0 kg on the way = 31 kg → 2 × 25 kg". */
  explanation: string;
}

/** The draft order for one Supplier (or, with `supplier: null`, the lines that have no Supplier yet). */
export interface SupplierOrder {
  supplier: string | null;
  /** Sorted by ingredient name. */
  lines: PurchaseLine[];
  /** Sum of the line totals, 2 decimals; null if any line has no price. */
  total: number | null;
}

/**
 * What to order so that planned production plus the buffer is covered until the next delivery.
 *
 * - `lines`: one per ingredient that falls short, sorted by ingredient name.
 * - `bySupplier`: the same lines as one draft order per Supplier, sorted by Supplier name,
 *   lines without a Supplier last.
 *
 * A product without a Recipe contributes nothing. An ingredient no Recipe uses has need 0 but
 * is still ordered when its buffer is not covered.
 *
 * @throws Error naming the ingredient when a Recipe uses an ingredient missing from
 *   `ingredients` (a silent zero would under-order), when an ingredient is listed twice, or
 *   when an ingredient to order has a pack size that is not greater than zero.
 */
export function planPurchases(input: PurchaseInput): { lines: PurchaseLine[]; bySupplier: SupplierOrder[] } {
  assertConsistent(input.recipes, input.ingredients);
  return planStockNeeds(ingredientNeeds(input.production, input.recipes), input.ingredients);
}

/** Apply the shared ordering rules to demand expressed directly in stock units. */
export function planStockNeeds(needs: ReadonlyMap<string, number>, items: PurchaseInput["ingredients"]): ReturnType<typeof planPurchases> {
  const lines: PurchaseLine[] = [];
  for (const item of items) {
    const need = roundQuantity(needs.get(item.name) ?? 0);
    const buffer = roundQuantity(item.buffer);
    const usable = roundQuantity(item.usable);
    const incoming = roundQuantity(item.incoming);
    const shortfall = roundQuantity(need + buffer - usable - incoming);
    if (shortfall <= 0) continue;

    assertPackSize(item.name, item.packSize);
    let packs = wholePacks(shortfall, item.packSize);
    if (item.limit !== undefined) {
      while (packs > 0 && usable + incoming + packs * item.packSize > item.limit + 1e-9) packs--;
      if (packs === 0) continue;
    }
    const orderQuantity = roundQuantity(packs * item.packSize);
    lines.push({
      ingredient: item.name,
      unit: item.unit,
      need,
      buffer,
      usable,
      incoming,
      shortfall,
      packs,
      orderQuantity,
      supplier: item.supplier,
      unitPrice: item.unitPrice,
      lineTotal: lineTotal(orderQuantity, item.unitPrice),
      explanation: explainLine({ unit: item.unit, need, buffer, usable, incoming, shortfall, packs, packSize: item.packSize }),
    });
  }
  lines.sort((a, b) => compareNames(a.ingredient, b.ingredient));

  return { lines, bySupplier: groupBySupplier(lines) };
}

/**
 * The Owner edited quantities: recompute line totals and the order total (2 decimals).
 * Lines without a price have a null line total and make the order total null.
 * `lineTotals` is in the same order as `lines`.
 */
export function repriceOrder(lines: { orderQuantity: number; unitPrice: number | null }[]): {
  lineTotals: (number | null)[];
  total: number | null;
} {
  const lineTotals = lines.map((line) => lineTotal(line.orderQuantity, line.unitPrice));
  return { lineTotals, total: orderTotal(lineTotals) };
}

/** One draft order per Supplier; lines keep their ingredient-name order inside each order. */
function groupBySupplier(lines: PurchaseLine[]): SupplierOrder[] {
  const linesOf = new Map<string | null, PurchaseLine[]>();
  for (const line of lines) {
    const group = linesOf.get(line.supplier);
    if (group) group.push(line);
    else linesOf.set(line.supplier, [line]);
  }
  return [...linesOf]
    .sort(([a], [b]) => compareSuppliers(a, b))
    .map(([supplier, group]) => ({
      supplier,
      lines: group,
      total: orderTotal(group.map((line) => line.lineTotal)),
    }));
}
