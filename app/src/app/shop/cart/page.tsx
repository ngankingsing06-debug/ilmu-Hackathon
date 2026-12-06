import { translate } from "../../../ui/locale";
import { ShopFrame } from "../../../ui/shop/chrome";
import { Checkout } from "../../../ui/shop/checkout";
import { rm } from "../../../ui/shop/format";
import { doorOptionsFor, placeOrder, setCartQuantity } from "../actions";
import { shopPage } from "../load";
import "../shop.css";

export const dynamic = "force-dynamic";

/**
 * Cart and checkout (pic/stockvia-shop-3-real-week.png, 9): the lines with their quantities, then how to get
 * it (pickup paid at the counter, or the shop's own delivery paid at the door), name and phone, and one button.
 */
export default async function CartPage() {
  const { front, info, locale, cart, cartCount, sample } = await shopPage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const [view, pickupHold] = await Promise.all([front.cartView(cart), front.pickupHold()]);

  return (
    <ShopFrame locale={locale} info={info} cart={cartCount} active="cart" sample={sample} title={t("Checkout")}>
      {/* Checkout stays mounted when the cart empties: it is the one that opens My order after the order is placed. */}
      {view.lines.length > 0 && <h1>{t("Your cart")}</h1>}
      {view.lines.length > 0 && (
          <section className="shop-card" aria-label={t("Your cart")}>
            {view.lines.map((l) => (
              <div key={`${l.kind}-${l.id}`} className="shop-row" style={{ alignItems: "center" }}>
                <span>
                  {l.name}
                  <span className="shop-note" style={{ display: "block" }}>
                    {rm(l.total)}{l.fullTotal > l.total && <span className="shop-was">{rm(l.fullTotal)}</span>}
                    {!l.orderable && <span className="shop-band out"> · {t("Sold out")}</span>}
                  </span>
                </span>
                <span className="shop-qty">
                  <form action={setCartQuantity}>
                    <input type="hidden" name="kind" value={l.kind} />
                    <input type="hidden" name="id" value={l.id} />
                    <input type="hidden" name="quantity" value={l.quantity - 1} />
                    <button type="submit" aria-label={t(l.quantity === 1 ? "Remove {name}" : "One less of {name}", { name: l.name })}>−</button>
                  </form>
                  <span className="n">{l.quantity}</span>
                  <form action={setCartQuantity}>
                    <input type="hidden" name="kind" value={l.kind} />
                    <input type="hidden" name="id" value={l.id} />
                    <input type="hidden" name="quantity" value={l.quantity + 1} />
                    <button type="submit" aria-label={t("One more of {name}", { name: l.name })}>+</button>
                  </form>
                </span>
              </div>
            ))}
          </section>
      )}
      <Checkout locale={locale} cart={view} info={info} pickupHold={pickupHold} now={new Date().toISOString()} place={placeOrder} doorOptions={doorOptionsFor}
        sandbox={["1", "true", "yes"].includes((process.env.HITPAY_SANDBOX ?? "").trim().toLowerCase())} />
    </ShopFrame>
  );
}
