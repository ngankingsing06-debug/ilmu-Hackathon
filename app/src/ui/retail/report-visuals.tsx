import { useLanguage } from "./i18n";
import { Empty } from "./view";

export function CategoryRevenue({ data, money }: { data: { category: string; revenue: number }[]; money: (value: number) => string }) {
  const { t } = useLanguage();
  if (!data.length) return <Empty title={t("No recorded category sales")} />;
  const max = Math.max(1, ...data.map(({ revenue }) => revenue));
  return <ul className="rp-category-chart" aria-label={t("Category revenue")}>
    {data.map(({ category, revenue }) => <li key={category}><span>{category}</span>
      <div className="rp-meter" aria-hidden="true"><i style={{ width: `${100 * revenue / max}%` }} /></div><strong>{money(revenue)}</strong>
    </li>)}
  </ul>;
}
