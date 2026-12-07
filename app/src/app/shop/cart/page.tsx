import Link from "next/link";
import { translate } from "../../../ui/locale";
import { ShopFrame } from "../../../ui/shop/chrome";
import { rm } from "../../../ui/shop/format";
import { productIcon } from "../../../ui/shop/shelves";
import { setCartQuantity } from "../actions";
import { lineMost } from "../cart";
import { shopPage } from "../load";
import { shopKitFront } from "../../store";
import "../shop.css";
import "../v3.css";

export const dynamic = "force-dynamic";

/**
 * The cart (pic/v3-customer/03, screen 7): kits, sets and single items in one cart, each with what one costs and a
 * stepper (a kit says how many items it has, with "change" back to its picker), the total, and "Check out".
 */
export default async function CartPage() {
  const { front, info, locale, cart, cartCount, sample } = await shopPage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const [view, kits] = await Promise.all([front.cartView(cart), cart.kits?.length ? (async () => (await shopKitFront())?.kits() ?? [])() : []]);
  const kitItems = (kitId: number) => {
    const kit = kits.find((k) => k.id === kitId);
    const without = cart.kits?.find((l) => l.kitId === kitId)?.without ?? [];
    return kit ? kit.items.filter((i) => !without.includes(i.productId)).length : null;
  };
  const lines = view.lines.length;
  // One order's most of a line (review 2026-12-07 r2): the + stops there and says so, instead of the order refusing it.
  const most = (kind: string) => (kind === "kit" ? 20 : lineMost(info.lineLimit));

  return (
    <ShopFrame locale={locale} info={info} cart={cartCount} active="cart" sample={sample} title={t("Cart")}
      subtitle={lines ? t(lines === 1 ? "1 line · held once you check out" : "{n} lines · held once you check out", { n: lines }) : undefined}>
      {lines === 0 ? (
        <div className="shop-card">
          <p className="strong">{t("Your cart is empty")}</p>
          <p className="shop-note">{t("Start from a recipe kit on Home, or pick single items in the Shop.")}</p>
          <Link href="/shop/browse" className="shop-btn">{t("Go to the shop")}</Link>
        </div>
      ) : (
        <>
          <section className="shop-card list" aria-label={t("Your cart")}>
            <ul className="shop-items">
              {view.lines.map((l) => {
                const items = l.kind === "kit" ? kitItems(l.id) : null;
                // A kit's line is named "<title> (<items kept>)" for the order; here the sub-line already says how many.
                const kitTitle = l.kind === "kit" ? kits.find((k) => k.id === l.id)?.title : undefined;
                const name = kitTitle ? t(kitTitle) : l.name;
                return (
                  <li key={`${l.kind}-${l.id}`} className="shop-item">
                    <span className="shop-ico" aria-hidden="true">{productIcon(kitTitle ?? l.name, null)}</span>
                    <span className="grow">
                      <span className="nm">{name}</span>
                      <span className="mt">
                        {l.kind === "kit"
                          ? <>{items !== null && <>{t(items === 1 ? "1 item" : "{n} items", { n: items })} · </>}{rm(l.total)} · <Link className="shop-link shop-tap" href={`/shop/kit/${l.id}`}>{t("change")}</Link></>
                          : l.kind === "set"
                            ? <>{t("Set of 2")} · {rm(l.total)}{l.fullTotal > l.total && <span className="shop-was">{rm(l.fullTotal)}</span>}</>
                            : <>{t("{amount} each", { amount: rm(Math.round((l.total / l.quantity) * 100) / 100) })}{l.quantity > 1 && <> · {rm(l.total)}</>}</>}
                        {!l.orderable && <span className="shop-band out"> · {t("Sold out")}</span>}
                        {l.quantity >= most(l.kind) && <> · {t("at most {n} in one order", { n: most(l.kind) })}</>}
                      </span>
                    </span>
                    <span className="shop-stepper">
                      <form action={setCartQuantity}>
                        <input type="hidden" name="kind" value={l.kind} />
                        <input type="hidden" name="id" value={l.id} />
                        <input type="hidden" name="quantity" value={l.quantity - 1} />
                        <button type="submit" aria-label={t(l.quantity === 1 ? "Remove {name}" : "One less of {name}", { name })}>−</button>
                      </form>
                      <span className="n">{l.quantity}</span>
                      <form action={setCartQuantity}>
                        <input type="hidden" name="kind" value={l.kind} />
                        <input type="hidden" name="id" value={l.id} />
                        <input type="hidden" name="quantity" value={Math.min(l.quantity + 1, most(l.kind))} />
                        <button type="submit" disabled={l.quantity >= most(l.kind)} aria-label={t("One more of {name}", { name })}>+</button>
                      </form>
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="shop-card" aria-label={t("Total")}>
            <div className="shop-row" style={{ alignItems: "center" }}>
              <span className="strong">{t("Total")}</span>
              <span className="shop-price huge">{rm(view.itemsTotal)}</span>
            </div>
            {view.saving > 0 && <p className="shop-note">{t("You save {amount} with the set.", { amount: rm(view.saving) })}</p>}
            <p className="shop-note">{t("Nothing is charged yet. Prices are the shop's own.")}</p>
          </section>
          <p className="shop-note">ⓘ {t("Only what is on the shelf above the shop's buffer can be bought online.")}</p>
          {view.lines.some((l) => !l.orderable)
            ? <p className="shop-error" role="alert">{t("Something in your cart cannot be ordered right now. Remove it to go on.")}</p>
            : <Link href="/shop/checkout" className="shop-btn">{t("Check out · {amount} ›", { amount: rm(view.itemsTotal) })}</Link>}
        </>
      )}
    </ShopFrame>
  );
}
