/**
 * Ingredient need = Σ planned production of each product × that product's Recipe quantity.
 * A product without a Recipe contributes nothing. Returned unrounded; the caller rounds.
 */
export function ingredientNeeds(
  production: { product: string; quantity: number }[],
  recipes: { product: string; ingredient: string; quantityPerUnit: number }[],
): Map<string, number> {
  const planned = new Map<string, number>();
  for (const { product, quantity } of production) {
    planned.set(product, (planned.get(product) ?? 0) + quantity);
  }

  const needs = new Map<string, number>();
  for (const { product, ingredient, quantityPerUnit } of recipes) {
    const quantity = planned.get(product) ?? 0;
    needs.set(ingredient, (needs.get(ingredient) ?? 0) + quantity * quantityPerUnit);
  }
  return needs;
}
