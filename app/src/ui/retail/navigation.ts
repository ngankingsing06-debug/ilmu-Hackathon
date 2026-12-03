import type { Section } from "../../retail/contracts";

export type WorkspaceSection = Exclude<Section, "pos">;
export const mobileWorkspaceQuery = "(max-width: 800px), (max-width: 1024px) and (max-height: 500px) and (orientation: landscape)";

export const pages: Record<WorkspaceSection, { label: string; icon: string }> = {
  dashboard: { label: "Overview", icon: "dashboard" },
  products: { label: "Product catalog", icon: "box" },
  inventory: { label: "Inventory", icon: "inventory" },
  sales: { label: "Sales", icon: "receipt" },
  insights: { label: "Trading insights", icon: "trend" },
  promotions: { label: "Stock actions", icon: "tag" },
  purchasing: { label: "Purchasing", icon: "cart" },
  suppliers: { label: "Suppliers", icon: "truck" },
  orders: { label: "Purchase orders", icon: "clipboard" },
  reports: { label: "Reports", icon: "chart" },
  settings: { label: "Settings", icon: "settings" },
};

export const groups: { label: string; items: WorkspaceSection[] }[] = [
  { label: "Trading", items: ["dashboard", "sales", "insights"] },
  { label: "Stockroom", items: ["products", "inventory"] },
  { label: "Buying", items: ["purchasing", "orders", "suppliers"] },
  { label: "Business", items: ["reports", "settings"] },
];

export function workflowFor(section: WorkspaceSection) {
  if (section === "promotions") return "Stockroom";
  return groups.find(({ items }) => items.includes(section))?.label;
}

export function sectionFrom(hash: string): { section?: WorkspaceSection; tab?: string } {
  const [page, tab] = hash.replace(/^#\/?/, "").split("/");
  if (page === "pos") return { section: "sales", tab: "integration" };
  if (page === "optimization") return sectionFrom(`#promotions${tab ? `/${tab}` : ""}`);
  if (!page) return {};
  if (!Object.hasOwn(pages, page)) return {};
  try { return { section: page as WorkspaceSection, tab: tab ? decodeURIComponent(tab) : undefined }; }
  catch { return { section: page as WorkspaceSection }; }
}

export function hashRecord(section: WorkspaceSection, record?: string) {
  return `#${section === "promotions" ? "optimization" : section}${record ? `/${encodeURIComponent(record)}` : ""}`;
}

export function optimizationHref(productId?: string, batchId?: string, marketing = false, companionId?: string) {
  const query = new URLSearchParams();
  if (productId) query.set("product", productId);
  if (batchId) query.set("batch", batchId);
  if (marketing) query.set("view", "marketing");
  if (marketing && companionId) query.set("companion", companionId);
  return hashRecord("promotions", batchId || marketing ? `case?${query}` : productId);
}

export function optimizationLocation(tab?: string) {
  if (!tab?.startsWith("case?")) return { productId: tab, batchId: undefined, marketing: false, companionId: undefined };
  const params = new URLSearchParams(tab.slice(5));
  return { productId: params.get("product") ?? undefined, batchId: params.get("batch") ?? undefined, marketing: params.get("view") === "marketing", companionId: params.get("companion") ?? undefined };
}

export function insightHref(view: "forecast" | "basket" | "risk", productId: string) {
  return hashRecord("insights", `${view}?${new URLSearchParams({ product: productId })}`);
}

export function insightLocation(tab?: string) {
  const [view, query] = (tab ?? "").split("?", 2);
  return { view, productId: new URLSearchParams(query).get("product") ?? undefined };
}
