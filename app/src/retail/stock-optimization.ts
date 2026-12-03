import { z } from "zod";

export const recoveryStrategies = ["regular", "fefo", "bulk", "return", "exchange", "refund", "credit", "transfer", "replenishment", "donation", "write-off"] as const;
export type RecoveryStrategy = (typeof recoveryStrategies)[number];
const amount = z.number().finite().nonnegative();
const key = z.string().min(1).max(180);
export const recoveryCase = z.object({
  productId: key, productName: key.optional(), sku: key.optional(), packaging: key.optional(), batchId: key.optional(), batchCode: key.optional(), expiresOn: z.iso.date().optional(),
  imageUrl: z.url({ protocol: /^https$/ }).optional().catch(undefined),
  condition: z.enum(["sellable", "expired", "unsafe", "unknown"]), available: amount, exposed: amount,
  forecastSellThrough: amount.optional(), dailyVelocity: amount.optional(), locationCount: z.number().int().positive().optional(),
  incoming: amount.optional(), supplierId: key.optional(), foodDonationEligible: z.boolean().optional(),
  returnRequestBy: z.iso.datetime({ offset: true }).optional().catch(undefined),
  recommendation: z.object({
    id: key, version: key, source: z.enum(["analytics", "ai"]), status: z.enum(["analyzing", "insufficient", "awaiting-supplier", "review", "approved", "blocked", "executing", "completed", "failed"]),
    title: key, reason: z.string().min(1), evidence: z.array(z.string()).max(20).optional(),
    issue: key.optional(),
    nextAction: z.discriminatedUnion("kind", [
      z.object({ kind: z.literal("review") }),
      z.object({ kind: z.literal("purchase-plan"), planId: key }),
      z.object({ kind: z.literal("supplier-inquiry"), inquiry: z.enum(["return", "exchange", "refund", "credit"]).optional(), quantity: amount.positive().optional() }),
    ]).optional(),
    risks: z.array(z.string()).max(20).optional(), baselineLoss: amount.optional(),
    alternatives: z.array(z.object({ label: key, contribution: z.number().finite(), reason: z.string() })).max(20).optional(),
    estimated: z.object({ revenue: amount.optional(), contribution: z.number().finite().optional(), recovered: amount.optional(), purchaseCost: amount.optional(),
      wasteAvoided: amount.optional(), expenses: amount.optional() }).optional(),
  }).optional(),
  options: z.array(z.object({
    strategy: z.enum(recoveryStrategies),
    status: z.enum(["verified", "owner-review", "awaiting-supplier", "external-condition", "unavailable"]),
    evidence: z.string().min(1), risk: z.string().optional(),
  })).max(recoveryStrategies.length),
}).refine((item) => item.exposed <= item.available, { message: "Exposure exceeds evaluated stock." });
export type RecoveryCase = z.infer<typeof recoveryCase>;

export function calculatedExpiryReview(record: RecoveryCase, cost?: number, price?: number, maximumStock?: number): RecoveryCase["recommendation"] {
  const basis = { id: record.batchId ?? record.productId, version: "sample", source: "analytics" as const };
  if (record.condition === "expired" || record.condition === "unsafe") return {
    ...basis, status: "review", title: "Stock write-off", reason: "Use the inventory record to confirm disposal for this batch.",
    baselineLoss: cost === undefined ? undefined : Math.round(record.available * cost * 100) / 100,
  };
  if (!record.exposed && record.condition === "sellable" && maximumStock !== undefined && record.available > maximumStock) {
    return { ...basis, status: "review", title: "Adjust replenishment",
      reason: "Available stock is above its configured maximum. Review open orders before committing to more stock." };
  }
  if (!record.exposed || record.forecastSellThrough === undefined || price === undefined || cost === undefined) return;
  const sold = Math.min(record.available, record.forecastSellThrough);
  const inputs = { stock: record.available, exposed: record.exposed, cost, quantity: sold, price, cash: 0, credit: 0, retainedValue: 0, transport: 0, expense: 0, minorUnits: 2 };
  const baseline = recoveryScenario({ ...inputs, strategy: "regular" });
  const fefo = recoveryScenario({ ...inputs, strategy: "fefo" });
  const clearance = recoveryScenario({ ...inputs, strategy: "bulk", price: Math.round(price * 0.9 * 100) / 100 });
  if (!baseline || !fefo || !clearance) return;
  return { ...basis, status: sold ? "review" : "insufficient",
    title: sold ? "Prioritize earliest expiry (FEFO)" : "Sales forecast does not support a sale plan",
    reason: sold ? "Use existing demand at the regular price first. The discount comparison assumes the same sales volume." : "Check verified supplier terms or other confirmed recovery options before choosing a plan.",
    baselineLoss: baseline.residualLoss, estimated: fefo,
    alternatives: [
      { label: "Maintain current price", contribution: baseline.contribution, reason: "Same estimated sales at the regular price." },
      { label: "Clearance or limited-time discount", contribution: clearance.contribution, reason: "Illustrative 10% discount with unchanged estimated sales." },
    ],
  };
}

export const supplierRecoveryKinds = ["return", "exchange", "refund", "credit"] as const;
export type SupplierRecoveryKind = (typeof supplierRecoveryKinds)[number];
export const recoveryLabels: Record<RecoveryStrategy, string> = {
  regular: "Maintain current price", fefo: "Prioritize earliest expiry (FEFO)", bulk: "B2B bulk sale",
  return: "Supplier return", exchange: "Supplier exchange", refund: "Supplier refund", credit: "Supplier credit",
  transfer: "Stock transfer", replenishment: "Adjust replenishment", donation: "Eligible donation", "write-off": "Stock write-off",
};

export function supplierWindowClosed(deadline?: string) {
  return !!deadline && Date.now() > Date.parse(deadline);
}

export function strategyOptions(record?: RecoveryCase) {
  const unsafe = record?.condition === "expired" || record?.condition === "unsafe";
  const claimClosed = supplierWindowClosed(record?.returnRequestBy);
  return (unsafe ? ["write-off"] as const : recoveryStrategies).map((strategy) => {
    if (claimClosed && supplierRecoveryKinds.some((kind) => kind === strategy)) {
      return { strategy, status: "unavailable" as const, evidence: "The recorded supplier return window has closed." };
    }
    if (strategy === "transfer" && record?.locationCount === 1) return { strategy, status: "unavailable" as const, evidence: "This workspace has one stock location." };
    if (strategy === "donation" && record?.foodDonationEligible === false) return { strategy, status: "unavailable" as const, evidence: "This item is ineligible for food donation." };
    const evidence = record?.options.find((item) => item.strategy === strategy);
    if (evidence) return evidence;
    switch (strategy) {
      case "regular": case "fefo":
        if (strategy === "fefo" && record?.exposed && record.forecastSellThrough !== undefined && record.forecastSellThrough >= record.exposed) {
          return { strategy, status: "owner-review" as const, evidence: "The current sales estimate covers exposed stock at regular price. Prioritize the earliest expiring units." };
        }
        return { strategy, status: "owner-review" as const, evidence: "Confirm sellable condition and expected sales before the expiry date." };
      case "return": case "exchange": case "refund": case "credit":
        return { strategy, status: "external-condition" as const, evidence: "Supplier policy or a recorded response is required." };
      case "transfer":
        return { strategy, status: "external-condition" as const, evidence: "Verify destination demand, transfer timing and handling cost." };
      case "bulk":
        return { strategy, status: "external-condition" as const, evidence: "Confirm a buyer, sale quantity and safe delivery timing." };
      case "replenishment":
        return { strategy, status: "owner-review" as const, evidence: "Review inbound stock, demand and adjustable orders before changing the plan." };
      case "donation":
        return { strategy, status: "external-condition" as const, evidence: "Confirm safe condition, storage and recipient eligibility." };
      default:
        return { strategy, status: "owner-review" as const, evidence: "Confirm the affected batch, quantity and authorized disposal procedure." };
    }
  });
}

export interface RecoveryAssumptions {
  strategy: RecoveryStrategy;
  stock: number;
  exposed: number;
  cost: number;
  quantity: number;
  price: number;
  cash: number;
  credit: number;
  retainedValue: number;
  transport: number;
  expense: number;
  minorUnits: number;
}

function salesBreakEven(stock: number, exposure: number, price: number, cost: number, expenses: number, cents: (value: number) => number) {
  const contribution = (steps: number) => {
    const quantity = steps / 1000;
    return cents(quantity * price) - cents(quantity * cost) - cents(Math.max(0, exposure - quantity) * cost) - expenses;
  };
  if (contribution(0) >= 0) return 0;
  let low = 1;
  let high = Math.floor((price >= cost ? stock : Math.min(stock, exposure)) * 1000 + 1e-7);
  if (high < 1 || contribution(high) < 0) return undefined;
  while (low < high) {
    const mid = Math.floor((high + low) / 2);
    if (contribution(mid) >= 0) high = mid;
    else low = mid + 1;
  }
  return low / 1000;
}

export function recoveryScenario(s: RecoveryAssumptions) {
  const { strategy, stock, exposed, quantity, minorUnits } = s;
  if (!Number.isInteger(minorUnits) || minorUnits < 0 || minorUnits > 4 || exposed > stock || quantity > stock ||
    Object.entries(s).some(([name, value]) => name !== "strategy" && (typeof value !== "number" || !Number.isFinite(value) || value < 0 || value > 1e6))) return;
  if ([stock, exposed, quantity].some((value) => Math.abs(value * 1000 - Math.round(value * 1000)) > 1e-6)) return;
  if (strategy === "replenishment" && quantity !== 0) return;
  if (quantity === 0 && (s.cash || s.credit || s.retainedValue)) return;
  const scale = 10 ** minorUnits;
  const cents = (amount: number) => Math.round((amount + Number.EPSILON * Math.max(1, amount)) * scale);
  const selling = strategy === "regular" || strategy === "fefo" || strategy === "bulk";
  const revenue = selling ? cents(quantity * s.price) : 0;
  const cash = strategy === "return" || strategy === "refund" ? cents(s.cash) : 0;
  const credit = strategy === "return" || strategy === "credit" ? cents(s.credit) : 0;
  const assignedCost = cents(quantity * s.cost);
  const retained = strategy === "exchange" || strategy === "transfer" ? cents(s.retainedValue) : 0;
  if (!Number.isSafeInteger(revenue + cash + credit + retained + cents(stock * s.cost))) return;
  const expenses = cents(s.transport) + cents(s.expense);
  const remaining = Math.max(0, Math.round((stock - quantity) * 1000) / 1000);
  const wasteAvoided = strategy === "write-off" || strategy === "replenishment" ? 0 : Math.min(quantity, exposed);
  const remainingExposure = Math.max(0, Math.round((exposed - Math.min(quantity, exposed)) * 1000) / 1000);
  const residualLoss = cents(remainingExposure * s.cost);
  const costOfGoods = selling ? assignedCost : 0;
  const writeOff = strategy === "write-off" ? assignedCost : 0;
  const recovered = Math.min(assignedCost, revenue + cash + credit + retained);
  const profit = selling ? revenue - costOfGoods : undefined;
  // Every handled unit consumes its original carrying cost once. Residual exposure covers only units left.
  const contribution = revenue + cash + credit + retained - assignedCost - residualLoss - expenses;
  const assessed = cents(stock * s.cost);
  const breakEven = selling ? salesBreakEven(stock, exposed, s.price, s.cost, expenses, cents) : undefined;
  return { revenue: revenue / scale, cash: cash / scale, credit: credit / scale, retained: retained / scale,
    costOfGoods: costOfGoods / scale, profit: profit === undefined ? undefined : profit / scale,
    margin: revenue && profit !== undefined ? profit / revenue : undefined,
    writeOff: writeOff / scale, residualLoss: residualLoss / scale, expenses: expenses / scale,
    recovered: recovered / scale, recoveryRate: assessed ? recovered / assessed : undefined,
    remaining, wasteAvoided, contribution: contribution / scale, breakEven };
}
