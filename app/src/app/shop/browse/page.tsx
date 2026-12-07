import Link from "next/link";
import { notFound } from "next/navigation";
import { translate } from "../../../ui/locale";
import { ShopFrame } from "../../../ui/shop/chrome";
import { ProductRows } from "../../../ui/shop/rows";
import { productIcon, shelfSide, shelvesOf, type Side } from "../../../ui/shop/shelves";
import { addToCart } from "../actions";
import { shopPage } from "../load";
import "../shop.css";
import "../v3.css";

export const dynamic = "force-dynamic";

/** Products without a category sit on this shelf (a shelf's link needs a name). */
const NO_SHELF = "-";

/**
 * The Shop tab (pic/v3-customer/02, screens 4 and 5; ticket real-shop/11). Without `shelf`: Ingredients | Bakeware &
 * tools, then that side's shelves (the shop's categories) with how many products each has. With `shelf`: that
 * shelf's products, the sizes of one product as one row, each with its band, price and "+".
 */
export default async function BrowsePage({ searchParams }: { searchParams: Promise<{ side?: string | string[]; shelf?: string | string[]; added?: string }> }) {
  const { front, info, locale, cartCount, sample } = await shopPage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const query = await searchParams;
  const { products } = await front.catalogue();
  const added = query.added && <p className="shop-card dashed" role="status">{t("Added to your cart.")} <Link className="shop-link" href="/shop/cart">{t("Go to the cart")}</Link></p>;

  const shelf = typeof query.shelf === "string" ? query.shelf.slice(0, 80) : "";
  if (shelf) {
    const items = products.filter((p) => (p.category || NO_SHELF) === shelf);
    if (!items.length) notFound();
    const name = shelf === NO_SHELF ? t("Other items") : shelf;
    return (
      <ShopFrame locale={locale} info={info} cart={cartCount} active="shop" sample={sample} back={`/shop/browse?side=${shelfSide(items[0]!.category)}`}
        title={name} subtitle={t(items.length === 1 ? "1 product" : "{n} products", { n: items.length })}>
        {added}
        <section className="shop-card list" aria-label={name}>
          <ProductRows products={items} locale={locale} back={`/shop/browse?shelf=${encodeURIComponent(shelf)}`} add={addToCart} />
        </section>
        {items.some((p) => !p.orderable) && <p className="shop-note">{t("A grey + cannot be ordered online right now. “Back” is the day the Supplier delivers.")}</p>}
      </ShopFrame>
    );
  }

  const side: Side = query.side === "bakeware" ? "bakeware" : "ingredients";
  const shelves = shelvesOf(products, side);
  return (
    <ShopFrame locale={locale} info={info} cart={cartCount} active="shop" sample={sample} title={t("Shop")}
      subtitle={`${t(products.length === 1 ? "1 product" : "{n} products", { n: products.length })} · ${t("prices include all charges")}`}>
      {added}
      <nav className="shop-seg" aria-label={t("Shop")}>
        <Link href="/shop/browse?side=ingredients" aria-current={side === "ingredients" ? "page" : undefined}><span aria-hidden="true">🧈</span>{t("Ingredients")}</Link>
        <Link href="/shop/browse?side=bakeware" aria-current={side === "bakeware" ? "page" : undefined}><span aria-hidden="true">🍰</span>{t("Bakeware & tools")}</Link>
      </nav>
      <form className="shop-search" action="/shop" role="search">
        <input type="search" name="q" placeholder={t(side === "bakeware" ? "Search 8-inch tin, piping bag…" : "Search flour, butter, 8-inch tin…")} aria-label={t("Search the shop…")} />
      </form>
      {shelves.length === 0
        ? <p className="shop-note">{t("Nothing on this side of the shop yet.")}</p>
        : (
          <section className="shop-card list" aria-label={t(side === "bakeware" ? "Bakeware & tools" : "Ingredients")}>
            <ul className="shop-items">
              {shelves.map((s) => (
                <li key={s.category}>
                  <Link href={`/shop/browse?shelf=${encodeURIComponent(s.category || NO_SHELF)}`} className="shop-item">
                    <span className="shop-ico" aria-hidden="true">{productIcon(s.category, s.category)}</span>
                    <span className="grow">
                      <span className="nm">{s.category || t("Other items")}</span>
                      <span className="mt one">{s.names.join(", ")}</span>
                    </span>
                    <span className="count">{s.count} ›</span>
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
    </ShopFrame>
  );
}
