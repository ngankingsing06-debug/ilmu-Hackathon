import { compareNames } from "./ordering.js";

/**
 * Refuses input that would otherwise give a quietly wrong order:
 * - a Recipe ingredient that is not in the ingredient list (its need would count as zero: under-order);
 * - an ingredient listed twice (its stock would be counted once per row).
 */
export function assertConsistent(
  recipes: { ingredient: string }[],
  ingredients: { name: string }[],
): void {
  const known = new Set<string>();
  const duplicates = new Set<string>();
  for (const { name } of ingredients) {
    if (known.has(name)) duplicates.add(name);
    known.add(name);
  }
  if (duplicates.size > 0) {
    throw new Error(`Ingredient listed more than once: ${list(duplicates)}`);
  }

  const missing = new Set<string>();
  for (const { ingredient } of recipes) {
    if (!known.has(ingredient)) missing.add(ingredient);
  }
  if (missing.size > 0) {
    throw new Error(`Recipe ingredient missing from the ingredient list: ${list(missing)}`);
  }
}

/** A pack size must be a positive number, or the pack count is infinite or meaningless. */
export function assertPackSize(ingredient: string, packSize: number): void {
  if (!(packSize > 0) || !Number.isFinite(packSize)) {
    throw new Error(`Pack size of ${ingredient} must be greater than zero, got ${packSize}`);
  }
}

function list(names: Set<string>): string {
  return [...names].sort(compareNames).join(", ");
}
