import { epochDay, formatDate, formatSen, toSen } from "./format.js";
import { prepare, type PreparedMessage } from "./whatsapp.js";

/** A negotiation message plus what the Owner needs to judge it before sending. */
export interface NegotiationMessage extends PreparedMessage {
  /** The quote the message cites. The other Supplier's name is for the Owner only: it is never in `text`. */
  evidence: { supplier: string; unitPrice: number; quotedOn: string };
  /** currentPrice − evidence.unitPrice, to 2 decimals. */
  savingPerUnit: number;
}

const DEFAULT_MAX_AGE_DAYS = 30;

function sameSupplier(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/**
 * null for a Contract Supplier (its price is already agreed, so the system never negotiates
 * with it), and null when no OTHER Supplier has a quote within `maxAgeDays` of `today` that is
 * cheaper than `currentPrice`. Otherwise cites the cheapest such quote (price and date,
 * WITHOUT naming the other Supplier in the text; the name stays in `evidence` for the Owner).
 *
 * Quote age is the whole days from `quotedOn` to `today`, dates read as UTC. A quote dated
 * after `today`, or with a price that is not above zero, is ignored. Prices are compared in
 * whole sen. When two quotes tie on price the more recent one is cited.
 */
export function negotiationMessage(input: {
  bakery: string;
  supplier: { name: string; whatsapp: string; isContract: boolean };
  ingredient: string;
  unit: string;
  currentPrice: number;
  quotes: { supplier: string; unitPrice: number; quotedOn: string }[];
  /** YYYY-MM-DD */
  today: string;
  /** Oldest quote still worth citing, in days. Default 30. */
  maxAgeDays?: number;
}): NegotiationMessage | null {
  if (input.supplier.isContract) return null;

  const maxAgeDays = input.maxAgeDays ?? DEFAULT_MAX_AGE_DAYS;
  const today = epochDay(input.today, "Today");
  const currentSen = toSen(input.currentPrice);

  let best: { quote: (typeof input.quotes)[number]; sen: number; ageDays: number } | null = null;
  for (const quote of input.quotes) {
    if (sameSupplier(quote.supplier, input.supplier.name)) continue;
    const ageDays = today - epochDay(quote.quotedOn, `Quote date from ${quote.supplier}`);
    if (ageDays < 0 || ageDays > maxAgeDays) continue;
    const sen = toSen(quote.unitPrice);
    if (!(sen > 0) || !(sen < currentSen)) continue;
    if (best === null || sen < best.sen || (sen === best.sen && ageDays < best.ageDays)) {
      best = { quote, sen, ageDays };
    }
  }
  if (best === null) return null;

  const savingSen = currentSen - best.sen;
  const perUnit = `per ${input.unit}`;
  const text = [
    `Hello ${input.supplier.name},`,
    `This is ${input.bakery}. We currently buy ${input.ingredient} from you at ${formatSen(currentSen)} ${perUnit}.`,
    `On ${formatDate(best.quote.quotedOn, "Quote date")} another supplier quoted us ${formatSen(best.sen)} ${perUnit} for the same item. That is ${formatSen(savingSen)} less ${perUnit}.`,
    "Could you match this price, or offer us a better one? We would be glad to keep ordering from you.",
    "Thank you.",
  ].join("\n\n");

  return {
    ...prepare(input.supplier.whatsapp, text),
    evidence: { supplier: best.quote.supplier, unitPrice: best.quote.unitPrice, quotedOn: best.quote.quotedOn },
    savingPerUnit: savingSen / 100,
  };
}
