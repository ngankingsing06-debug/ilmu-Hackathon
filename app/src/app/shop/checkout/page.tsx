import { translate } from "../../../ui/locale";
import { ShopFrame, shopName } from "../../../ui/shop/chrome";
import { Checkout } from "../../../ui/shop/checkout";
import { rm } from "../../../ui/shop/format";
import { doorOptionsFor, placeOrder } from "../actions";
import { shopPage } from "../load";
import "../shop.css";
import "../v3.css";

export const dynamic = "force-dynamic";

/**
 * Check out (pic/v3-customer/03, screen 8): Pick up | Deliver, where and until when it is held, name and phone (with
 * "Remember on this phone"), how it is paid as the shop's rules allow (ADR-0011: pickup at the counter), one button.
 */
export default async function CheckoutPage() {
  const { front, info, locale, cart, cartCount, sample } = await shopPage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const [view, pickupHold] = await Promise.all([front.cartView(cart), front.pickupHold()]);
  const lines = view.lines.length;

  return (
    <ShopFrame locale={locale} info={info} cart={cartCount} active="cart" sample={sample} back="/shop/cart" title={t("Check out")}
      subtitle={lines ? `${rm(view.itemsTotal)} · ${t(lines === 1 ? "1 line" : "{n} lines", { n: lines })}` : undefined}>
      {/* Checkout stays mounted when the cart empties: it is the one that opens My order after the order is placed. */}
      <Checkout locale={locale} cart={view} info={info} shop={shopName(info)} pickupHold={pickupHold} now={new Date().toISOString()} place={placeOrder} doorOptions={doorOptionsFor}
        sandbox={["1", "true", "yes"].includes((process.env.HITPAY_SANDBOX ?? "").trim().toLowerCase())} />
    </ShopFrame>
  );
}
