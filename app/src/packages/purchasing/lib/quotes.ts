/** One Supplier's offer for one item: from their reply, a price list, or a clearly marked sample. */
export interface Quote {
  supplier: string;
  /** RM per unit. */
  unitPrice: number;
  /** RM for the whole delivery; 0 when free; null when the Supplier did not say. */
  deliveryFee: number | null;
  /** Delivery is free when the goods come to at least this many RM (null or absent: no such offer). */
  freeDeliveryFrom?: number | null;
  /** The least the Supplier sells; 0 when there is none. */
  minimumQuantity: number;
  /** YYYY-MM-DD the goods would arrive if ordered today. */
  arrivesOn: string;
  /** YYYY-MM-DD the price holds until (inclusive). */
  validUntil: string;
}

export interface QuoteOption extends Quote {
  /** What would be bought: the need, or the minimum order when that is more. */
  quantity: number;
  /** RM actually paid: quantity × unit price + delivery fee. */
  total: number;
  note: string | null;
  /** Why it cannot be recommended (too late, expired); null when it can. */
  excluded: string | null;
}

export interface QuoteComparison {
  /** Usable options cheapest first (earlier arrival on a tie), then the excluded ones. */
  options: QuoteOption[];
  recommended: QuoteOption | null;
  reason: string;
}

const money = (n: number) => Math.round(n * 100) / 100;
const rm = (n: number) => `RM ${n.toFixed(2)}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const day = (date: string) => `${Number(date.slice(8, 10))} ${MONTHS[Number(date.slice(5, 7)) - 1]}`;
const amount = (n: number, unit: string) => `${Math.round(n * 1000) / 1000} ${unit}`;

/**
 * Which quote to buy from, on what the Owner really pays (grilling-log Q39): the total including the
 * delivery fee, a minimum order paid in full, and only quotes that are still valid today and arrive
 * by the day the goods are needed. Cheapest total first; on a tie, the earlier arrival.
 */
export function compareQuotes(input: {
  need: { item: string; unit: string; quantity: number; neededBy: string; today: string };
  quotes: Quote[];
}): QuoteComparison {
  const { need, quotes } = input;
  const options = quotes.map((q): QuoteOption => {
    const quantity = Math.max(need.quantity, q.minimumQuantity);
    const goods = money(quantity * q.unitPrice);
    const free = q.freeDeliveryFrom != null && goods >= q.freeDeliveryFrom;
    const fee = free ? 0 : q.deliveryFee;
    const excluded =
      q.validUntil < need.today
        ? `the quote expired on ${day(q.validUntil)}`
        : q.arrivesOn > need.neededBy
          ? `arrives ${day(q.arrivesOn)}, after it is needed (${day(need.neededBy)})`
          : fee === null
            ? `the delivery fee for an order of ${rm(goods)} is not known${q.freeDeliveryFrom != null ? ` (free only from ${rm(q.freeDeliveryFrom)})` : ""}: ask ${q.supplier}`
            : null;
    const notes = [
      quantity > need.quantity ? `must buy ${amount(quantity, need.unit)} (minimum order)` : null,
      free ? `free delivery (order ${rm(goods)}, free from ${rm(q.freeDeliveryFrom!)})` : null,
    ].filter((n): n is string => n !== null);
    return {
      ...q,
      quantity,
      // An unknown fee is left out of the total; such a quote is never recommended (above).
      total: money(goods + (fee ?? 0)),
      note: notes.length ? notes.join("; ") : null,
      excluded,
    };
  });
  const byValue = (a: QuoteOption, b: QuoteOption) => a.total - b.total || a.arrivesOn.localeCompare(b.arrivesOn) || a.supplier.localeCompare(b.supplier);
  const usable = options.filter((o) => o.excluded === null).sort(byValue);
  const ordered = [...usable, ...options.filter((o) => o.excluded !== null).sort(byValue)];
  const [best, next] = usable;
  if (!best) {
    return {
      options: ordered,
      recommended: null,
      reason: `No quote can deliver ${amount(need.quantity, need.unit)} of ${need.item} by ${day(need.neededBy)}: ask the Suppliers again.`,
    };
  }
  const head = `${best.supplier}: ${rm(best.total)} for ${amount(best.quantity, need.unit)}, arriving ${day(best.arrivesOn)}`;
  const versus = !next
    ? ", the only quote that arrives in time."
    : best.total < next.total
      ? `, ${rm(next.total - best.total)} less than ${next.supplier} (${rm(next.total)}).`
      : `, the same total as ${next.supplier} but arriving sooner.`;
  return { options: ordered, recommended: best, reason: head + versus };
}
