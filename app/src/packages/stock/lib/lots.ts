/** One stock movement of one ingredient: positive comes in (a lot), negative goes out. */
export interface LedgerRow {
  /** The movement's id: carried onto the lot it starts (a received movement), when given. */
  id?: number;
  ingredient: string;
  quantity: number;
  /** On a lot: when it expires. On Waste: the expiry date of the lot it came out of, when known. */
  expiryDate: string | null;
  occurredAt: Date;
  kind?: string;
}

/** A quantity that came in, with what is left of it now. */
export interface Lot {
  /** The received movement that started this lot, when the ledger rows carried ids. */
  id?: number;
  ingredient: string;
  quantity: number;
  expiryDate: string | null;
  occurredAt: Date;
  remaining: number;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const NO_EXPIRY = "9999-12-31";

/**
 * What is left of each lot. The ledger does not say which lot a use came from, so the movements
 * are replayed in time order and each use is taken from lots that had already arrived: those
 * still good on that day first, soonest expiry first, then oldest. (A use can never come from a
 * lot that arrived after it.) Waste is the other way round: it comes out of the lot it names, then
 * out of lots already expired that day, because that is what gets thrown away (review round 3, I1).
 */
export function remainingLots(rows: LedgerRow[], localDate: (at: Date) => string): Lot[] {
  const ordered = [...rows].sort(
    (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime() || Number(b.quantity > 0) - Number(a.quantity > 0),
  );
  const lots: Lot[] = [];
  // Use beyond what had arrived (stock below zero) is owed, and the next lot pays it first, so the
  // lots always add up to on-hand stock (review round 2, R3).
  const owed = new Map<string, number>();
  for (const row of ordered) {
    if (row.quantity > 0) {
      const debt = owed.get(row.ingredient) ?? 0;
      const paid = Math.min(debt, row.quantity);
      owed.set(row.ingredient, round3(debt - paid));
      lots.push({ ...(row.id === undefined ? {} : { id: row.id }), ingredient: row.ingredient, quantity: row.quantity, expiryDate: row.expiryDate, occurredAt: row.occurredAt, remaining: round3(row.quantity - paid) });
      continue;
    }
    const day = localDate(row.occurredAt);
    const waste = row.kind === "waste";
    const named = (lot: Lot) => Number(waste && row.expiryDate !== null && lot.expiryDate === row.expiryDate);
    const candidates = lots
      .filter((lot) => lot.ingredient === row.ingredient && lot.remaining > 0)
      .sort((a, b) => {
        const aGood = (a.expiryDate ?? NO_EXPIRY) >= day;
        const bGood = (b.expiryDate ?? NO_EXPIRY) >= day;
        return (
          named(b) - named(a) ||
          (waste ? Number(aGood) - Number(bGood) : Number(bGood) - Number(aGood)) ||
          (a.expiryDate ?? NO_EXPIRY).localeCompare(b.expiryDate ?? NO_EXPIRY) ||
          a.occurredAt.getTime() - b.occurredAt.getTime()
        );
      });
    let need = -row.quantity;
    for (const lot of candidates) {
      if (need <= 0) break;
      const take = Math.min(lot.remaining, need);
      lot.remaining = round3(lot.remaining - take);
      need = round3(need - take);
    }
    if (need > 0) owed.set(row.ingredient, round3((owed.get(row.ingredient) ?? 0) + need));
  }
  return lots;
}

export function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}
