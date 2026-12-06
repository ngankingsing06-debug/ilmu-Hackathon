import { OWNER } from "../../db/index.js";
import type { Bakery } from "../../day/index.js";

/** One item the Quotes step compares: a line of tonight's draft orders. */
export interface QuoteLine {
  ingredientId: number;
  item: string;
  unit: string;
  quantity: number;
  neededBy: string;
  /** The draft's Supplier and its price on record (the Buy list's). */
  supplier: string;
  unitPrice: number | null;
  /** The Owner chose this Supplier for the item on Quotes. */
  pinnedTo?: number;
}

/** What compareOrder and fromComparison take for each line. */
export const orderInput = (lines: QuoteLine[]) =>
  lines.map(({ ingredientId, quantity, neededBy, pinnedTo }) => ({ ingredientId, quantity, neededBy, ...(pinnedTo === undefined ? {} : { supplierId: pinnedTo }) }));

/** What the comparison put on each Supplier's order, for the order messages' notes. */
export interface AppliedComparison {
  suppliers: Map<string, { freeDeliveryFrom: number | null; onRecord: string[] }>;
}

/**
 * Tonight's draft lines for `deliverOn` (what the Buy step shows), with each item's id. Lines with
 * nothing to order are left out; so are items with no Supplier (nothing to compare them with).
 * `ownDelivery` (the shop's lead-time reorder, tickets real-shop/08 and 06): each item is needed by its
 * draft's own delivery day (today + its Supplier's lead days), not by `deliverOn` (the demo's tomorrow).
 */
export async function draftLines(
  bakery: Bakery, deliverOn: string, ingredientId: (name: string) => number | undefined, options: { ownDelivery?: boolean } = {},
): Promise<QuoteLine[]> {
  const lines = new Map<number, QuoteLine>();
  // A later delivery agreed for tonight's need counts too (review r5, R5-1).
  for (const o of (await bakery.orders(OWNER).list({ status: "draft" })).filter((o) => o.deliverOn === deliverOn || o.neededFrom === deliverOn)) {
    for (const l of o.lines) {
      const id = ingredientId(l.ingredient);
      if (id === undefined || l.quantity <= 0) continue;
      const seen = lines.get(id);
      if (seen) seen.quantity += l.quantity;
      else {
        const neededBy = options.ownDelivery && o.deliverOn > deliverOn ? o.deliverOn : deliverOn;
        lines.set(id, { ingredientId: id, item: l.ingredient, unit: l.unit, quantity: l.quantity, neededBy, supplier: o.supplier, unitPrice: l.unitPrice });
      }
    }
  }
  return [...lines.values()];
}

/** The lines with the Suppliers the Owner chose (kept in the database, review r3 item 9). */
export async function pinned(bakery: Bakery, lines: QuoteLine[], deliverOn: string): Promise<QuoteLine[]> {
  const choices = await bakery.deals(OWNER).choices({ deliverOn });
  return lines.map(({ pinnedTo: _, ...l }) => (choices.has(l.ingredientId) ? { ...l, pinnedTo: choices.get(l.ingredientId)! } : l));
}

/**
 * "Use this comparison": tonight's drafts become the whole-order comparison's orders (with agreed
 * prices and any whole-order deal that still holds), replacing the Buy step's. Returns each new line's
 * quantity (the Buy step's "suggested") and what the order messages say about each Supplier's order.
 */
export async function applyComparison(bakery: Bakery, today: string, lines: QuoteLine[]): Promise<{ suggested: Map<number, number>; applied: AppliedComparison }> {
  const input = orderInput(lines);
  const comparison = await bakery.quotes(OWNER).compareOrder({ today, lines: input });
  const made = await bakery.orders(OWNER).fromComparison({ today, lines: input });
  const suppliers = new Map<string, { freeDeliveryFrom: number | null; onRecord: string[] }>();
  const latest = await bakery.quotes(OWNER).latest(lines.map((l) => l.ingredientId));
  for (const o of comparison.orders) {
    const thresholds = latest.filter((q) => q.supplier === o.supplier && q.freeDeliveryFrom != null).map((q) => q.freeDeliveryFrom!);
    suppliers.set(o.supplier, { freeDeliveryFrom: o.freeDelivery && thresholds.length ? Math.min(...thresholds) : null, onRecord: [] });
  }
  for (const u of made.unquoted) {
    if (!u.supplier) continue;
    const s = suppliers.get(u.supplier) ?? { freeDeliveryFrom: null, onRecord: [] };
    s.onRecord.push(u.item);
    suppliers.set(u.supplier, s);
  }
  return {
    suggested: new Map(made.orders.flatMap((o) => o.lines.map((l) => [l.id, l.quantity] as const))),
    applied: { suppliers },
  };
}

/** An order already placed for tonight's need (confirmed, sent or received; not a draft, not cancelled). */
export interface PlacedOrder {
  id: number;
  supplier: string;
  whatsapp: string;
  deliverOn: string;
  lines: { ingredientId: number; item: string; quantity: number; unitPrice: number | null }[];
}

/** How an order is named to the Owner and the Supplier: "PO-0004". */
export const orderCode = (id: number) => `PO-${String(id).padStart(4, "0")}`;

/** Tonight's orders already placed for the need of `day` (delivered that day, or later for that need). */
export async function placedOrders(bakery: Bakery, day: string, ingredientId: (name: string) => number | undefined): Promise<PlacedOrder[]> {
  return (await bakery.orders(OWNER).list())
    .filter((o) => o.status !== "draft" && o.status !== "cancelled" && (o.deliverOn === day || o.neededFrom === day))
    .map((o) => ({
      id: o.id, supplier: o.supplier, whatsapp: o.supplierWhatsapp, deliverOn: o.deliverOn,
      lines: o.lines.filter((l) => l.quantity > 0 && ingredientId(l.ingredient) !== undefined)
        .map((l) => ({ ingredientId: ingredientId(l.ingredient)!, item: l.ingredient, quantity: l.quantity, unitPrice: l.unitPrice === null ? null : Number(l.unitPrice) })),
    }));
}

/**
 * What is still to order (review r5, R5-2): `lines` is what tonight needed when it was worked out,
 * which counted the orders placed by then (`base`, their ids); every order placed since is taken off,
 * so a change after sending makes only the difference, never a second set of orders.
 */
export function outstanding(lines: QuoteLine[], placed: PlacedOrder[], base: number[] | null): QuoteLine[] {
  const since = placed.filter((o) => !(base ?? []).includes(o.id));
  const ordered = new Map<number, number>();
  for (const l of since.flatMap((o) => o.lines)) ordered.set(l.ingredientId, (ordered.get(l.ingredientId) ?? 0) + l.quantity);
  return lines
    .map((l) => ({ ...l, quantity: Math.round((l.quantity - (ordered.get(l.ingredientId) ?? 0)) * 1000) / 1000 }))
    .filter((l) => l.quantity > 0);
}
