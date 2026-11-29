export interface LotLeft {
  ingredient: string;
  remaining: number;
  expiryDate: string | null;
}

export interface DayNeed {
  date: string;
  ingredient: string;
  quantity: number;
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
const NO_EXPIRY = "9999-12-31";

/**
 * How much of today's stock will really serve production from `from` to `to`: each day's need is
 * taken from lots still good on that day (soonest expiry first), and whatever is left in lots
 * still good on `to` counts too (it covers the buffer). A lot that expires part-way through the
 * range only serves the days before it expires.
 */
export function usableAcross(lots: LotLeft[], needs: DayNeed[], range: { from: string; to: string }): Record<string, number> {
  const usable: Record<string, number> = {};
  const ingredients = new Set(lots.filter((l) => l.remaining > 0).map((l) => l.ingredient));
  for (const ingredient of ingredients) {
    const pool = poolOf(lots, ingredient);
    const days = [...new Set(needs.filter((n) => n.ingredient === ingredient && n.date >= range.from && n.date <= range.to).map((n) => n.date))].sort();

    let taken = 0;
    for (const day of days) {
      const need = dayNeed(needs, ingredient, day);
      taken = round3(taken + need - draw(pool, day, need));
    }
    const stillGood = pool.filter((l) => l.expiry >= range.to).reduce((s, l) => s + l.left, 0);
    usable[ingredient] = round3(taken + stillGood);
  }
  return usable;
}

/**
 * Bakes on the delivery day start before the goods arrive, so stock alone must cover every bake
 * from `from` to `deliverOn` (inclusive). Returns what it cannot cover, per ingredient, and the
 * first bake day that runs short.
 */
export function shortBeforeDelivery(
  lots: LotLeft[],
  needs: DayNeed[],
  range: { from: string; deliverOn: string },
): { ingredient: string; short: number; firstShortOn: string }[] {
  const result: { ingredient: string; short: number; firstShortOn: string }[] = [];
  const ingredients = [...new Set(needs.map((n) => n.ingredient))].sort();
  for (const ingredient of ingredients) {
    const pool = poolOf(lots, ingredient);
    const days = [...new Set(needs.filter((n) => n.ingredient === ingredient && n.date >= range.from && n.date <= range.deliverOn).map((n) => n.date))].sort();
    let short = 0;
    let firstShortOn: string | null = null;
    for (const day of days) {
      const unmet = draw(pool, day, dayNeed(needs, ingredient, day));
      if (unmet > 0) {
        short = round3(short + unmet);
        firstShortOn ??= day;
      }
    }
    if (firstShortOn) result.push({ ingredient, short, firstShortOn });
  }
  return result;
}

/**
 * The lots as they will be after `needs` are baked (in date order, each day from lots still good
 * that day). For bakes still to happen before a purchasing window opens (review round 2, R4).
 */
export function afterBakes(lots: LotLeft[], needs: DayNeed[]): LotLeft[] {
  const ingredients = [...new Set(lots.map((l) => l.ingredient))];
  return ingredients.flatMap((ingredient) => {
    const pool = poolOf(lots, ingredient);
    const days = [...new Set(needs.filter((n) => n.ingredient === ingredient).map((n) => n.date))].sort();
    for (const day of days) draw(pool, day, dayNeed(needs, ingredient, day));
    return pool.map((l) => ({ ingredient, remaining: l.left, expiryDate: l.expiry === NO_EXPIRY ? null : l.expiry }));
  });
}

function poolOf(lots: LotLeft[], ingredient: string) {
  return lots
    .filter((l) => l.ingredient === ingredient && l.remaining > 0)
    .map((l) => ({ left: l.remaining, expiry: l.expiryDate ?? NO_EXPIRY }))
    .sort((a, b) => a.expiry.localeCompare(b.expiry));
}

const dayNeed = (needs: DayNeed[], ingredient: string, day: string) =>
  needs.filter((n) => n.ingredient === ingredient && n.date === day).reduce((s, n) => s + n.quantity, 0);

/** Take one day's need from lots still good that day, soonest expiry first. Returns what is left unmet. */
function draw(pool: { left: number; expiry: string }[], day: string, need: number): number {
  let unmet = round3(need);
  for (const lot of pool) {
    if (unmet <= 0) break;
    if (lot.expiry < day || lot.left <= 0) continue;
    const take = Math.min(lot.left, unmet);
    lot.left = round3(lot.left - take);
    unmet = round3(unmet - take);
  }
  return unmet;
}
