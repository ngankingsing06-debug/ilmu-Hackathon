import { calculatedExpiryReview, type RecoveryCase } from "../stock-optimization";
import { compareQuotes, forecastProducts, inventoryRisks, replenishment } from "./analytics";
import { inventoryRows, type InventoryRow } from "./model";
import { DEMO_TODAY, roundQuantity, shiftDate, type DemoState } from "./retail-types";

export function hasOpenProductOrder(state: DemoState, productId: string) {
  return state.orders.some((order) => order.status !== "Cancelled" && order.status !== "Received" && order.lines.some((line) => line.productId === productId));
}

export function sampleRecoveryCase(row: InventoryRow, batchId?: string, velocity?: number | null): RecoveryCase | undefined {
  const lot = row.batches.find(({ id }) => id === batchId);
  if (batchId && !lot) return;
  const expired = !!lot?.expiry && lot.expiry < DEMO_TODAY;
  const days = lot?.expiry ? Math.round((Date.parse(lot.expiry) - Date.parse(DEMO_TODAY)) / 86_400_000) : undefined;
  // Allocate the same demand only once, using deterministic FEFO order even across matching dates.
  const earlier = lot?.expiry && row.batches.filter((batch) => batch.expiry && batch.expiry >= DEMO_TODAY &&
    (batch.expiry < lot.expiry! || (batch.expiry === lot.expiry &&
      (batch.receivedOn < lot.receivedOn || (batch.receivedOn === lot.receivedOn && batch.id < lot.id)))))
    .reduce((total, batch) => total + batch.quantity, 0);
  const forecastSellThrough = lot && days !== undefined && days >= 0 && velocity != null
    ? roundQuantity(Math.min(lot.quantity, Math.max(0, days * velocity - Number(earlier)))) : undefined;
  const record: RecoveryCase = {
    productId: row.product.id, productName: row.product.name, sku: row.product.sku, packaging: row.product.unit,
    batchId: lot?.id, batchCode: lot?.code, expiresOn: lot?.expiry ?? undefined,
    condition: expired ? "expired" : "sellable", available: lot?.quantity ?? row.stock,
    exposed: lot ? (days !== undefined && days <= 7 ? lot.quantity : 0) : row.expiring,
    forecastSellThrough, dailyVelocity: velocity ?? undefined, incoming: row.incoming, locationCount: 1, options: [],
    foodDonationEligible: row.product.category === "Housewares" ? false : undefined,
  };
  record.recommendation = calculatedExpiryReview(record, row.product.cost, row.product.price, lot ? undefined : row.product.maxStock);
  if (lot && !record.recommendation && record.exposed > 0) record.recommendation = {
    id: lot.id, version: "sample", source: "analytics", status: "insufficient",
    title: "Verify recovery options",
    reason: "Demand evidence is insufficient to estimate a sale before expiry. Check applicable supplier terms before choosing a plan.",
    baselineLoss: Math.round(record.exposed * row.product.cost * 100) / 100,
  };
  return record;
}

export function sampleStockActions(state: DemoState, format?: Parameters<typeof inventoryRisks>[1]) {
  const rows = inventoryRows(state).filter(({ product, batches }) => product.active || batches.some(({ expiry }) => expiry && expiry < DEMO_TODAY));
  const forecasts = forecastProducts(state);
  const velocity = new Map(forecasts.map((item) => [item.product.id, item.velocity]));
  const byProduct = new Map(rows.map((row) => [row.product.id, row]));
  const purchaseSuggestions = new Map(replenishment(state).map((item) => [item.product.id, item]));
  const actions = rows.flatMap((row) => row.batches.filter(({ expiry }) => expiry && (expiry < DEMO_TODAY ||
    (row.product.active && expiry <= shiftDate(DEMO_TODAY, 7)))).map((batch) => ({
    record: sampleRecoveryCase(row, batch.id, velocity.get(row.product.id))!,
    problem: batch.expiry! < DEMO_TODAY ? "Expired" : "Expiring soon",
    priority: batch.expiry! < DEMO_TODAY ? 0 : 2,
    image: row.product.image,
  })));
  for (const risk of inventoryRisks(state, format)) {
    if (risk.type === "Expired" || risk.type === "Expiring soon") continue;
    // One owner decision for excess/slow stock when both signals point to the same SKU.
    if ((risk.type === "Slow-moving" || risk.type === "Dead stock") && byProduct.get(risk.product.id)?.status === "Overstock") continue;
    const row = byProduct.get(risk.product.id);
    if (!row) continue;
    const record = sampleRecoveryCase(row)!;
    const shortages = risk.type === "Out of stock" || risk.type === "Low stock" || risk.type === "Stockout forecast";
    const purchase = shortages && !hasOpenProductOrder(state, risk.product.id) ? purchaseSuggestions.get(risk.product.id) : undefined;
    const offer = purchase && compareQuotes(state, risk.product.id, purchase.quantity)[0];
    record.recommendation = {
      id: `${risk.product.id}:${risk.type}`, version: "sample", source: "analytics", status: "review",
      title: shortages ? "Review replenishment" : "Adjust replenishment",
      reason: risk.action, evidence: [risk.reason], ...record.recommendation,
      nextAction: purchase ? { kind: "purchase-plan", planId: `sample-recommendation:${risk.product.id}` } : undefined,
      estimated: offer ? { purchaseCost: offer.total } : record.recommendation?.estimated,
    };
    actions.push({ record, problem: risk.type, priority: risk.severity === "High" ? 1 : shortages ? 3 : 4, image: risk.product.image });
  }
  return actions.sort((a, b) => a.priority - b.priority || (a.record.expiresOn ?? "").localeCompare(b.record.expiresOn ?? ""));
}
