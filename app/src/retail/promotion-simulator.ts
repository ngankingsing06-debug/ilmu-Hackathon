export interface PromotionItem {
  units: number;
  unitPrice: number;
  unitCost: number;
  eligibleStock: number;
}

export function promotionScenario({
  items, sold, price, exposedPrimaryUnits, operatingCost, minorUnits,
}: {
  items: PromotionItem[]; sold: number; price: number; exposedPrimaryUnits: number; operatingCost: number; minorUnits: number;
}) {
  if (!items.length || !Number.isInteger(sold) || sold < 0 || !Number.isInteger(minorUnits) || minorUnits < 0 || minorUnits > 4) return undefined;
  const inputs = [price, exposedPrimaryUnits, operatingCost, ...items.flatMap((item) => [item.units, item.unitPrice, item.unitCost, item.eligibleStock])];
  if (inputs.some((value) => !Number.isFinite(value) || value < 0 || value > 1e6) || items.some(({ units }) => units < .001 || units > 1000)) return undefined;
  if (exposedPrimaryUnits > items[0]!.eligibleStock) return undefined;
  const precision = 10 ** minorUnits;
  const cents = (value: number) => Math.round((value + Number.EPSILON * Math.max(1, value)) * precision);
  const capacity = Math.min(...items.map(({ units, eligibleStock }) => Math.floor((eligibleStock + 1e-9) / units)));
  if (sold > capacity) return undefined;
  const regular = items.reduce((sum, item) => sum + item.units * item.unitPrice, 0);
  if (cents(price) > cents(regular)) return undefined;

  const offerPrice = cents(price);
  const offerCost = items.reduce((total, item) => total + cents(item.unitCost * item.units), 0);
  const expense = cents(operatingCost);
  const exposure = cents(exposedPrimaryUnits * items[0]!.unitCost);
  if (!Number.isSafeInteger((cents(regular) + offerCost) * capacity + expense + exposure)) return undefined;
  const revenue = offerPrice * sold;
  const cost = offerCost * sold;
  const profit = revenue - cost;
  const expiringSold = Math.min(exposedPrimaryUnits, sold * items[0]!.units);
  const writeOffUnits = Math.max(0, exposedPrimaryUnits - expiringSold);
  const writeOff = cents(writeOffUnits * items[0]!.unitCost);
  const baseMargin = offerPrice - offerCost;
  const recoveredPerSale = items[0]!.units * items[0]!.unitCost * precision;
  const contributionAt = (count: number) => baseMargin * count
    - cents(Math.max(0, exposedPrimaryUnits - count * items[0]!.units) * items[0]!.unitCost) - expense;
  // Check the start, the point where saleable expiry stock is consumed, and the maximum.
  // Contribution rises or falls at a different rate once expiry exposure is covered.
  const pivot = Math.min(capacity, Math.ceil(exposedPrimaryUnits / items[0]!.units));
  const searchLimit = baseMargin >= 0 ? capacity : Math.max(0, pivot - 1);
  let breakEven: number | undefined;
  if (contributionAt(0) >= 0) breakEven = 0;
  else if ((baseMargin >= 0 || baseMargin + recoveredPerSale > 0) && contributionAt(searchLimit) >= 0) {
    let low = 1;
    let high = searchLimit;
    while (low < high) {
      const middle = Math.floor((low + high) / 2);
      if (contributionAt(middle) >= 0) high = middle;
      else low = middle + 1;
    }
    breakEven = low;
  } else if (contributionAt(pivot) >= 0) breakEven = pivot;

  return {
    capacity, revenue: revenue / precision, cost: cost / precision, profit: profit / precision,
    margin: revenue ? profit / revenue : undefined, customerDiscount: Math.max(0, cents(regular * sold) - revenue) / precision,
    writeOff: writeOff / precision, writeOffUnits, avoidedWriteOffUnits: expiringSold,
    remainingPrimaryUnits: Math.max(0, items[0]!.eligibleStock - sold * items[0]!.units),
    recoveredStockCost: (exposure - writeOff) / precision, contribution: (profit - writeOff - expense) / precision,
    breakEven,
  };
}
