/**
 * Rounding that hides binary float noise (0.1 + 0.2 = 0.30000000000000004) before it reaches
 * a screen or a pack count.
 */

/** Digits kept before rounding. Enough to drop float noise, far more than any real quantity or price. */
const SIGNIFICANT_DIGITS = 12;

/** A value with float noise removed: 3.0000000000000004 becomes 3. */
function denoise(value: number): number {
  return Number(value.toPrecision(SIGNIFICANT_DIGITS));
}

function roundTo(value: number, decimals: number): number {
  const factor = 10 ** decimals;
  return Math.round(denoise(value * factor)) / factor;
}

/** Quantities (kg, l, pieces) are kept to 3 decimals. */
export function roundQuantity(value: number): number {
  return roundTo(value, 3);
}

/** Money (RM) is kept to 2 decimals, half a sen rounding up. */
export function roundMoney(value: number): number {
  return roundTo(value, 2);
}

/** How many whole packs cover a quantity: always rounded up, but an exact multiple stays exact. */
export function wholePacks(quantity: number, packSize: number): number {
  return Math.ceil(denoise(quantity / packSize));
}
