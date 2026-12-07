import Link from "next/link";
import { notFound } from "next/navigation";
import { translate } from "../../../../ui/locale";
import { AddQuantity } from "../../../../ui/shop/add-quantity";
import { ShopFrame } from "../../../../ui/shop/chrome";
import { bandWords, evidenceWords, rm } from "../../../../ui/shop/format";
import { bandClass } from "../../../../ui/shop/rows";
import { productIcon } from "../../../../ui/shop/shelves";
import { sizeOf, sizesOf } from "../../../../ui/shop/variants";
import { addSetToCart, addToCart } from "../../actions";
import { shopPage } from "../../load";
import "../../shop.css";
import "../../v3.css";

export const dynamic = "force-dynamic";

/** A photo the shop gave: a path on this site or an https address. */
const photoUrl = (photo: string | null) => (photo && (/^\/(?!\/)[\w/.-]+$/.test(photo) || /^https:\/\/[^\s"'<>]+$/.test(photo)) ? photo : null);

/**
 * One product (pic/v3-customer/02, screen 6): its picture, the sizes of the same product as chips, price and band,
 * quantity and "Add N · RM x". "Often bought with" comes only from the sets the Owner published (ticket real-shop/10):
 * the other item of each set this product is in, the set's price and "Add set".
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
  const sizes = sizesOf(product, products);
  const own = sizes.length ? sizeOf(product.name) : null;
  const photo = photoUrl(product.photo);

  return (
    <ShopFrame locale={locale} info={info} cart={cartCount} active="shop" sample={sample}
      back={`/shop/browse?shelf=${encodeURIComponent(product.category || "-")}`} title={own ? own.rest : product.name} subtitle={product.category || undefined}>
      <div className="shop-photo">
        {/* eslint-disable-next-line @next/next/no-img-element -- the shop's own photo, any size */}
        {photo ? <img src={photo} alt={product.name} /> : <span aria-hidden="true">{productIcon(product.name, product.category)}</span>}
      </div>
      {sizes.length > 0 && (
        <>
          <p className="strong">{t("Size")}</p>
          <nav className="shop-chips" aria-label={t("Size")}>
            {sizes.map((s) => (
              <Link key={s.product.id} href={`/shop/p/${s.product.id}`} aria-current={s.product.id === product.id ? "page" : undefined}>
                {s.label} · {rm(s.product.price)}
              </Link>
            ))}
          </nav>
        </>
      )}
      <div>
        <p className="shop-price huge">{rm(product.price)}</p>
        <p className="shop-note"><span className={bandClass(product)}>{bandWords(product.band, product.backOn, locale)}</span>{own && <> · {own.label}</>}</p>
      </div>
      {product.chilled && <p className="shop-note">{t("Chilled item: kept in the chiller until you collect it, or packed in an insulated bag on the shop's own delivery.")}</p>}
      {added && <p className="shop-card dashed" role="status">{t("Added to your cart.")} <Link className="shop-link" href="/shop/cart">{t("Go to the cart")}</Link></p>}
      {product.orderable
        ? <AddQuantity productId={product.id} price={product.price} most={most} back={`/shop/p/${product.id}`} locale={locale} add={addToCart} />
        : <p className="shop-card dashed">{t("This item cannot be ordered online right now. Call the shop to ask.")}</p>}

      {together.map((set) => {
        const other = set.a.id === product.id ? set.b : set.a;
        return (
          <section key={set.id} className="shop-card" aria-label={`${set.a.name} + ${set.b.name}`}>
            <p className="shop-note">{t("Often bought with {name}", { name: own ? `${own.rest} ${own.label}` : product.name })}</p>
            <div className="shop-item" style={{ padding: 0, minHeight: 0, border: 0 }}>
              <span className="shop-ico" aria-hidden="true">{productIcon(other.name, other.category)}</span>
              <Link href={`/shop/p/${other.id}`} className="grow">
                <span className="nm">{other.name}</span>
                <span className="mt">{rm(other.price)}</span>
              </Link>
            </div>
            <div className="shop-row" style={{ alignItems: "center" }}>
              <span>
                <span className="strong">{t("Set of 2")} </span>
                <span className="shop-price">{rm(set.price)}{set.saving > 0 && <span className="shop-was">{rm(set.itemsTotal)}</span>}</span>
              </span>
              {set.orderable ? (
                <form action={addSetToCart}>
                  <input type="hidden" name="setId" value={set.id} />
                  <input type="hidden" name="back" value={`/shop/p/${product.id}`} />
                  <button type="submit" className="shop-btn sm">{t("Add set")}</button>
                </form>
              ) : (
                <span className="shop-band out">{t(set.atCounter ? "Sold out" : "Online payment only: coming soon")}</span>
              )}
            </div>
            <p className="shop-note">{t("Found in this shop's own receipts:")} {evidenceWords(set.evidenceText, set.a.name, set.b.name, locale)}</p>
          </section>
        );
      })}
    </ShopFrame>
  );
}
