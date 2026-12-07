import Link from "next/link";
import { translate } from "../../ui/locale";
import { ShopFrame } from "../../ui/shop/chrome";
import { currentLanguage } from "../language";
import RootNotFound from "../not-found";
import { shopHasSampleData, shopOnline } from "../store";
import { readCart, cartCount } from "./cart";
import { sampleOrdersOn } from "../../packages/screens/shop";
import "./shop.css";
import "./v3.css";

/**
 * A shop link that leads nowhere (an old WhatsApp link, a kit taken down; review 2026-12-07 r1): in the customer
 * app's own frame with the way back to the shop, never the Owner's workspace. Outside the real shop (the demo has no
 * shop page) the app's own page answers.
 */
export default async function ShopNotFound() {
  const online = await shopOnline();
  if (!online) return <RootNotFound />;
  const [info, locale, cart, hasSample] = await Promise.all([online.front.info(), currentLanguage(), readCart(), shopHasSampleData()]);
  const t = (text: string) => translate(locale, text);
  return (
    <ShopFrame locale={locale} info={info} cart={cartCount(cart)} active={null} sample={hasSample && (sampleOrdersOn(process.env) ? "orders" : "look")} title={t("Not in the shop")} back="/shop">
      <section className="shop-card">
        <p className="strong">{t("This item or page is no longer in the shop.")}</p>
        <p className="shop-note">{t("It may have sold out for the season, or the link is old.")}</p>
      </section>
      <Link href="/shop" className="shop-btn">{t("Go to the shop")}</Link>
      <Link href="/shop/order" className="shop-btn line">{t("My order")}</Link>
    </ShopFrame>
  );
}
