import { findBundles } from "../../packages/insights/index";
import { incomingStatuses, inventoryRows } from "./model";
import { DEMO_TODAY, roundMoney, roundQuantity, shiftDate } from "./retail-types";
import type { DemoState, Product, PurchaseOrder, Quote, Supplier } from "./retail-types";

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);
const differenceInDays = (start: string, end: string) => Math.round((Date.parse(end) - Date.parse(start)) / 86_400_000);

export interface Forecast {
  product: Product;
  historyDays: number;
  recentDemand: number;
  predictedDemand: number | null;
  low: number | null;
  high: number | null;
  change: number | null;
  velocity: number | null;
  stockoutDate: string | null;
  recommendedStock: number | null;
  explanation: string;
}

type MessageFormat = (message: string, values?: readonly unknown[]) => string;
const formatEnglish: MessageFormat = (message, values = []) => message.replace(/\{(\d+)\}/g, (_, index: string) => String(values[Number(index)]));

export function forecastProducts(state: DemoState, days = 7, format = formatEnglish): Forecast[] {
  const dailyDemand = new Map<string, Map<string, number>>();
  for (const sale of state.sales) {
    for (const line of sale.lines) {
      const byDate = dailyDemand.get(line.productId) ?? new Map<string, number>();
      byDate.set(sale.date, (byDate.get(sale.date) ?? 0) + line.quantity);
      dailyDemand.set(line.productId, byDate);
    }
  }
  return inventoryRows(state).filter(({ product }) => product.active).map(({ product, stock }) => {
    const byDate = dailyDemand.get(product.id) ?? new Map<string, number>();
    const firstRecorded = [...byDate.keys()].sort()[0];
    const historyDays = firstRecorded ? differenceInDays(firstRecorded, DEMO_TODAY) + 1 : 0;
    const past28 = Array.from({ length: 28 }, (_, index) => byDate.get(shiftDate(DEMO_TODAY, -index)) ?? 0);
    const recentDemand = roundQuantity(sum(past28.slice(0, 7)));
    if (historyDays < 14 || past28.filter((value) => value > 0).length < 4 || recentDemand === 0) {
      return {
        product, historyDays, recentDemand, predictedDemand: null, low: null, high: null, change: null, velocity: null,
        stockoutDate: null, recommendedStock: null, explanation: format("Needs at least 14 calendar days of history, sales on 4 of the past 28 days, and sales in the past week."),
      };
    }
    const previousWeek = sum(past28.slice(7, 14));
    const previousFortnight = sum(past28.slice(14));
    const velocity = recentDemand / 7 * 0.65 + previousWeek / 7 * 0.25 + previousFortnight / 14 * 0.10;
    const predictedDemand = Math.ceil(velocity * days);
    const baseline = previousWeek / 7 * days;
    const mean = sum(past28) / past28.length;
    const dailyVariation = Math.sqrt(sum(past28.map((value) => (value - mean) ** 2)) / past28.length);
    const margin = Math.max(predictedDemand * 0.15, 1.28 * dailyVariation * Math.sqrt(days));
    return {
      product, historyDays, recentDemand, predictedDemand, low: Math.max(0, Math.floor(predictedDemand - margin)),
      high: Math.ceil(predictedDemand + margin), change: baseline > 0 ? (predictedDemand - baseline) / baseline : null,
      velocity: roundQuantity(velocity), stockoutDate: shiftDate(DEMO_TODAY, stock > 0 ? Math.ceil(stock / velocity) : 0),
      recommendedStock: predictedDemand + Math.max(product.minStock, Math.ceil(velocity * 2)),
      explanation: format("Recent week sold {0} {1}; the week before sold {2}. The estimate gives recent sales more weight. The range reflects day-to-day variation.", [recentDemand, product.unit, roundQuantity(previousWeek)]),
    };
  });
}

export interface BasketRule {
  antecedent: Product[];
  consequent: Product;
  count: number;
  total: number;
  support: number;
  confidence: number;
  lift: number;
}

export function basketRules(state: DemoState): BasketRule[] {
  const products = new Map(state.products.filter((product) => product.active).map((product) => [product.id, product]));
  const baskets = state.sales.filter((sale) => sale.lines.length > 0);
  const total = baskets.length;
  if (total < 10) return [];
  const itemsets = new Map<string, { ids: string[]; count: number }>();
  const count = (ids: string[]) => {
    const key = JSON.stringify(ids);
    const entry = itemsets.get(key);
    if (entry) entry.count++;
    else itemsets.set(key, { ids, count: 1 });
  };
  for (const sale of baskets) {
    const ids = [...new Set(sale.lines.filter(({ productId, quantity }) => quantity > 0 && products.has(productId)).map(({ productId }) => productId))].sort();
    for (const [i, a] of ids.entries()) {
      count([a]);
      for (let j = i + 1; j < ids.length; j++) {
        const b = ids[j]!;
        count([a, b]);
        for (const c of ids.slice(j + 1)) count([a, b, c]);
      }
    }
  }
  const rules: BasketRule[] = [];
  const pairs = findBundles({
    receipts: baskets.map((sale) => ({ id: sale.id, date: sale.date, minute: 0,
      lines: sale.lines.filter(({ productId }) => products.has(productId)).map(({ productId, quantity }) => ({ product: productId, quantity })) })),
    minSupport: 0.075, minLift: 1.15, top: Number.MAX_SAFE_INTEGER,
  });
  for (const pair of pairs) {
    if (pair.count < 3) continue;
    const a = products.get(pair.a)!;
    const b = products.get(pair.b)!;
    if (pair.confidenceAB >= 0.3) rules.push({ antecedent: [a], consequent: b, count: pair.count, total, support: pair.support, confidence: pair.confidenceAB, lift: pair.lift });
    if (pair.confidenceBA >= 0.3) rules.push({ antecedent: [b], consequent: a, count: pair.count, total, support: pair.support, confidence: pair.confidenceBA, lift: pair.lift });
  }
  for (const itemset of itemsets.values()) {
    if (itemset.ids.length < 3 || itemset.count < 3 || itemset.count / total < 0.075) continue;
    for (const consequentId of itemset.ids) {
      const antecedentIds = itemset.ids.filter((id) => id !== consequentId);
      const antecedentCount = itemsets.get(JSON.stringify(antecedentIds))!.count;
      const consequentCount = itemsets.get(JSON.stringify([consequentId]))!.count;
      const confidence = itemset.count / antecedentCount;
      const lift = confidence / (consequentCount / total);
      if (confidence >= 0.3 && lift >= 1.15) {
        rules.push({ antecedent: antecedentIds.map((id) => products.get(id)!), consequent: products.get(consequentId)!,
          count: itemset.count, total, support: itemset.count / total, confidence, lift });
      }
    }
  }
  return rules.sort((a, b) => b.lift - a.lift || b.count - a.count || b.antecedent.length - a.antecedent.length).slice(0, 20);
}

export interface InventoryRisk {
  product: Product;
  type: "Out of stock" | "Stockout forecast" | "Low stock" | "Overstock" | "Expiring soon" | "Expired" | "Slow-moving" | "Dead stock";
  severity: "High" | "Medium" | "Low";
  stock: number;
  days: number | null;
  reason: string;
  action: string;
}

export function inventoryRisks(state: DemoState, format = formatEnglish): InventoryRisk[] {
  const forecasts = new Map(forecastProducts(state).map((forecast) => [forecast.product.id, forecast]));
  const risks: InventoryRisk[] = [];
  const expiryLimit = shiftDate(DEMO_TODAY, 7);
  const monthStart = shiftDate(DEMO_TODAY, -29);
  const monthSales = new Map<string, number>();
  for (const sale of state.sales.filter((sale) => sale.date >= monthStart)) {
    for (const line of sale.lines) monthSales.set(line.productId, (monthSales.get(line.productId) ?? 0) + line.quantity);
  }
  for (const row of inventoryRows(state).filter(({ product }) => product.active)) {
    const { product, stock, status, expiring, expired } = row;
    const forecastDay = forecasts.get(product.id)?.stockoutDate;
    const stockoutDays = forecastDay ? differenceInDays(DEMO_TODAY, forecastDay) : null;
    const nextDelivery = state.orders.filter((order) => incomingStatuses.has(order.status) && order.lines.some((line) => line.productId === product.id && line.quantity > line.received))
      .map((order) => order.expectedOn).sort()[0];
    const gap = stockoutDays !== null && stockoutDays <= 7 && (!nextDelivery || nextDelivery >= forecastDay!);
    if (status === "Out of stock" || gap) {
      risks.push({ product, stock, days: stockoutDays, type: stock === 0 ? "Out of stock" : "Stockout forecast", severity: "High",
        reason: stock === 0 ? format("No usable stock on hand.") : format(nextDelivery ? "{0} {1} left, with an estimated {2}-day supply before the next delivery." : "{0} {1} left, with an estimated {2}-day supply.", [stock, product.unit, stockoutDays]),
        action: format("Review replenishment and supplier delivery dates.") });
    } else if (status === "Low stock") {
      risks.push({ product, stock, days: stockoutDays, type: "Low stock", severity: "Medium",
        reason: format("{0} on hand against a minimum of {1}.", [stock, product.minStock]), action: format("Check incoming stock and plan the next order.") });
    }
    if (status === "Overstock") {
      risks.push({ product, stock, days: null, type: "Overstock", severity: "Medium",
        reason: format("{0} on hand against a maximum of {1}.", [stock, product.maxStock]), action: format("Pause replenishment and review sales velocity.") });
    }
    if (expired > 0) risks.push({ product, stock, days: 0, type: "Expired", severity: "High",
      reason: format("{0} expired units are excluded from sellable stock.", [expired]), action: format("Record a write-off for the expired batch.") });
    if (expiring > 0) {
      const nextExpiry = row.batches.map((batch) => batch.expiry).filter((date): date is string => !!date && date <= expiryLimit && date >= DEMO_TODAY).sort()[0];
      risks.push({ product, stock, days: nextExpiry ? differenceInDays(DEMO_TODAY, nextExpiry) : null,
        type: "Expiring soon", severity: "Medium", reason: format("{0} sellable units expire within 7 days.", [expiring]),
        action: format("Check the earliest expiry date and compare a time-limited offer.") });
    }
    const sold = monthSales.get(product.id) ?? 0;
    if (stock > 0 && sold < 5) {
      risks.push({ product, stock, days: null, type: sold === 0 ? "Dead stock" : "Slow-moving", severity: "Low",
        reason: format("{0} sold in the past 30 days with {1} on hand.", [roundQuantity(sold), stock]), action: format("Check whether to promote, return, or stop stocking this item.") });
    }
  }
  const ranking = { High: 0, Medium: 1, Low: 2 };
  return risks.sort((a, b) => ranking[a.severity] - ranking[b.severity] || (a.days ?? Infinity) - (b.days ?? Infinity));
}

export interface QuoteOption {
  quote: Quote;
  supplier: Supplier;
  quantity: number;
  subtotal: number;
  deliveryFee: number;
  discount: number;
  total: number;
  arrivesOn: string;
  onTime: boolean;
  best: boolean;
}

function quoteOptions(state: DemoState, productId: string, need: number, deadline: string | null): QuoteOption[] {
  if (!Number.isFinite(need) || need <= 0) return [];
  const suppliers = new Map(state.suppliers.filter((supplier) => supplier.active).map((supplier) => [supplier.id, supplier]));
  const options = state.quotes.filter((quote) => quote.productId === productId && quote.packSize > 0).flatMap((quote): QuoteOption[] => {
    const supplier = suppliers.get(quote.supplierId);
    if (!supplier) return [];
    const packs = Math.ceil(Number((Math.max(need, quote.minimum) / quote.packSize).toPrecision(12)));
    const quantity = roundQuantity(packs * quote.packSize);
    const subtotal = roundMoney(quantity * quote.unitCost);
    const deliveryFee = quote.deliveryFee;
    const discount = Math.min(quote.discount, roundMoney(subtotal + deliveryFee));
    const arrivesOn = shiftDate(DEMO_TODAY, quote.leadTime);
    return [{ quote, supplier, quantity, subtotal, deliveryFee, discount, total: roundMoney(subtotal + deliveryFee - discount),
      arrivesOn, onTime: !deadline || arrivesOn <= deadline, best: false }];
  });
  options.sort((a, b) => Number(b.onTime) - Number(a.onTime)
    || (!a.onTime && !b.onTime ? a.quote.leadTime - b.quote.leadTime : 0)
    || a.total - b.total || a.quote.leadTime - b.quote.leadTime || a.quantity - b.quantity);
  if (options[0]) options[0].best = true;
  return options;
}

export function compareQuotes(state: DemoState, productId: string, quantity: number): QuoteOption[] {
  const deadline = forecastProducts(state).find((forecast) => forecast.product.id === productId)?.stockoutDate ?? null;
  return quoteOptions(state, productId, quantity, deadline);
}

export interface Replenishment {
  product: Product;
  quantity: number;
  stock: number;
  usable: number;
  expiryExcluded: number;
  incoming: number;
  forecast: number;
  safetyStock: number;
  urgency: "Urgent" | "Soon" | "Monitor";
  reason: string;
}

export function replenishment(state: DemoState, format = formatEnglish): Replenishment[] {
  const result: Replenishment[] = [];
  const forecasts = new Map(forecastProducts(state).map((forecast) => [forecast.product.id, forecast]));
  for (const row of inventoryRows(state).filter(({ product }) => product.active)) {
    const { product, stock } = row;
    if (state.dismissedSuggestions.includes(product.id)) continue;
    const forecast = forecasts.get(product.id);
    const options = quoteOptions(state, product.id, 1, forecast?.stockoutDate ?? null);
    const leadTime = options.length ? Math.min(...options.map(({ quote }) => quote.leadTime)) : 0;
    const period = Math.max(7, leadTime + 2);
    const periodEnd = shiftDate(DEMO_TODAY, period);
    const incoming = roundQuantity(state.orders.filter((order) => incomingStatuses.has(order.status) && order.expectedOn >= DEMO_TODAY && order.expectedOn <= periodEnd)
      .flatMap((order) => order.lines).filter((line) => line.productId === product.id)
      .reduce((total, line) => total + Math.max(0, line.quantity - line.received), 0));
    const predicted = forecast?.predictedDemand != null && forecast.velocity != null ? Math.ceil(forecast.velocity * period) : null;
    const safetyStock = Math.max(product.minStock, Math.ceil((forecast?.velocity ?? 0) * 2));
    let usedBeforeExpiry = 0;
    let excluded = 0;
    for (const batch of row.batches.filter((batch) => batch.expiry && batch.expiry >= DEMO_TODAY && batch.expiry < periodEnd)
      .sort((a, b) => a.expiry!.localeCompare(b.expiry!))) {
      const demandByExpiry = differenceInDays(DEMO_TODAY, batch.expiry!) * (forecast?.velocity ?? 0);
      const consumed = Math.min(batch.quantity, Math.max(0, demandByExpiry - usedBeforeExpiry));
      usedBeforeExpiry += consumed;
      excluded += batch.quantity - consumed;
    }
    const expiryExcluded = roundQuantity(excluded);
    const usable = roundQuantity(Math.max(0, stock - expiryExcluded));
    const need = roundQuantity((predicted ?? 0) + safetyStock - usable - incoming);
    if (need <= 0) continue;
    const option = quoteOptions(state, product.id, need, forecast?.stockoutDate ?? null)[0];
    const days = forecast?.stockoutDate ? differenceInDays(DEMO_TODAY, forecast.stockoutDate) : null;
    const urgency = stock === 0 || (days !== null && days <= Math.max(2, leadTime)) ? "Urgent" : stock <= product.minStock || days !== null && days <= period ? "Soon" : "Monitor";
    const basis = predicted === null ? format("Fallback uses the item’s minimum stock. No demand estimate is available.") : format("{0}-day demand of {1} plus {2} safety stock, less {3} usable and {4} confirmed due in.", [period, predicted, safetyStock, usable, incoming]);
    result.push({ product, quantity: option?.quantity ?? need, stock, usable, expiryExcluded, incoming, forecast: predicted ?? 0, safetyStock, urgency,
      reason: option && option.quantity > need ? format("{0} Rounded to the available supplier pack and minimum order.", [basis]) : basis });
  }
  const rank = { Urgent: 0, Soon: 1, Monitor: 2 };
  return result.sort((a, b) => rank[a.urgency] - rank[b.urgency] || b.quantity - a.quantity);
}

export function orderTotals(order: Pick<PurchaseOrder, "deliveryFee" | "discount"> & { lines: { quantity: number; unitCost: number }[] }) {
  const subtotal = roundMoney(sum(order.lines.map((line) => roundMoney(line.quantity * line.unitCost))));
  return { subtotal, discount: order.discount, deliveryFee: order.deliveryFee, total: roundMoney(subtotal + order.deliveryFee - order.discount) };
}

export function salesSeries(state: DemoState, days = 7) {
  const totals = new Map<string, { revenue: number; transactions: number }>();
  for (const sale of state.sales) {
    const day = totals.get(sale.date) ?? { revenue: 0, transactions: 0 };
    day.revenue += sale.total;
    day.transactions++;
    totals.set(sale.date, day);
  }
  return Array.from({ length: days }, (_, index) => {
    const date = shiftDate(DEMO_TODAY, index - days + 1);
    const observation = totals.get(date);
    return { date, revenue: roundMoney(observation?.revenue ?? 0), transactions: observation?.transactions ?? 0 };
  });
}

export function salesSummary(state: DemoState, days = 30) {
  const start = shiftDate(DEMO_TODAY, 1 - days);
  const sales = state.sales.filter((sale) => sale.date >= start && sale.date <= DEMO_TODAY);
  const products = new Map(state.products.map((product) => [product.id, product]));
  const productTotals = new Map<string, { product: Product; quantity: number; revenue: number }>();
  const categoryTotals = new Map<string, number>();
  const revenue = roundMoney(sum(sales.map((sale) => sale.total)));
  let cost = 0;
  let units = 0;
  for (const sale of sales) {
    const gross = sum(sale.lines.map((line) => roundMoney(line.quantity * line.unitPrice)));
    // Allocate a receipt-level discount in proportion to the undiscounted line amounts.
    const share = gross > 0 ? sale.total / gross : 0;
    for (const line of sale.lines) {
      const product = products.get(line.productId);
      cost += roundMoney(line.quantity * line.unitCost);
      units += line.quantity;
      if (!product) continue;
      const lineRevenue = roundMoney(line.quantity * line.unitPrice) * share;
      const aggregate = productTotals.get(product.id) ?? { product, quantity: 0, revenue: 0 };
      aggregate.quantity += line.quantity;
      aggregate.revenue += lineRevenue;
      productTotals.set(product.id, aggregate);
      categoryTotals.set(product.category, (categoryTotals.get(product.category) ?? 0) + lineRevenue);
    }
  }
  return {
    revenue, cost: roundMoney(cost), profit: roundMoney(revenue - cost), units: roundQuantity(units), transactions: sales.length,
    averageOrder: sales.length ? roundMoney(revenue / sales.length) : 0,
    bestSellers: [...productTotals.values()].sort((a, b) => b.quantity - a.quantity)
      .map((item) => ({ ...item, quantity: roundQuantity(item.quantity), revenue: roundMoney(item.revenue) })),
    categories: [...categoryTotals].sort((a, b) => b[1] - a[1]).map(([category, total]) => ({ category, revenue: roundMoney(total) })),
  };
}
