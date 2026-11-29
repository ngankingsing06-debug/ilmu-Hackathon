/**
 * Alphabetical order as a person reads a list: "butter" before "Flour" before "Sugar".
 * Fixed locale so the order is the same on every machine.
 */
const collator = new Intl.Collator("en");

export function compareNames(a: string, b: string): number {
  return collator.compare(a, b);
}

/** Supplier names in alphabetical order, with "no Supplier yet" (null) last. */
export function compareSuppliers(a: string | null, b: string | null): number {
  if (a === null) return b === null ? 0 : 1;
  if (b === null) return -1;
  return compareNames(a, b);
}
