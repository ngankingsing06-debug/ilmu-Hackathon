import type { RetailNotice } from "../notification-contracts";
import { inventoryRisks } from "./analytics";
import { DEMO_TODAY, shiftDate, type DemoState, type Role } from "./model";

function draft(id: string, fields: Pick<RetailNotice, "category" | "severity" | "title" | "reason" | "target">): RetailNotice {
  return { id, version: "1", alertVersion: 1, createdAt: `${DEMO_TODAY}T08:00:00+08:00`,
    status: "action-required", read: false, dismissed: false, ...fields };
}

export function sampleNotices(state: DemoState, role: Role, t: (key: string, args?: readonly unknown[]) => string): RetailNotice[] {
  const inventory = inventoryRisks(state, t).flatMap((risk) => {
    if (risk.type === "Expired" || risk.type === "Expiring soon") return [];
    const product = risk.product;
    const replenish = ["Out of stock", "Stockout forecast", "Low stock"].includes(risk.type);
    if (role !== "Owner" && !replenish) return [];
    return [{
      ...draft(`${replenish ? "supply" : risk.type}:${product.id}`, {
        category: "inventory", severity: risk.type === "Out of stock" ? "critical" : "warning",
        title: risk.type, reason: risk.reason,
        target: role !== "Owner" ? undefined : replenish ? { kind: "plan", id: `sample-recommendation:${product.id}` } : { kind: "optimization", productId: product.id },
      }),
      product: { name: product.name, sku: product.sku, packaging: product.packaging }, recommendation: risk.action,
    }];
  });
  const expiry = state.batches.flatMap((batch) => {
    const product = state.products.find(({ id, active }) => active && id === batch.productId);
    if (!product || !batch.expiry || batch.quantity <= 0 || batch.expiry > shiftDate(DEMO_TODAY, 7)) return [];
    const expired = batch.expiry < DEMO_TODAY;
    return [{
      ...draft(`expiry:${batch.id}`, {
        category: "inventory", severity: expired ? "critical" : "warning", title: expired ? "Expired" : "Expiring soon",
        reason: t("Batch {0} expires on {1}.", [batch.code, batch.expiry]),
        target: expired || role !== "Owner" ? { kind: "batch", id: batch.id } : { kind: "optimization", productId: product.id, batchId: batch.id },
      }),
      product: { name: product.name, sku: product.sku, packaging: product.packaging, batch: batch.code },
      recommendation: expired ? "Record a write-off for the expired batch." : "Review recommendation",
      ...(role === "Owner" ? { lossExposure: Math.round(batch.quantity * product.cost * 100) / 100 } : {}),
    }];
  });
  const orders = role === "Owner" ? state.orders.filter(({ status }) => status === "Pending Confirmation").map((order) =>
    draft(`order:${order.id}`, { category: "purchasing", severity: "warning", title: "Owner approval", reason: t("Purchase order {0} is waiting for review.", [order.id]), target: { kind: "order", id: order.id } })) : [];
  return [...inventory, ...expiry, ...orders];
}

export function reconcileSampleNotices(previous: RetailNotice[], current: RetailNotice[]): RetailNotice[] {
  const oldById = new Map(previous.map((item) => [item.id, item]));
  const nextIds = new Set(current.map((item) => item.id));
  return [
    ...current.map((item) => {
      const old = oldById.get(item.id);
      if (!old) return item;
      const escalate = old.status === "resolved" || (old.severity !== "critical" && item.severity === "critical");
      return { ...item, alertVersion: old.alertVersion + Number(escalate), read: !escalate && old.read, dismissed: !escalate && old.dismissed };
    }),
    ...previous.filter(({ id }) => !nextIds.has(id)).map((item) => ({ ...item, status: "resolved" as const })),
  ];
}
