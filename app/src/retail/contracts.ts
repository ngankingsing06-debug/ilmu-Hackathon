import { z } from "zod";
import { notificationFeed, noticePreferences, type NoticePreferences } from "./notification-contracts";
import { recoveryCase, type SupplierRecoveryKind } from "./stock-optimization";
import { analysisSource, catalogMetadata, conversationMessage, executionEvent, integrationInfo, movementDetails, productMapping, productPhotoCandidate, promotionCandidate, purchasePlan, salesBreakdown, supplierClaimProjection, syncRun, tradingSignalDetails } from "./stockvia-contracts";

const id = z.string().min(1).max(180);
const date = z.iso.date();
const amount = z.number().finite().nonnegative();
const qty = z.number().finite();
const version = z.string().min(1).max(160);
const name = z.string().min(1);
/** An https:// photo, or one served by this site (a root-relative path such as /sample-products/flour.webp). */
const imageUrl = z.union([z.url({ protocol: /^https$/ }), z.string().regex(/^\/(?!\/)[\w./-]+$/)]).optional();
const projectedImageUrl = imageUrl.catch(undefined);
const locale = z.string().refine((value) => {
  try { return Intl.getCanonicalLocales(value).length === 1; }
  catch { return false; }
});

export const sections = ["dashboard", "products", "inventory", "pos", "sales", "suppliers", "orders", "insights", "promotions", "purchasing", "reports", "settings"] as const;
export type Section = (typeof sections)[number];
export const orderStatuses = ["Draft", "Pending Confirmation", "Confirmed", "Ordered", "In Transit", "Partially Received", "Received", "Cancelled"] as const;
export const movementTypes = ["stock-in", "stock-out", "adjustment", "damaged", "expired", "sale", "receipt"] as const;

export const sessionSchema = z.object({
  workspace: z.object({ id, name, currency: z.string().regex(/^[A-Z]{3}$/), locale, businessDate: date, timeZone: name, logoUrl: projectedImageUrl, businessType: name.optional() }),
  user: z.object({ id, name, role: name }),
  sections: z.array(z.enum(sections)),
  actions: z.array(z.string()),
  csrfToken: z.string().min(1),
});
export type RetailSession = z.infer<typeof sessionSchema>;

const product = z.object({
  id, version, name, sku: name, barcode: z.string(), brand: z.string(), category: name, unit: name,
  sellingPrice: amount, costPrice: amount.optional(), available: amount, minimum: amount,
  active: z.boolean(), imageUrl: projectedImageUrl, ...catalogMetadata,
});
const inventory = z.object({
  productId: id, sku: name, productName: name, unit: name, available: amount, incoming: amount, value: amount.optional(),
  status: z.enum(["In stock", "Low stock", "Out of stock", "Overstock"]), nextExpiry: date.nullable(), imageUrl: projectedImageUrl,
  minimum: amount.optional(), packaging: name.optional(), brand: name.optional(), daysRemaining: amount.optional(),
});
const batch = z.object({ id, code: name, productId: id, productName: name, sku: name, quantity: amount, unit: name, expiresOn: date.nullable(), receivedOn: date, imageUrl: projectedImageUrl, brand: name.optional(), packaging: name.optional(), condition: z.enum(["sellable", "expired", "unsafe", "unknown"]).optional() });
const movement = z.object({ id, productName: name, sku: name, quantity: qty, unit: name, date, type: z.enum(movementTypes), note: z.string(), imageUrl: projectedImageUrl, details: movementDetails });
const supplier = z.object({ id, version, name, contact: z.string(), email: z.string(), phone: z.string(), active: z.boolean(),
  whatsapp: name.optional().catch(undefined),
});
const sale = z.object({ id, date, discount: amount, total: amount, channel: name, itemCount: z.number().int().nonnegative() });
const saleDetail = sale.extend({ lines: z.array(z.object({ id, productName: name, sku: name, quantity: amount, unit: name, unitPrice: amount, total: amount, imageUrl: projectedImageUrl, packaging: name.optional(), brand: name.optional() })) });
const order = z.object({ id, version, supplierId: id, supplierName: name, status: z.enum(orderStatuses), createdOn: date, expectedOn: date, total: amount.optional() });
const orderDetail = order.extend({
  lines: z.array(z.object({ id, productId: id, productName: name, sku: name, unit: name, ordered: amount, received: amount, unitCost: amount.optional() })),
  deliveryFee: amount.optional(), discount: amount.optional(), note: z.string().optional(),
  allowedActions: z.array(z.enum(["edit", "submit", "confirm", "order", "dispatch", "receive", "cancel", "return-to-draft"])),
  execution: z.array(executionEvent).max(80).optional(),
  claims: z.array(supplierClaimProjection).max(80).optional().catch(undefined),
  paymentStatus: name.optional(), paymentDueOn: date.nullable().optional().catch(undefined), paymentReference: name.optional(), shipmentStatus: name.optional(),
  shipmentReference: name.optional(), inventorySync: name.optional(), logisticsProvider: name.optional(),
  supplierConfirmation: name.optional(), statusSource: name.optional(), updatedAt: z.iso.datetime({ offset: true }).optional(), attention: name.optional(),
});
const user = z.object({ id, version, name, email: z.email(), role: name, roleId: id, active: z.boolean() });
const option = z.object({ id, label: name });
const trendPoint = z.object({ date, revenue: amount, transactions: z.number().int().nonnegative() });

function paged<S extends z.ZodType>(item: S) {
  return z.object({ items: z.array(item).max(100), nextCursor: z.string().min(1).nullable(), previousCursor: z.string().min(1).nullable(), total: z.number().int().nonnegative().optional() });
}

export const reads = {
  notifications: notificationFeed,
  notificationPreferences: noticePreferences,
  dashboard: z.object({
    salesToday: amount, salesChange: qty.nullable(), inventoryValue: amount.optional(), activeProducts: amount,
    openOrders: amount, lowStock: amount, chart: z.array(trendPoint).max(90), watchlist: z.array(inventory).max(25),
    priorities: z.array(z.object({ id, title: name, description: z.string(), section: z.enum(sections), source: analysisSource })).max(15),
    bestSellers: z.array(z.object({ productId: id, name, units: amount, unit: name, imageUrl: projectedImageUrl, brand: name.optional(), packaging: name.optional() })).max(25),
    activity: z.array(movement).max(25),
  }),
  products: paged(product),
  productVariants: paged(product),
  productPhotoCandidates: paged(productPhotoCandidate),
  product,
  inventory: paged(inventory),
  batches: paged(batch),
  movements: paged(movement),
  sales: paged(sale),
  sale: saleDetail,
  salesBreakdown: paged(salesBreakdown),
  salesOverview: z.object({ revenue: amount, transactions: z.number().int().nonnegative(), averageReceipt: amount.optional(), discounts: amount.optional(), trend: z.array(trendPoint).max(90) }),
  integrations: integrationInfo,
  syncRuns: paged(syncRun),
  productMappings: paged(productMapping),
  promotionCandidates: paged(promotionCandidate),
  stockRecovery: recoveryCase,
  stockRecoveryCases: paged(recoveryCase).extend({
    summary: z.object({
      pending: z.number().int().nonnegative(),
      urgent: z.number().int().nonnegative(),
      replenishment: z.number().int().nonnegative(),
      opportunities: z.number().int().nonnegative(),
    }).optional().catch(undefined),
  }),
  purchasePlans: paged(purchasePlan),
  purchasePlanPreview: purchasePlan,
  supplierConversations: paged(conversationMessage),
  auditEvents: paged(executionEvent),
  riskSummary: z.object({ outOfStock: amount, stockout: amount, expiring: amount, expired: amount, overstock: amount, slow: amount, lossExposure: amount.optional() }),
  suppliers: paged(supplier),
  supplier,
  orders: paged(order),
  order: orderDetail,
  users: paged(user),
  roles: z.array(option).max(100),
  productOptions: paged(option),
  supplierOptions: paged(option),
  forecast: paged(z.object({
    id, sku: name, productName: name, unit: name, horizonDays: z.number().int().positive(), observedUnits: amount, imageUrl: projectedImageUrl,
    productId: id.optional(), brand: name.optional(), packaging: name.optional(), available: amount.optional(), incoming: amount.optional(), safetyStock: amount.optional(), stockTarget: amount.optional(),
    result: z.discriminatedUnion("status", [
      z.object({ status: z.literal("ready"), demand: amount, low: amount, high: amount, stockoutOn: date.nullable(), rationale: name, generatedOn: date, source: analysisSource,
        historicalSeries: z.array(z.object({ date, units: amount })).max(90).optional(),
        forecastSeries: z.array(z.object({ date, units: amount, low: amount, high: amount }).refine((point) => point.low <= point.units && point.units <= point.high)).max(90).optional(),
      })
        .refine((result) => result.low <= result.demand && result.demand <= result.high),
      z.object({ status: z.enum(["insufficient-data", "unavailable"]), reason: name }),
    ]),
  })),
  basket: paged(z.object({ id, antecedent: z.array(name).min(1), consequent: name, support: z.number().min(0).max(1), confidence: z.number().min(0).max(1), lift: amount, transactions: amount, action: z.string().optional(),
    antecedentImageUrls: z.array(imageUrl.unwrap().nullable().catch(null)).optional().catch(undefined), consequentImageUrl: projectedImageUrl, source: analysisSource,
    antecedentDetails: z.array(z.object({ brand: name.optional(), packaging: name.optional() })).optional(),
    consequentBrand: name.optional(), consequentPackaging: name.optional(), consequentProductId: id.optional(), antecedentProductIds: z.array(id).optional(),
  })),
  tradingSignals: paged(z.object({
    id, productId: id, productName: name, sku: name.optional(), imageUrl: projectedImageUrl,
    kind: z.enum(["sell-out", "substitution", "decline"]), observedOn: date,
    evidence: name, action: name, source: analysisSource, details: tradingSignalDetails,
  })),
  risks: paged(z.object({ id, productId: id, productName: name, sku: name.optional(), batchId: id.optional(), risk: name, riskCode: z.enum(["supply", "expiry", "expired", "unsafe", "overstock", "slow", "other"]).optional(), severity: z.enum(["high", "medium", "low"]), expectedOn: date.nullable(), reason: name, action: name, imageUrl: projectedImageUrl, source: analysisSource, promotionEligible: z.boolean().optional(), exposure: amount.optional(), daysRemaining: amount.optional() })),
  replenishment: paged(z.object({ id, version, productId: id, productName: name, suggestedQuantity: amount, unit: name, reason: name, priority: z.enum(["urgent", "soon", "monitor"]), dueOn: date.nullable(), imageUrl: projectedImageUrl,
    available: amount.optional(), incoming: amount.optional(), demand: amount.optional(), safetyStock: amount.optional(), stockoutOn: date.nullable().optional(),
    usable: amount.optional().catch(undefined), expiryExcluded: amount.optional().catch(undefined) })),
  quotes: paged(z.object({ id, version, supplierId: id, supplierName: name, productId: id, productName: name, unitCost: amount, minimum: amount, packSize: amount, deliveryFee: amount, discount: amount, leadDays: z.number().int().nonnegative(), recordedOn: date, imageUrl: projectedImageUrl })),
  comparison: z.object({
    productId: id, requestedQuantity: amount, recommendedQuoteId: id.nullable(), rationale: z.string().nullable(),
    items: z.array(z.object({ quoteId: id, quoteVersion: version, supplierName: name, supplierId: id.optional(), quantity: amount, unitCost: amount, deliveryFee: amount, discount: amount, total: amount, arrivesOn: date, onTime: z.boolean(),
      minimum: amount.optional(), packSize: amount.optional(), isContract: z.boolean().optional().catch(undefined), quoteState: z.enum(["confirmed", "pending", "expired", "withdrawn"]).optional(),
      quoteExpiresOn: date.optional(), transport: name.optional(), risk: name.optional() })).max(100),
  }).refine((result) => result.recommendedQuoteId === null || result.items.some((item) => item.quoteId === result.recommendedQuoteId)),
  reports: z.object({
    metrics: z.array(z.object({ id, label: name, value: qty, unit: z.enum(["currency", "count", "ratio"]), basis: z.enum(["actual", "estimate"]).optional() })).max(20),
    rows: paged(z.object({ id, label: name, quantity: qty.nullable(), value: qty.nullable(), status: z.string().nullable(), basis: z.enum(["actual", "estimate"]).optional() })),
    trend: z.array(trendPoint).max(90),
    period: z.object({ from: date, to: date }).optional(),
    categoryRevenue: z.array(z.object({ category: name, revenue: amount })).max(50).optional(),
  }),
};

export type Resource = keyof typeof reads;
export type ReadResult<R extends Resource> = z.infer<(typeof reads)[R]>;
export interface ReadQuery {
  id?: string;
  q?: string;
  cursor?: string;
  limit?: number;
  status?: string;
  category?: string;
  brand?: string;
  familyId?: string;
  from?: string;
  to?: string;
  kind?: string;
  horizon?: number;
  productId?: string;
  batchId?: string;
  amounts?: string;
  version?: string;
  quantity?: number;
  days?: number;
}

export type ProductInput = Pick<z.infer<typeof product>, "name" | "sku" | "barcode" | "brand" | "category" | "unit" | "sellingPrice" | "costPrice" | "minimum" | "active" | "imageUrl" | "packaging">;
export type SupplierInput = Pick<z.infer<typeof supplier>, "name" | "contact" | "email" | "phone" | "active">;
export type QuoteInput = Pick<z.infer<typeof reads.quotes>["items"][number], "supplierId" | "productId" | "unitCost" | "minimum" | "packSize" | "deliveryFee" | "discount" | "leadDays">;
export type DraftOrderInput = { supplierId: string; expectedOn: string; lines: { productId: string; quantity: number; unitCost: number }[]; deliveryFee: number; discount: number; note: string };
type Revision = { id: string; version: string };
export interface Commands {
  saveProduct: ProductInput & Partial<Revision>;
  archiveProduct: Revision;
  adjustStock: { productId: string; type: "stock-in" | "stock-out" | "adjustment" | "damaged" | "expired"; quantity: number; note: string; batchId?: string; batchCode?: string; expiresOn?: string };
  completeSale: { lines: { productId: string; quantity: number }[]; discount: number };
  importSales: { csv: string; mode: "history-only" | "affect-inventory" };
  syncSales: { connectionId: string };
  saveProductMapping: Revision & { productId: string };
  approvePurchasePlan: Revision;
  approveRecoveryPlan: Revision;
  updateNotification: Revision & { action: "read" | "dismiss" };
  saveNotificationPreferences: NoticePreferences;
  saveSupplier: SupplierInput & Partial<Revision>;
  saveQuote: QuoteInput & Partial<Revision>;
  saveOrder: DraftOrderInput & Partial<Revision>;
  draftOrderFromQuote: { quoteId: string; quoteVersion: string; requestedQuantity: number; recommendationId?: string };
  transitionOrder: Revision & { action: "submit" | "confirm" | "order" | "dispatch" | "cancel" | "return-to-draft"; reason?: string };
  receiveOrder: Revision & { lines: { lineId: string; quantity: number; batchCode?: string; expiresOn?: string }[] };
  draftMessage: { kind: "rfq" | "negotiation"; productId: string; quantity: number; quoteId?: string }
    | { kind: SupplierRecoveryKind; productId: string; quantity: number; supplierId: string; batchId?: string };
  dismissRecommendation: Revision;
  saveUser: { name: string; email: string; roleId: string; active: boolean } & Partial<Revision>;
  signOut: Record<string, never>;
}

export type Command = keyof Commands;
export const commandResultSchema = z.object({ ok: z.literal(true), id: id.optional(), message: name.optional() });
export const draftMessageSchema = z.object({ text: name, sourceQuoteIds: z.array(id) });
export type CommandResult<C extends Command> = C extends "draftMessage" ? z.infer<typeof draftMessageSchema> : z.infer<typeof commandResultSchema>;
