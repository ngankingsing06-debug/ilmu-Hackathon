import Link from "next/link";
import { translate } from "../../../ui/locale";
import { ShopFrame, shopName } from "../../../ui/shop/chrome";
import { privacyNotice } from "../legal";
import { shopPage } from "../load";
import "../shop.css";

export const dynamic = "force-dynamic";

/** The privacy notice, linked at checkout before the customer gives any data: Malay, English and Chinese in full. */
export default async function PrivacyPage() {
  const { info, locale, cartCount, sample } = await shopPage();
  const all = privacyNotice(info, shopName(info));
  // The reader's own language first; the other two follow in full.
  const first = locale === "zh" ? "zh-Hans" : locale;
  const notices = [...all.filter((n) => n.lang === first), ...all.filter((n) => n.lang !== first)];
  return (
    <ShopFrame locale={locale} info={info} cart={cartCount} active={null} sample={sample}>
      <Link href="/shop" className="shop-back">‹ {translate(locale, "Shop")}</Link>
      <div className="shop-legal">
        {notices.map((notice) => (
          <section key={notice.lang} lang={notice.lang} id={notice.lang}>
            <h1>{notice.title}</h1>
            {notice.sections.map((s) => (
              <div key={s.heading} id={/deliver|hantar|送货/i.test(s.heading) ? (notice.lang === first ? "delivery" : undefined) : undefined}>
                <h2>{s.heading}</h2>
                {s.lines.map((line) => <p key={line}>{line}</p>)}
              </div>
            ))}
          </section>
        ))}
      </div>
    </ShopFrame>
  );
}
