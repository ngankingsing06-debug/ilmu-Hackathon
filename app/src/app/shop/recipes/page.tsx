import Link from "next/link";
import { translate } from "../../../ui/locale";
import { ShopFrame } from "../../../ui/shop/chrome";
import { batchUnitFor, FESTIVAL_NAMES, FESTIVAL_PICTURES, festivalDate, kitsByFestival } from "../../../ui/shop/festivals";
import { rm } from "../../../ui/shop/format";
import { productIcon } from "../../../ui/shop/shelves";
import { shopKitFront } from "../../store";
import { shopPage } from "../load";
import "../shop.css";
import "../v3.css";

export const dynamic = "force-dynamic";

/**
 * Recipes (pic/v3-customer/01, screen 2; ticket real-shop/15): the Festival Kits on offer, one chip per festival,
 * soonest first; each kit with its batch, how many items and its kit price against the items apart.
 */
export default async function RecipesPage({ searchParams }: { searchParams: Promise<{ f?: string | string[] }> }) {
  const { info, locale, cartCount, sample } = await shopPage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const groups = kitsByFestival(await (await shopKitFront())?.kits() ?? []);
  const asked = (await searchParams).f;
  const chosen = groups.find((g) => `${g.festival}-${g.day}` === asked) ?? groups[0];

  return (
    <ShopFrame locale={locale} info={info} cart={cartCount} active="home" sample={sample} back="/shop" title={t("Recipes")} subtitle={t("Each one as a kit, in whole packs")}>
      {!chosen && (
        <div className="shop-card">
          <p className="strong">{t("No recipe kits right now")}</p>
          <p className="shop-note">{t("The shop puts up kits before each festival. You can still buy every item on its own.")}</p>
          <Link href="/shop/browse" className="shop-btn">{t("Go to the shop")}</Link>
        </div>
      )}
      {groups.length > 1 && (
        <nav className="shop-chips" aria-label={t("Festivals")}>
          {groups.map((g) => (
            <Link key={`${g.festival}-${g.day}`} href={`/shop/recipes?f=${g.festival}-${g.day}`} aria-current={g === chosen ? "page" : undefined}>
              <span aria-hidden="true">{FESTIVAL_PICTURES[g.festival] ?? "🎉"}</span>
              {t(FESTIVAL_NAMES[g.festival] ?? g.festival)} · {festivalDate(g.day, locale)}
            </Link>
          ))}
        </nav>
      )}
      {chosen && groups.length === 1 && (
        <p className="strong">{FESTIVAL_PICTURES[chosen.festival] ?? "🎉"} {t(FESTIVAL_NAMES[chosen.festival] ?? chosen.festival)} · {festivalDate(chosen.day, locale)}</p>
      )}
      {chosen?.kits.map((kit) => (
        <Link key={kit.id} href={`/shop/kit/${kit.id}`} className="shop-card" style={{ textDecoration: "none", color: "inherit" }}>
          <span className="shop-item" style={{ padding: 0, minHeight: 0, border: 0, alignItems: "flex-start" }}>
            <span className="shop-ico" aria-hidden="true">{productIcon(kit.title, null)}</span>
            <span className="grow">
              <span className="nm">{t(kit.title)}</span>
              <span className="mt">{t("{n} {unit} · {items} items", { n: kit.batch, unit: t(batchUnitFor(kit.batch, kit.batchUnit)), items: kit.items.length })}</span>
            </span>
          </span>
          <span className="shop-row" style={{ alignItems: "center" }}>
            <span className="shop-price big">{rm(kit.price)}{kit.saving > 0 && <span className="shop-was">{rm(kit.total)}</span>}</span>
            <span className="shop-add" aria-hidden="true">›</span>
          </span>
        </Link>
      ))}
      {chosen && <p className="shop-note">{t("Ingredient lists only; the recipe's steps are on the page each kit links to.")}</p>}
    </ShopFrame>
  );
}
