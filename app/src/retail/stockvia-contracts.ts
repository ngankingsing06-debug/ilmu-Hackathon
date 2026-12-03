import { z } from "zod";

const text = z.string().min(1);
const day = z.iso.date();
const money = z.number().finite().nonnegative();
const quantity = z.number().finite().nonnegative();
const timestamp = z.iso.datetime({ offset: true });
export const photoUrl = z.union([z.url({ protocol: /^https$/ }), z.string().regex(/^\/(?!\/)[\w./-]+$/)]).optional().catch(undefined);

export const catalogMetadata = {
  familyId: text.optional(),
  familyName: text.optional(),
  variantCount: z.number().int().positive().optional(),
  packaging: text.optional(),
  source: z.enum(["business-database", "stockvia"]).optional(),
  syncState: z.enum(["synced", "pending", "conflict"]).optional(),
  editable: z.boolean().optional(),
};

export const analysisSource = z.enum(["analytics", "ai"]).optional().catch(undefined);
export const executionEvent = z.object({
  id: text, label: text, at: timestamp, description: z.string().optional(),
  state: z.enum(["completed", "pending", "failed", "cancelled"]),
  reference: text.optional(),
});
export const conversationMessage = z.object({
  id: text, at: timestamp, participant: text, text, quoteId: text.optional(),
  languageTag: text.optional(), translation: z.object({ languageTag: text, text }).optional(),
  state: z.enum(["draft", "sent", "received", "failed"]),
});
export const connector = z.object({
  id: text, kind: z.enum(["pos", "database", "supplier-communication", "payment", "logistics"]),
  name: text, status: z.enum(["connected", "not-connected", "syncing", "error"]),
  access: z.enum(["read", "read-write", "none"]),
  lastSuccessfulSync: timestamp.nullable(), error: z.string().optional(),
});
export const integrationInfo = z.object({
  connections: z.array(connector).max(30),
  stockSource: z.enum(["business-database", "stockvia"]).optional(),
  automation: z.object({
    state: z.enum(["disabled", "active", "paused"]), scopes: z.array(text).max(30),
    spendingLimit: money.optional(), ownerApprovalRequired: z.boolean(),
  }).optional(),
});
export const syncRun = z.object({
  id: text, kind: z.enum(["csv", "pos", "database"]), state: z.enum(["queued", "running", "complete", "failed"]),
  startedAt: timestamp, finishedAt: timestamp.nullable(), imported: z.number().int().nonnegative().optional(),
  duplicates: z.number().int().nonnegative().optional(), unmapped: z.number().int().nonnegative().optional(),
  detail: z.string().optional(),
  diagnostics: z.object({
    skipped: z.number().int().nonnegative().optional(), changed: z.number().int().nonnegative().optional(),
    coverage: z.object({ from: day, to: day }).refine(({ from, to }) => from <= to).optional(),
    issues: z.array(z.object({ row: z.number().int().positive().optional(), item: text.optional(), reason: text })).max(100).optional(),
  }).optional().catch(undefined),
});

export const tradingSignalDetails = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("sell-out"), soldOutAt: timestamp, durationMinutes: quantity.optional(),
    historicalDemand: quantity.optional(), unmetDemand: quantity.optional(), estimatedLostRevenue: money.optional(), unit: text.optional() }),
  z.object({ kind: z.literal("substitution"), substituteName: text, substituteSku: text.optional(),
    matchedDays: z.number().int().positive().optional(), salesRateRatio: quantity.optional() }),
  z.object({ kind: z.literal("decline"), recentUnits: quantity, previousUnits: quantity, windowDays: z.number().int().positive(),
    supplyLimited: z.boolean().optional(), unit: text.optional() }),
]).optional().catch(undefined);

export const supplierClaimProjection = z.object({
  id: text, productName: text, batchCode: text.optional(), quantity, unit: text, reason: text,
  requestBy: day.optional(), terms: text.optional(),
  status: z.enum(["draft", "requested", "confirmed", "returned", "replacement-received", "refund-recorded", "credit-recorded", "refused"]),
  evidence: text.optional(), returnedQuantity: quantity.optional(), replacementQuantity: quantity.optional(),
  actualRefund: money.optional(), actualCredit: money.optional(),
});

export const movementDetails = z.object({
  batchCode: text.optional(), actor: text.optional(), occurredAt: timestamp.optional(), actualLoss: money.optional(),
  evidence: text.optional(), correctionReference: text.optional(),
}).optional().catch(undefined);
export const productMapping = z.object({
  id: text, version: text, externalCode: text, externalName: text, productId: text.nullable(), productName: text.nullable(),
});
export const salesBreakdown = z.object({
  id: text, label: text, sku: text.optional(), brand: text.optional(), packaging: text.optional(),
  imageUrl: photoUrl, quantity, unit: text.optional(), revenue: money,
});
export const promotionCandidate = z.object({
  id: text, productId: text, productName: text, sku: text, imageUrl: photoUrl, strategy: text,
  rationale: text, evidence: text, source: analysisSource, sellableUntil: day.optional(),
});
export const purchasePlan = z.object({
  id: text, version: text, status: z.enum(["review", "approved", "blocked", "analyzing", "awaiting-supplier", "executing", "completed", "failed", "stale"]), guidance: text,
  lines: z.array(z.object({
    id: text, productId: text, productName: text, sku: text, brand: text.optional(), packaging: text.optional(), imageUrl: photoUrl,
    quantity, unit: text, available: quantity.optional(), incoming: quantity.optional(), safetyStock: quantity.optional(), demand: quantity.optional(),
    stockoutOn: day.nullable().optional(), supplier: text.optional(), quoteId: text.optional(), quoteVersion: text.optional(),
    quoteState: z.enum(["confirmed", "awaiting-reply", "expired"]).optional(), quoteExpiresOn: day.optional(),
    total: money.optional(), reason: text,
  })).max(100),
  subtotal: money.optional(), delivery: money.optional(), discount: money.optional(), total: money.optional(),
  estimatedSavings: money.optional(), expectedOn: day.optional(), transport: text.optional(),
  paymentArrangement: text.optional(), risks: z.array(text).max(30),
});
export const productPhotoCandidate = z.object({
  id: text, url: z.url({ protocol: /^https$/ }), sourceUrl: z.url({ protocol: /^https$/ }), title: text,
  brand: text, packaging: text, license: text, barcode: text.optional(),
  licensePermitsUse: z.boolean().optional(),
  width: z.number().int().positive().optional(), height: z.number().int().positive().optional(),
});
