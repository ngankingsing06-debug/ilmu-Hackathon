import { compareQuotes, type Quote } from "./quotes.js";

export interface OrderNeed {
  item: string;
  unit: string;
  quantity: number;
  /** YYYY-MM-DD the goods must be in by. */
  neededBy: string;
  /** What was last paid per unit, for "RM X less than you last paid". */
  lastPaid?: { unitPrice: number; supplier: string; paidOn: string } | null;
}

export interface ItemQuote extends Quote {
  item: string;
}

export interface QuotedOrder {
  supplier: string;
  lines: { item: string; quantity: number; unitPrice: number; goods: number; note: string | null }[];
  goods: number;
  /** Paid once for the order: 0 when the order reaches the Supplier's free delivery. */
  deliveryFee: number;
  freeDelivery: boolean;
  total: number;
  /** The latest arrival among its lines. */
  arrivesOn: string;
  /** Over the Owner's limit for one order (ADR-0007): the Owner decides. */
  overLimit: boolean;
}

/** Why an item has no order (review r5): screens say it from this kind, never from the reason's words. */
export type UnassignedKind = "no_quote" | "late" | "fee_unknown" | "over_limit" | "on_record";

export interface OrderComparison {
  /** One order per Supplier, by name. */
  orders: QuotedOrder[];
  /** Items no usable quote can cover. */
  unassigned: { item: string; reason: string; kind: UnassignedKind }[];
  total: number;
  /**
   * The same items with each one's own best quote (compareQuotes), ordered per Supplier with one
   * delivery fee each: what the Owner would pay without looking at the order as a whole.
   */
  itemByItemTotal: number;
  savedByCombining: number;
  /** Items bought from another Supplier than item-by-item choosing would pick. */
  moved: { item: string; from: string; to: string }[];
  reason: string;
  /** Unit prices against the last price paid (delivery fees not included). */
  versusLastPaid: {
    saved: number;
    items: { item: string; lastPaid: number; lastSupplier: string; paidOn: string; now: number; saved: number }[];
  };
}

const money = (n: number) => Math.round(n * 100) / 100;
const rm = (n: number) => `RM ${n.toFixed(2)}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (date: string) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
/** Beyond this many combinations the search improves one item at a time instead of trying them all. */
const MAX_COMBINATIONS = 200_000;

type Candidate = { quote: ItemQuote; quantity: number; goods: number; note: string | null };
type Plan = { choice: number[]; orders: QuotedOrder[]; unassigned: number; total: number };

/**
 * The whole order compared at once (review 2026-12-03 r1): each Supplier's delivery fee is paid once
 * per order, and free delivery counts the whole order from that Supplier, so an item may be cheaper
 * from a Supplier that delivers anyway. Only quotes still valid today and arriving in time are used;
 * a Supplier whose fee for the order is not known is never chosen. Fewest uncovered items first,
 * then the lowest total, then fewer Suppliers.
 */
export function compareOrder(input: { today: string; lines: OrderNeed[]; quotes: ItemQuote[]; maxOrderTotal?: number | null }): OrderComparison {
  const { today, lines, quotes } = input;
  const maxOrderTotal = input.maxOrderTotal ?? null;
  const candidates: Candidate[][] = lines.map((line) =>
    quotes
      .filter((q) => q.item === line.item && q.validUntil >= today && q.arrivesOn <= line.neededBy)
      .map((quote) => {
        const quantity = Math.max(line.quantity, quote.minimumQuantity);
        const note = quantity > line.quantity ? `must buy ${Math.round(quantity * 1000) / 1000} ${line.unit} (minimum order)` : null;
        return { quote, quantity, goods: money(quantity * quote.unitPrice), note };
      }),
  );

  /** null when a chosen Supplier's fee for this order is not known. */
  function evaluate(choice: number[]): Plan | null {
    const bySupplier = new Map<string, { picks: { line: number; c: Candidate }[] }>();
    choice.forEach((k, line) => {
      if (k < 0) return;
      const c = candidates[line]![k]!;
      const group = bySupplier.get(c.quote.supplier) ?? { picks: [] };
      group.picks.push({ line, c });
      bySupplier.set(c.quote.supplier, group);
    });
    const orders: QuotedOrder[] = [];
    for (const [supplier, { picks }] of bySupplier) {
      const goods = money(picks.reduce((n, p) => n + p.c.goods, 0));
      const thresholds = picks.map((p) => p.c.quote.freeDeliveryFrom).filter((t): t is number => t != null);
      const freeDelivery = thresholds.length > 0 && goods >= Math.min(...thresholds);
      const fees = picks.map((p) => p.c.quote.deliveryFee);
      if (!freeDelivery && fees.some((f) => f === null)) return null;
      const deliveryFee = freeDelivery ? 0 : Math.max(...(fees as number[]));
      orders.push({
        supplier,
        lines: picks.map(({ line, c }) => ({ item: lines[line]!.item, quantity: c.quantity, unitPrice: c.quote.unitPrice, goods: c.goods, note: c.note })),
        goods,
        deliveryFee,
        freeDelivery,
        total: money(goods + deliveryFee),
        arrivesOn: picks.map((p) => p.c.quote.arrivesOn).sort().at(-1)!,
        overLimit: maxOrderTotal !== null && money(goods + deliveryFee) > maxOrderTotal,
      });
    }
    orders.sort((a, b) => a.supplier.localeCompare(b.supplier));
    return { choice, orders, unassigned: choice.filter((k) => k < 0).length, total: money(orders.reduce((n, o) => n + o.total, 0)) };
  }

  const better = (a: Plan, b: Plan | null) =>
    !b || a.unassigned < b.unassigned || (a.unassigned === b.unassigned && (a.total < b.total || (a.total === b.total && a.orders.length < b.orders.length)));

  let best: Plan | null = null;
  const combinations = candidates.reduce((n, c) => n * (c.length + 1), 1);
  if (combinations <= MAX_COMBINATIONS) {
    const choice = lines.map(() => -1);
    const walk = (line: number) => {
      if (line === lines.length) {
        const plan = evaluate([...choice]);
        if (plan && better(plan, best)) best = plan;
        return;
      }
      for (let k = -1; k < candidates[line]!.length; k++) {
        choice[line] = k;
        walk(line + 1);
      }
    };
    walk(0);
  } else {
    // Start from each item's cheapest goods, then move one item at a time while that helps.
    let current = evaluate(candidates.map((c) => (c.length ? c.reduce((bi, x, i) => (x.goods < c[bi]!.goods ? i : bi), 0) : -1))) ?? evaluate(lines.map(() => -1))!;
    for (let improved = true; improved; ) {
      improved = false;
      for (let line = 0; line < lines.length; line++) {
        for (let k = -1; k < candidates[line]!.length; k++) {
          const next = evaluate(current.choice.map((v, i) => (i === line ? k : v)));
          if (next && better(next, current)) {
            current = next;
            improved = true;
          }
        }
      }
    }
    best = current;
  }
  const plan: Plan = best ?? evaluate(lines.map(() => -1))!;

  const chosenSupplier = new Map<string, string>();
  plan.choice.forEach((k, line) => k >= 0 && chosenSupplier.set(lines[line]!.item, candidates[line]![k]!.quote.supplier));
  const unassigned = lines.flatMap((line, i) => {
    if (plan.choice[i]! >= 0) return [];
    const unknownFee = [...new Set(candidates[i]!.filter((c) => c.quote.deliveryFee === null).map((c) => c.quote.supplier))];
    const kind: UnassignedKind = candidates[i]!.length ? "fee_unknown" : quotes.some((q) => q.item === line.item) ? "late" : "no_quote";
    const reason = kind === "fee_unknown"
      ? `no quote that can be ordered: the delivery fee is not known for ${unknownFee.join(", ")}`
      : kind === "late"
        ? `no quote arrives by ${day(line.neededBy)}`
        : "no quote yet";
    return [{ item: line.item, reason, kind }];
  });

  // The same items, each with its own best quote, ordered per Supplier (one fee each): the baseline.
  const moved: OrderComparison["moved"] = [];
  const baselineChoice = lines.map((line, i) => {
    const to = chosenSupplier.get(line.item);
    if (!to) return -1;
    const alone = compareQuotes({
      need: { item: line.item, unit: line.unit, quantity: line.quantity, neededBy: line.neededBy, today },
      quotes: quotes.filter((q) => q.item === line.item),
    }).recommended;
    if (!alone) return plan.choice[i]!;
    if (alone.supplier !== to) moved.push({ item: line.item, from: alone.supplier, to });
    return candidates[i]!.findIndex((c) => c.quote.supplier === alone.supplier);
  });
  const baseline = evaluate(baselineChoice);
  const itemByItemTotal = baseline ? baseline.total : plan.total;
  const savedByCombining = Math.max(0, money(itemByItemTotal - plan.total));

  const head =
    plan.orders.length === 1
      ? `One order from ${plan.orders[0]!.supplier} comes to ${rm(plan.orders[0]!.goods)}${
          plan.orders[0]!.freeDelivery
            ? `, with free delivery on orders of ${rm(Math.min(...quotes.filter((q) => q.supplier === plan.orders[0]!.supplier && q.freeDeliveryFrom != null)
              .map((q) => q.freeDeliveryFrom!)))} or more`
            : plan.orders[0]!.deliveryFee > 0 ? ` with one delivery fee of ${rm(plan.orders[0]!.deliveryFee)}` : ""
        }`
      : `${plan.orders.length} orders, each paying its delivery once, come to ${rm(plan.total)}`;
  const reason = !plan.orders.length
    ? "No quote can be ordered yet: ask the Suppliers."
    : savedByCombining > 0
      ? `${head}: ${rm(savedByCombining)} less than taking each item's own best quote (${rm(itemByItemTotal)}).${moved.map((m) => ` ${m.item} moves from ${m.from} to ${m.to}.`).join("")}`
      : `${head}: each item from its cheapest quote.`;

  const overLimit = plan.orders.filter((o) => o.overLimit).map((o) => `${o.supplier}'s order (${rm(o.total)}) is over your limit of ${rm(maxOrderTotal!)} for one order: you decide.`);
  const fullReason = [reason, ...overLimit].join(" ");

  const items = lines.flatMap((line, i) => {
    const k = plan.choice[i]!;
    if (k < 0 || !line.lastPaid) return [];
    const now = candidates[i]![k]!.quote.unitPrice;
    return [{ item: line.item, lastPaid: line.lastPaid.unitPrice, lastSupplier: line.lastPaid.supplier, paidOn: line.lastPaid.paidOn, now, saved: money((line.lastPaid.unitPrice - now) * line.quantity) }];
  });

  return {
    orders: plan.orders,
    unassigned,
    total: plan.total,
    itemByItemTotal,
    savedByCombining,
    moved,
    reason: fullReason,
    versusLastPaid: { saved: money(items.reduce((n, x) => n + x.saved, 0)), items },
  };
}
