import Link from "next/link";
import { notFound } from "next/navigation";
import { translate } from "../../../../ui/locale";
import { ShopFrame } from "../../../../ui/shop/chrome";
import { bandWords, evidenceWords, rm } from "../../../../ui/shop/format";
import { addSetToCart, addToCart } from "../../actions";
import { shopPage } from "../../load";
import "../../shop.css";

export const dynamic = "force-dynamic";

/**
 * One product (pic/stockvia-shop-1-customer.png, 2): its price and band, "Add to cart", and "Often bought
 * together" when it is in a published set, with the evidence in plain words.
 */
export default async function ProductPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ added?: string }> }) {
  const { front, info, locale, cartCount, sample } = await shopPage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const id = Number((await params).id);
  const { products, sets } = await front.catalogue();
  const product = products.find((p) => p.id === id);
  if (!product) notFound();
  const together = sets.filter((s) => s.a.id === product.id || s.b.id === product.id);
  const added = (await searchParams).added;
  const most = Math.min(info.lineLimit, 20);

  return (
    <ShopFrame locale={locale} info={info} cart={cartCount} active="shop" sample={sample}>
      <Link href="/shop" className="shop-back">‹ {product.category || t("Shop")}</Link>
      <h1>{product.name}</h1>
      <div className="shop-row">
        <span className="shop-price big">{rm(product.price)}</span>
        <span className={`shop-band${product.orderable ? "" : " out"}`}>{bandWords(product.band, product.backOn, locale)}</span>
      </div>
      {product.chilled && <p className="shop-note">{t("Chilled item: kept in the chiller until you collect it, or packed in an insulated bag on the shop's own delivery.")}</p>}
      {added && <p className="shop-card dashed" role="status">{t("Added to your cart.")} <Link className="shop-link" href="/shop/cart">{t("Go to the cart")}</Link></p>}
      {product.orderable ? (
        <form action={addToCart} className="shop-card">
          <input type="hidden" name="productId" value={product.id} />
          <input type="hidden" name="back" value={`/shop/p/${product.id}`} />
          <label className="shop-field">
            {t("How many")}
            <select name="quantity" defaultValue="1">
              {Array.from({ length: most }, (_, i) => <option key={i + 1} value={i + 1}>{i + 1}</option>)}
            </select>
          </label>
          <button type="submit" className="shop-btn line">{t("Add to cart")}</button>
        </form>
      ) : (
        <p className="shop-card dashed">{t("This item cannot be ordered online right now. Call the shop to ask.")}</p>
      )}

      {together.length > 0 && <h2>{t("Often bought together")}</h2>}
      {together.map((set) => (
        <section key={set.id} className="shop-card selected" aria-label={`${set.a.name} + ${set.b.name}`}>
          {[set.a, set.b].map((item) => (
            <div key={item.id} className="shop-row">
              <span>{item.name}</span>
              <span className="shop-note">{rm(item.price)}</span>
            </div>
          ))}
          <div className="shop-row" style={{ borderTop: "1px solid var(--gray-100)", paddingTop: 8 }}>
            <span className="strong">{t("Set of 2")}</span>
            <span className="shop-price">{rm(set.price)}{set.saving > 0 && <span className="shop-was">{rm(set.itemsTotal)}</span>}</span>
          </div>
          <p className="shop-note">{t("Found in this shop's own receipts:")} {evidenceWords(set.evidenceText, set.a.name, set.b.name, locale)}</p>
          {set.orderable ? (
            <form action={addSetToCart}>
              <input type="hidden" name="setId" value={set.id} />
              <input type="hidden" name="back" value={`/shop/p/${product.id}`} />
              <button type="submit" className="shop-btn">{t("Add set to cart")}</button>
            </form>
          ) : (
            <p className="shop-band out">{t(set.atCounter ? "Sold out" : "Online payment only: coming soon")}</p>
          )}
        </section>
      ))}
    </ShopFrame>
  );
}
