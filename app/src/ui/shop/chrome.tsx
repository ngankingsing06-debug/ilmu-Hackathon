import Link from "next/link";
import type { ReactNode } from "react";
import type { ShopInfo } from "../../packages/customer-shop/index";
import { saveLanguage } from "../../app/language";
import { Icon, type IconName } from "../icons";
import { translate, type Locale } from "../locale";
import { clockOf, weekdayOf } from "./format";

type Tab = "home" | "shop" | "cart" | "order";

/**
 * While the shop still shows the sample shop: `look` (it can be looked at, never ordered from) or `orders` (the
 * judges' copy, STOCKVIA_SAMPLE_ORDERS: orders go through, never charged or delivered). false: the shop's own.
 */
export type SampleShop = false | "look" | "orders";

/** The line every customer page shows while the shop still shows the sample shop; null for the shop's own. */
export function sampleLine(sample: SampleShop): string | null {
  if (!sample) return null;
  return sample === "orders" ? "Sample shop: you can try ordering, but nothing is charged or delivered" : "Sample data: a generated baking-supplies shop, not a real one";
}

/** The shop's name on the page: the registered business name, else the deployment's shop name. */
export const shopName = (info: ShopInfo) => info.businessName.replace(/\s+sdn\.?\s+bhd\.?$/i, "").trim() || process.env.STOCKVIA_SHOP_NAME?.trim() || "Stockvia";

/**
 * The frame of every customer page (pic/v3-customer, grilling-log Q55): the three languages, the page's title
 * (with a back button below the top level), the "Sample data" line while the shop still shows the sample shop, the
 * seller's disclosures in the footer, and the bottom tabs Home · Shop · Cart · My order with the cart's count.
 * Nobody is signed in here.
 */
export function ShopFrame({ locale, info, cart, active, sample, title, subtitle, back, children }: {
  locale: Locale; info: ShopInfo; cart: number; active: Tab | null; sample: SampleShop;
  /** The page's title; the shop's name when left out (Home). */
  title?: string;
  subtitle?: ReactNode;
  /** Where the round back button goes; no button on a tab's own page. */
  back?: string;
  children: ReactNode;
}) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const tabs: { key: Tab; href: string; label: string; icon: IconName }[] = [
    { key: "home", href: "/shop", label: "Home", icon: "home" },
    { key: "shop", href: "/shop/browse", label: "Shop", icon: "grid" },
    { key: "cart", href: "/shop/cart", label: "Cart", icon: "cart" },
    { key: "order", href: "/shop/order", label: "My order", icon: "receipt" },
  ];
  return (
    <main className="shop">
      <div className="shop-strip">
        {/* Below Home the shop's name stays in reach; on Home it is the title. */}
        {title ? <Link href="/shop" className="shop-name">{shopName(info)}</Link> : <span className="shop-name" />}
        <form action={saveLanguage} className="shop-languages" aria-label={t("Language")}>
          <button type="submit" name="language" value="en" lang="en" aria-pressed={locale === "en"}>EN</button>
          <button type="submit" name="language" value="ms" lang="ms" aria-pressed={locale === "ms"}>BM</button>
          <button type="submit" name="language" value="zh" lang="zh-Hans" aria-pressed={locale === "zh"}>中文</button>
        </form>
      </div>
      <header className="shop-head">
        {back && <Link href={back} className="shop-backbtn" aria-label={t("Back")}><Icon name="back" size={20} /></Link>}
        <div>
          <h1>{title ?? shopName(info)}</h1>
          {subtitle && <p className="sub">{subtitle}</p>}
        </div>
      </header>
      {sample && <p className="shop-sample" role="status">{t(sampleLine(sample)!)}</p>}
      <div className="shop-page">{children}</div>
      <ShopFooter locale={locale} info={info} />
      <nav className="shop-tabs" aria-label={t("Main")}>
        {tabs.map((tab) => (
          <Link key={tab.key} href={tab.href} aria-current={tab.key === active ? "page" : undefined}
            aria-label={tab.key === "cart" && cart > 0 ? t("Cart {count}", { count: cart }) : undefined}>
            <Icon name={tab.icon} size={22} />
            {t(tab.label)}
            {tab.key === "cart" && cart > 0 && <span className="badge" aria-hidden="true">{cart}</span>}
          </Link>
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
        : info.zones.length > 0
          ? "Prices are in ringgit and include all charges. You pay in person: at the counter for pickup, or at the door for the shop's own delivery."
          // No delivery area yet: the terms say there is no delivery, so the footer does not promise one (review 2026-12-07 r1).
          : "Prices are in ringgit and include all charges. You pay at the counter when you pick up.")}</p>
      <p>
        <Link href="/shop/terms">{t("Terms")}</Link> · <Link href="/shop/terms#delivery">{t("Delivery and refunds")}</Link> · <Link href="/shop/privacy">{t("Notis privasi · Privacy notice")}</Link>
      </p>
    </footer>
  );
}
