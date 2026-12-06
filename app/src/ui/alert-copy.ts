import type { Alerts } from "../packages/screens/index";
import { explain, localeTags, translate, type Locale } from "./locale";

export const inventoryChanged = "stockvia:inventory-changed";

const labels: Record<Alerts["kind"], [string, string]> = {
  out: ["Out of stock", "Review replenishment"], low: ["Low stock", "Review replenishment"],
  expiry: ["Near expiry", "Review product stock"], expired: ["Expired", "Review product stock"],
  overstock: ["Overstock", "Review product stock"], slow: ["Slow-moving product", "Review sales evidence"],
  bundle: ["Bundle promotion", "Review sales evidence"], return: ["Supplier return", "Review return"],
  draft: ["Purchase draft", "Review purchase draft"], order: ["Order status", "Track order"],
  sync: ["POS import alert", "Review import"],
};

export function alertKey(alert: Alerts) {
  const batch = ["expiry", "expired", "draft", "order"].includes(alert.kind) ? alert.extra : null;
  return JSON.stringify([alert.kind, alert.id, alert.subject, alert.related, batch]);
}

export function alertCopy(alert: Alerts, locale: Locale) {
  const t = (text: string) => translate(locale, text);
  const percent = new Intl.NumberFormat(localeTags[locale], { style: "percent", maximumFractionDigits: 1 });
  const [label, action] = labels[alert.kind];
  const details = {
    out: () => t("No sellable packs remain. Review replenishment."),
    low: () => `${t("Sellable packs / safety stock")} · ${alert.value} / ${alert.extra}. ${t("Review replenishment before the shelf runs empty.")}`,
    expiry: () => `${alert.extra} · ${t("Packs affected")} ${alert.value}. ${t("Sell the earliest-expiring eligible batch first.")} ${t("Consider a time-limited promotion while the batch is still sellable.")}`,
    expired: () => `${alert.extra} · ${t("Packs affected")} ${alert.value}. ${t("Remove expired packs from sale and review waste handling.")}`,
    overstock: () => `${t("Sellable")} ${alert.value} · ${t("Demand forecast")} ${alert.extra}. ${t("Stock exceeds 14 forecast sales days plus safety stock. Review the next purchase before adding more.")}`,
    slow: () => `${percent.format(alert.value ?? 0)} · ${t("Sales declined versus the previous four weeks. Consider a promotion.")}`,
    bundle: () => `${t("Share of receipts containing both products")} · ${percent.format(alert.value ?? 0)}. ${t("Review the pair before offering a bundle.")}`,
    return: () => `${t("Packs affected")} ${alert.value}. ${t("The supplier claim window is open. Review the existing return draft.")}`,
    draft: () => `${alert.extra} · ${t("Review quantities and approve the existing purchase draft.")}`,
    order: () => `${t(alert.related ?? "")} · ${alert.extra}`,
    sync: () => alert.extra ? explain(locale, alert.extra) : "",
  };
  return { label: t(label), action: t(action), title: `${t(alert.subject)}${(alert.kind === "bundle" || alert.kind === "return") && alert.related ? ` · ${alert.related}` : ""}`, detail: details[alert.kind](),
    summary: ({
      out: () => t("No sellable packs"),
      low: () => `${t("Sellable packs / safety stock")} ${alert.value} / ${alert.extra}`,
      expiry: () => `${alert.value} · ${t("Expiry")} ${alert.extra} · ${t("Prioritise eligible stock")}`,
      expired: () => `${alert.value} · ${alert.extra} · ${t("Remove from sale")}`,
      overstock: () => `${t("Sellable")} ${alert.value} · ${t("Daily forecast")} ${alert.extra}`,
      slow: () => `${t("Sales decline")} ${percent.format(alert.value ?? 0)} · ${t("Consider promotion")}`,
      bundle: () => `${t("Purchased together")} ${percent.format(alert.value ?? 0)} · ${t("Consider bundle")}`,
      return: () => `${t("Packs affected")} ${alert.value}`,
      draft: () => alert.extra ?? "",
      order: () => details.order(),
      sync: () => "",
    } satisfies Record<Alerts["kind"], () => string>)[alert.kind]() };
}
