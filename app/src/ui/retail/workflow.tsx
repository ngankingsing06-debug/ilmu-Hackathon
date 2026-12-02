import { useLanguage } from "./i18n";
import { optimizationHref } from "./navigation";
import { Glyph } from "./view";

export const inventoryViews = [
  { id: "stock", label: "Stock levels", detail: "Availability and inbound stock", icon: "inventory" },
  { id: "batches", label: "Batches & expiry", detail: "Lot quantities and shelf life", icon: "calendar" },
  { id: "movements", label: "Movement history", detail: "Receipts, sales and adjustments", icon: "receipt" },
] as const;

export type InventoryView = (typeof inventoryViews)[number]["id"];

export function InventoryViews({ active, onChange, showActions = false }: { active: InventoryView | "actions"; onChange?: (view: InventoryView) => void; showActions?: boolean }) {
  const { t } = useLanguage();
  return <nav className="rp-tabs rp-inventory-views" aria-label={t("Inventory views")}>
    {inventoryViews.map(({ id, label, icon }) => <a key={id} aria-current={active === id ? "page" : undefined}
      href={id === "stock" ? "#inventory" : `#inventory/${id}`} onClick={onChange && ((event) => {
        if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
        event.preventDefault();
        onChange(id);
      })}><span className="rp-inventory-view-icon"><Glyph name={icon} size={17} /></span><span>{t(label)}</span></a>)}
    {showActions && <a className="rp-inventory-actions-tab" href={optimizationHref()} aria-current={active === "actions" ? "page" : undefined}>
      <Glyph name="sparkle" size={17} />{t("Stock actions")}
    </a>}
  </nav>;
}

type InsightLink = { href: string; label: string; icon?: string };

export const inventoryDecisionLinks = {
  risk: { href: "#insights/risk", label: "Stock risks", icon: "alert" },
  replenish: { href: "#purchasing", label: "Replenishment", icon: "cart" },
};

export function InventoryDecisionLinks({ items, review = false }: { items: readonly InsightLink[]; review?: boolean }) {
  const { t } = useLanguage();
  if (!review && !items.length) return null;
  return <nav className="rp-mobile-only rp-inventory-decisions" aria-label={t("Related analysis")}>
    {review && <a className="rp-btn rp-primary" href={optimizationHref()}>
      <Glyph name="sparkle" size={17} /><span>{t("Review stock actions")}</span><Glyph name="arrow" size={16} />
    </a>}
    {items.map(({ href, label, icon }) => <a className="rp-inventory-decision" href={href} key={href}>
      <Glyph name={icon ?? "trend"} size={16} /><span>{t(label)}</span><Glyph name="chevron" size={14} />
    </a>)}
  </nav>;
}

export function InventoryNavigation({ active, onChange, showActions, hasBrief, decisions }: {
  active: InventoryView; onChange: (view: InventoryView) => void; showActions: boolean; hasBrief: boolean; decisions: readonly InsightLink[];
}) {
  return <>
    {!hasBrief && <InventoryDecisionLinks items={decisions} review={showActions} />}
    <div className="rp-viewbar rp-inventory-viewbar">
      <InventoryViews active={active} onChange={onChange} showActions={showActions} />
      <InsightLinks items={decisions} className="rp-desktop-only" />
    </div>
  </>;
}

export function InsightLinks({ items, className = "" }: { items: readonly InsightLink[]; className?: string }) {
  const { t } = useLanguage();
  if (!items.length) return null;
  return <nav className={`rp-insight-links ${className}`} aria-label={t("Related analysis")}>
    {items.map(({ href, label, icon }) => <a href={href} key={href}><Glyph name={icon ?? "trend"} size={16} />{t(label)}<Glyph name="arrow" size={14} /></a>)}
  </nav>;
}
