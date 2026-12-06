import Link from "next/link";
import type { ReactNode } from "react";
import type { ShopInfo } from "../../packages/customer-shop/index";
import { saveLanguage } from "../../app/language";
import { translate, type Locale } from "../locale";
import { clockOf, weekdayOf } from "./format";

type Tab = "shop" | "sets" | "cart" | "order";

/** The shop's name on the page: the registered business name, else the deployment's shop name. */
export const shopName = (info: ShopInfo) => info.businessName.replace(/\s+sdn\.?\s+bhd\.?$/i, "").trim() || process.env.STOCKVIA_SHOP_NAME?.trim() || "Stockvia";

/**
 * The frame of every customer page (pic/stockvia-shop-1-customer.png, 1): the shop's name, the three
 * languages, the cart; the "Sample data" label while the shop still shows the sample shop; the seller's
 * disclosures in the footer; the four tabs. Nobody is signed in here.
 */
export function ShopFrame({ locale, info, cart, active, sample, title, children }: {
  locale: Locale; info: ShopInfo; cart: number; active: Tab | null; sample: boolean; title?: string; children: ReactNode;
}) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const tabs: { key: Tab; href: string; label: string }[] = [
    { key: "shop", href: "/shop", label: "Shop" },
    { key: "sets", href: "/shop#sets", label: "Sets" },
    { key: "cart", href: "/shop/cart", label: "Cart" },
    { key: "order", href: "/shop/order", label: "My order" },
  ];
  return (
    <main className="shop">
      <header className="shop-bar">
        <Link href="/shop" className="shop-name">{title ?? shopName(info)}</Link>
        <form action={saveLanguage} className="shop-languages" aria-label={t("Language")}>
          <button type="submit" name="language" value="en" lang="en" aria-pressed={locale === "en"}>EN</button>
          <button type="submit" name="language" value="ms" lang="ms" aria-pressed={locale === "ms"}>BM</button>
          <button type="submit" name="language" value="zh" lang="zh-Hans" aria-pressed={locale === "zh"}>中文</button>
        </form>
        <Link href="/shop/cart" className="shop-cart">{t("Cart {count}", { count: cart })}</Link>
      </header>
      {sample && <p className="shop-sample" role="status">{t("Sample data: a generated baking-supplies shop, not a real one")}</p>}
      <div className="shop-page">{children}</div>
      <ShopFooter locale={locale} info={info} />
      <nav className="shop-tabs" aria-label={t("Main")}>
        {tabs.map((tab) => (
          <Link key={tab.key} href={tab.href} aria-current={tab.key === active ? "page" : undefined}>{t(tab.label)}</Link>
        ))}
      </nav>
    </main>
  );
}

/**
 * Seller disclosures on every shop page (spec "Seller disclosures"): the business name and registration
 * number, address, phone, that prices include all charges, and the links to the terms, delivery and refund
 * policy and the privacy notice.
 */
export function ShopFooter({ locale, info }: { locale: Locale; info: ShopInfo }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const hours = info.hours.map((h) => `${weekdayOf(h.weekday, locale)} ${clockOf(h.opens, locale)}–${clockOf(h.closes, locale)}`).join(" · ");
  return (
    <footer className="shop-footer">
      <p>
        <span className="strong">{info.businessName || shopName(info)}</span>
        {info.registrationNumber && <> ({t("SSM {number}", { number: info.registrationNumber })})</>}
        {info.address && <> · {info.address}</>}
        {info.phone && <> · <a href={`tel:${info.phone.replace(/[^0-9+]/g, "")}`}>{info.phone}</a></>}
      </p>
      {hours && <p>{t("Open")}: {hours}</p>}
      <p>{t(info.onlinePaymentLive
        ? "Prices are in ringgit and include all charges. Pickup is paid at the counter and the shop's own delivery at the door; Lalamove and courier delivery are paid online on HitPay's page."
        : "Prices are in ringgit and include all charges. You pay in person: at the counter for pickup, or at the door for the shop's own delivery.")}</p>
      <p>
        <Link href="/shop/terms">{t("Terms")}</Link> · <Link href="/shop/terms#delivery">{t("Delivery and refunds")}</Link> · <Link href="/shop/privacy">{t("Notis privasi · Privacy notice")}</Link>
      </p>
    </footer>
  );
}
