import { useLanguage } from "./i18n";
import { ProductThumb } from "./product-identity";
import { Empty, Glyph, Tag } from "./view";

export type CatalogView = "grid" | "list";
type CatalogItem = {
  id: string; name: string; brand: string; category: string; sku: string; packaging?: string;
  price: string; image?: string; count?: number; active: boolean; provenance?: string;
};

export function CatalogViewControl({ value, change }: { value: CatalogView; change: (value: CatalogView) => void }) {
  const { t } = useLanguage();
  return <div className="rp-catalog-control" role="group" aria-label={t("Catalog layout")}>
    <button type="button" aria-pressed={value === "grid"} onClick={() => change("grid")}><Glyph name="dashboard" size={16} /> {" " + t("Grid")}</button>
    <button type="button" aria-pressed={value === "list"} onClick={() => change("list")}><Glyph name="receipt" size={16} /> {" " + t("List")}</button>
  </div>;
}

export function CatalogGallery({ items }: { items: CatalogItem[] }) {
  const { t } = useLanguage();
  if (!items.length) return <Empty title={t("No matching products")} description={t("Change the search or filters to see more catalog entries.")} />;
  return <ul className="rp-catalog-grid">
    {items.map((item) => <li key={item.id}>
      <a className="rp-catalog-card" href={`#products/${encodeURIComponent(item.id)}`}>
        <div className="rp-packshot"><ProductThumb name={item.name} src={item.image} large lazy />{!item.active && <Tag>{t("Archived")}</Tag>}</div>
        <div className="rp-catalog-copy">
          <p>{[item.brand, item.category].filter(Boolean).join(" · ")}</p>
          <strong>{item.name}</strong>
          <small>{item.count && item.count > 1 ? t("{0} variants", [item.count]) : [item.packaging, item.sku].filter(Boolean).join(" · ")}</small>
          <div><b>{item.count && item.count > 1 ? t("View variant prices") : item.price}</b>{item.provenance && <span>{item.provenance}</span>}</div>
        </div>
      </a>
    </li>)}
  </ul>;
}
