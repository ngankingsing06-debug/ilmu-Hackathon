import Link from "next/link";
import { translate } from "../../ui/locale";
import { ShopFrame } from "../../ui/shop/chrome";
import { batchUnitFor, FESTIVAL_NAMES, festivalDate, kitsByFestival } from "../../ui/shop/festivals";
import { clockOf, dayOf, evidenceWords, rm } from "../../ui/shop/format";
import { ProductRows } from "../../ui/shop/rows";
import { productIcon, shelvesOf } from "../../ui/shop/shelves";
import { askShopLink, searchMatches } from "../../ui/shop/search";
import { pickupHours } from "../../ui/shop/today";
import { addSetToCart, addToCart } from "./actions";
import { shopPage } from "./load";
import { shopKitFront } from "../store";
import "./shop.css";
import "./v3.css";

export const dynamic = "force-dynamic";

/**
 * Home (pic/v3-customer/01, screen 1; ticket real-shop/11): this season's recipes first (the soonest festival's
 * Festival Kits, the first as the black card), then the two sides of the shop with their product counts, then the
 * sets the Owner published. A search replaces all of it with the matching items. No sign-in.
 */
export default async function ShopHome({ searchParams }: { searchParams: Promise<{ q?: string | string[]; added?: string }> }) {
  const { front, info, locale, cartCount, sample } = await shopPage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const query = await searchParams;
  const q = (typeof query.q === "string" ? query.q : "").trim().slice(0, 60);
  const [{ products, sets }, hold] = await Promise.all([front.catalogue(), front.pickupHold()]);
  // Festival Kits (ticket real-shop/15): only while every item can be ordered.
  const kits = q ? [] : await (await shopKitFront())?.kits() ?? [];
  const shown = q ? products.filter((p) => searchMatches(q, p)) : [];
  const open = info.hours.length > 0;
  // The day a pickup ordered now is held for: the checkout's own rule (online_pickup_hold), so never "today" after closing.
  const pickupDay = pickupHours(info.hours, hold);
  const season = kitsByFestival(kits)[0];
  const [hero, ...more] = season?.kits ?? [];
  const sides = (["ingredients", "bakeware"] as const).map((side) => {
    const shelves = shelvesOf(products, side);
    return { side, count: shelves.reduce((n, s) => n + s.count, 0), names: shelves.slice(0, 3).map((s) => s.category || t("Other items")).join(", ") };
  });
  const pickup = pickupDay && hold
    ? t("pickup {day} {from}–{to}", { day: dayOf(hold, new Date(), locale), from: clockOf(pickupDay.opens, locale), to: clockOf(pickupDay.closes, locale) })
    : "";

  return (
    <ShopFrame locale={locale} info={info} cart={cartCount} active="home" sample={sample} subtitle={[info.address, pickup].filter(Boolean).join(" · ")}>
      <form className="shop-search" action="/shop" role="search">
        <input type="search" name="q" defaultValue={q} placeholder={t("Search flour, butter, 8-inch tin…")} aria-label={t("Search the shop…")} />
      </form>
      {query.added && <p className="shop-card dashed" role="status">{t("Added to your cart.")} <Link className="shop-link" href="/shop/cart">{t("Go to the cart")}</Link></p>}
      {!open && <p className="shop-card notice" role="status">{t("Online ordering opens soon. You can look at what the shop carries now.")}</p>}

      {q && (
        <>
          <h2 className="shop-query">{t(shown.length === 1 ? "1 item matches “{q}”" : "{n} items match “{q}”", { n: shown.length, q })}</h2>
          {shown.length === 0
            ? (() => {
                const ask = askShopLink(info.phone, t("Hi, do you have {q}?", { q }));
                return (
                  <>
                    <p className="shop-note">{t("Nothing in the shop matches that.")} {t(ask ? "Try another word, or ask the shop." : info.phone ? "Try another word, or call the shop to ask." : "Try another word.")}</p>
                    {ask && <a className="shop-btn line" href={ask} target="_blank" rel="noopener noreferrer">{t("Ask the shop on WhatsApp")}</a>}
                  </>
                );
              })()
            : <section className="shop-card list" aria-label={t("Search results")}><ProductRows products={shown} locale={locale} back={`/shop?q=${encodeURIComponent(q)}`} add={addToCart} /></section>}
        </>
      )}

      {hero && season && (
        <>
          <div className="shop-sec" id="kits">
            <h2>{t("For {festival} · {date}", { festival: t(FESTIVAL_NAMES[hero.festival] ?? hero.festival), date: festivalDate(season.day, locale) })}</h2>
            <Link href="/shop/recipes">{t("All recipes")}</Link>
          </div>
          <Link href={`/shop/kit/${hero.id}`} className="shop-card black shop-hero" aria-label={t(hero.title)}>
            <span className="shop-row">
              <span className="title"><span aria-hidden="true">{productIcon(hero.title, null)}</span>{t(hero.title)}</span>
              {hero.saving > 0 && <span className="shop-chip white">{t("Save {amount}", { amount: rm(hero.saving) })}</span>}
            </span>
            <span className="shop-note">{t("{n} {unit} · {items} items", { n: hero.batch, unit: t(batchUnitFor(hero.batch, hero.batchUnit)), items: hero.items.length })}</span>
            <span className="shop-row" style={{ alignItems: "center", marginTop: 6 }}>
              <span className="shop-price huge">{rm(hero.price)}</span>
              <span className="shop-btn sm white">{t("Add kit ›")}</span>
            </span>
          </Link>
          {more.slice(0, 3).map((kit) => (
            <Link key={kit.id} href={`/shop/kit/${kit.id}`} className="shop-card" style={{ textDecoration: "none", color: "inherit" }} aria-label={t(kit.title)}>
              <span className="shop-item" style={{ padding: 0, minHeight: 0, border: 0 }}>
                <span className="shop-ico" aria-hidden="true">{productIcon(kit.title, null)}</span>
                <span className="grow">
                  <span className="nm">{t(kit.title)} · {t("{n} {unit}", { n: kit.batch, unit: t(batchUnitFor(kit.batch, kit.batchUnit)) })}</span>
                  <span className="mt">{t("{items} items", { items: kit.items.length })}{kit.saving > 0 && <> · {t("save {amount}", { amount: rm(kit.saving) })}</>}</span>
                </span>
                <span className="shop-price">{rm(kit.price)}</span>
              </span>
            </Link>
          ))}
        </>
      )}

      {!q && (
        <>
          <h2>{t("Shop")}</h2>
          <div className="shop-tiles">
            {sides.map((s) => (
              <Link key={s.side} href={`/shop/browse?side=${s.side}`} className="shop-tile">
                <span className="e" aria-hidden="true">{s.side === "ingredients" ? "🧈" : "🍰"}</span>
                <span className="name">{t(s.side === "ingredients" ? "Ingredients" : "Bakeware & tools")}</span>
                <span className="mt">{s.names ? `${s.names} · ` : ""}{t(s.count === 1 ? "1 product" : "{n} products", { n: s.count })}</span>
              </Link>
            ))}
          </div>
        </>
      )}

      {!q && sets.length > 0 && (
        <>
          <h2 id="sets">{t("Often bought together")}</h2>
          {sets.map((set) => (
            <section key={set.id} className="shop-card" aria-label={`${set.a.name} + ${set.b.name}`}>
              <div className="shop-item" style={{ padding: 0, minHeight: 0, border: 0 }}>
                <span className="shop-ico" aria-hidden="true">{productIcon(set.a.name, set.a.category)}</span>
                <span className="grow">
                  <span className="nm">{set.a.name} + {set.b.name}</span>
                  <span className="mt">{evidenceWords(set.evidenceText, set.a.name, set.b.name, locale)}</span>
                </span>
              </div>
              <div className="shop-row" style={{ alignItems: "center" }}>
                <span className="shop-price">{rm(set.price)}{set.saving > 0 && <span className="shop-was">{rm(set.itemsTotal)}</span>}</span>
                {set.orderable ? (
                  <form action={addSetToCart}>
                    <input type="hidden" name="setId" value={set.id} />
                    <input type="hidden" name="back" value="/shop" />
                    <button type="submit" className="shop-btn sm">{t("Add set")}</button>
                  </form>
                ) : (
                  <span className="shop-band out">{t(set.atCounter ? "Sold out" : "Online payment only: coming soon")}</span>
                )}
              </div>
            </section>
          ))}
        </>
      )}
      {!q && products.length === 0 && <p className="shop-note">{t("The shop has not put its items on this page yet.")}</p>}
    </ShopFrame>
  );
}
