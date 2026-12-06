import Link from "next/link";
import type { ShopProduct } from "../../packages/customer-shop/index";
import { translate } from "../../ui/locale";
import { ShopFrame } from "../../ui/shop/chrome";
import { bandWords, evidenceWords, rm } from "../../ui/shop/format";
import { addSetToCart } from "./actions";
import { shopPage } from "./load";
import { shopKitFront } from "../store";
import "./shop.css";

export const dynamic = "force-dynamic";

/**
 * The shop (pic/stockvia-shop-1-customer.png, 1; ticket real-shop/11): published sets first, then the items
 * by category, each with its price and an availability band, never a count. No sign-in.
 */
export default async function ShopHome({ searchParams }: { searchParams: Promise<{ q?: string | string[]; added?: string }> }) {
  const { front, info, locale, cartCount, sample } = await shopPage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const query = await searchParams;
  const q = (typeof query.q === "string" ? query.q : "").trim().slice(0, 60).toLowerCase();
  const { products, sets } = await front.catalogue();
  // Festival Kits (ticket real-shop/15): only while every item can be ordered.
  const kits = q ? [] : await (await shopKitFront())?.kits() ?? [];
  const shown = q ? products.filter((p) => p.name.toLowerCase().includes(q) || (p.category ?? "").toLowerCase().includes(q)) : products;
  const groups = new Map<string, ShopProduct[]>();
  for (const p of shown) groups.set(p.category ?? "", [...(groups.get(p.category ?? "") ?? []), p]);
  const open = info.hours.length > 0;

  return (
    <ShopFrame locale={locale} info={info} cart={cartCount} active="shop" sample={sample}>
      <form className="shop-search" action="/shop" role="search">
        <input type="search" name="q" defaultValue={q} placeholder={t("Search the shop…")} aria-label={t("Search the shop…")} />
      </form>
      {query.added && <p className="shop-card dashed" role="status">{t("Added to your cart.")} <Link className="shop-link" href="/shop/cart">{t("Go to the cart")}</Link></p>}
      {!open && <p className="shop-card amber" role="status">{t("Online ordering opens soon. You can look at what the shop carries now.")}</p>}

      {kits.length > 0 && (
        <>
          <h2 id="kits">{t("Festival kits")}</h2>
          {kits.map((kit) => (
            <Link key={kit.id} href={`/shop/kit/${kit.id}`} className="shop-card gold" style={{ textDecoration: "none", color: "inherit" }} aria-label={t(kit.title)}>
              <span className="shop-row">
                <span className="strong">{t(kit.title)} · {t("for {n} {unit}", { n: kit.batch, unit: t(kit.batchUnit) })}</span>
                {kit.saving > 0 && <span className="shop-chip">{t("Save {amount}", { amount: rm(kit.saving) })}</span>}
              </span>
              <span className="shop-note">{t("{n} items · untick what you already have; the price follows.", { n: kit.items.length })}</span>
              <span className="shop-price">{rm(kit.price)}{kit.saving > 0 && <span className="shop-was">{rm(kit.total)}</span>}</span>
            </Link>
          ))}
        </>
      )}

      {!q && sets.length > 0 && (
        <>
          <h2 id="sets">{t("Sets our customers build")}</h2>
          {sets.map((set) => (
            <section key={set.id} className="shop-card gold" aria-label={`${set.a.name} + ${set.b.name}`}>
              <div className="shop-row">
                <span className="strong">{set.a.name} + {set.b.name}</span>
                {set.saving > 0 && <span className="shop-chip">{t("Save {amount}", { amount: rm(set.saving) })}</span>}
              </div>
              <p className="shop-note">{evidenceWords(set.evidenceText, set.a.name, set.b.name, locale)}</p>
              <div className="shop-row">
                <span className="shop-price">{rm(set.price)}{set.saving > 0 && <span className="shop-was">{rm(set.itemsTotal)}</span>}</span>
                {set.orderable ? (
                  <form action={addSetToCart}>
                    <input type="hidden" name="setId" value={set.id} />
                    <input type="hidden" name="back" value="/shop" />
                    <button type="submit" className="shop-btn sm navy">{t("Add set")}</button>
                  </form>
                ) : (
                  <span className="shop-band out">{t(set.atCounter ? "Sold out" : "Online payment only: coming soon")}</span>
                )}
              </div>
            </section>
          ))}
        </>
      )}

      {shown.length === 0 && <p className="shop-note">{t(q ? "Nothing in the shop matches that." : "The shop has not put its items on this page yet.")}</p>}
      {[...groups].map(([category, items]) => (
        <section key={category} aria-label={category || t("Other items")}>
          <h2>{category || t("Other items")}</h2>
          <div className="shop-grid" style={{ marginTop: 8 }}>
            {items.map((p) => (
              <Link key={p.id} href={`/shop/p/${p.id}`} className="shop-tile">
                <span className="name">{p.name}</span>
                <span className="shop-row">
                  <span className="shop-price">{rm(p.price)}</span>
                  <span className={`shop-band${p.orderable ? "" : " out"}`}>{bandWords(p.band, p.backOn, locale)}</span>
                </span>
              </Link>
            ))}
          </div>
        </section>
      ))}
    </ShopFrame>
  );
}
