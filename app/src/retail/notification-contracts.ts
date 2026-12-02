import { z } from "zod";

const key = z.string().min(1).max(180);
const note = z.string().min(1).max(2000);
export const notificationTarget = z.discriminatedUnion("kind", [
  z.object({ kind: z.enum(["replenishment", "optimization"]), productId: key, batchId: key.optional() }),
  z.object({ kind: z.enum(["order", "plan", "supplier", "batch"]), id: key }),
  z.object({ kind: z.literal("integration") }),
]);
export const retailNotice = z.object({
  id: key, version: key, alertVersion: z.number().int().nonnegative(),
  category: z.enum(["inventory", "purchasing", "supplier", "payment", "delivery", "integration"]),
  severity: z.enum(["critical", "warning", "info"]),
  status: z.enum(["pending", "action-required", "in-progress", "resolved"]),
  title: note, reason: note, impact: note.optional(), recommendation: note.optional(),
  createdAt: z.iso.datetime({ offset: true }), read: z.boolean(), dismissed: z.boolean(),
  product: z.object({ name: key, sku: key, packaging: key.optional(), batch: key.optional() }).optional(),
  lossExposure: z.number().finite().nonnegative().optional(),
  target: notificationTarget.optional(),
});
export const noticePreferences = z.object({ popups: z.enum(["important", "critical", "off"]) });
export const notificationFeed = z.object({
  items: z.array(retailNotice).max(100), unreadCount: z.number().int().nonnegative(),
  nextCursor: key.nullable(),
});

export type RetailNotice = z.infer<typeof retailNotice>;
export type NoticePreferences = z.infer<typeof noticePreferences>;
