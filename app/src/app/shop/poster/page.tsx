import type { Metadata } from "next";
import Link from "next/link";
import { Fragment } from "react";
import { Icon } from "../../../ui/icons";
import { translate, type Locale } from "../../../ui/locale";
import { shopName } from "../../../ui/shop/chrome";
import { FitSheet } from "../../../ui/shop/fit-sheet";
import { POSTER_STEPS, posterPromises } from "../../../ui/shop/poster";
import { PrintButton } from "../../../ui/shop/print-button";
import { counterAddress, counterOrigin, qrModules } from "../../../ui/shop/qr";
import { currentLanguage } from "../../language";
import { shopOriginFrom } from "../../mode";
import { shopPage } from "../load";
import "../shop.css";
import "../v3.css";
import "./poster.css";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  return { title: translate(await currentLanguage(), "Counter QR"), robots: { index: false, follow: false } };
}

// On paper all three languages at once (the counter serves everyone), each marked with its language so it is set in
// its own type (review r1: Chinese without lang may take Japanese glyphs).
const OTHERS: { locale: Locale; lang: string }[] = [{ locale: "zh", lang: "zh-Hans" }, { locale: "ms", lang: "ms" }];
function Others({ text, lead = true }: { text: string; lead?: boolean }) {
  return OTHERS.map(({ locale, lang }, i) => (
    <Fragment key={lang}>{lead || i > 0 ? " · " : ""}<span lang={lang}>{translate(locale, text)}</span></Fragment>
  ));
}

/**
 * The counter QR (grilling-log Q55, Q59; pic/v3-customer/04): an A4 poster for the till, or four small cards on one
 * A4 for shelves and bags, printed from any phone or computer. The code holds the fixed address /qr (counterOrigin:
 * STOCKVIA_QR_ORIGIN or STOCKVIA_SHOP_URL, never the request's host), so it keeps working for years. Only public facts
 * are on it (the shop's name, address and web address, as on every shop page), so the page needs no sign-in. The
 * Owner's Shop page is to link here (that page is session B's; until the link is there the Owner opens /shop/poster).
 */
export default async function PosterPage({ searchParams }: { searchParams: Promise<{ layout?: string }> }) {
  const [{ info, locale, sample }, { layout }] = await Promise.all([shopPage(), searchParams]);
  const cards = layout === "cards";
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const address = counterAddress(counterOrigin(process.env.STOCKVIA_QR_ORIGIN, shopOriginFrom()));
  const qr = qrModules(address.url);
  const name = shopName(info);
  // One short line, read from a step away (the pages themselves say it in full).
  const sampleText = sample ? "Sample shop: orders are not real" : null;
  const code = (className: string) => (
    <svg className={`poster-qr ${className}`} viewBox={`0 0 ${qr.size} ${qr.size}`} role="img" aria-label={t("QR code for {address}", { address: address.shown })} shapeRendering="crispEdges">
      <rect className="light" width={qr.size} height={qr.size} />
      <path className="dark" d={qr.path} />
    </svg>
  );

  return (
    <main className="shop poster-page">
      <section className="poster-controls" aria-label={t("Counter QR")}>
        <header className="shop-head">
          <Link href="/shop" className="shop-backbtn" aria-label={t("Back")}><Icon name="back" size={20} /></Link>
          <div>
            <h1>{t("Counter QR")}</h1>
            <p className="sub">{t("Print it and put it by the till")}</p>
          </div>
        </header>
        <nav className="poster-seg" aria-label={t("Layout")}>
          <Link href="/shop/poster" aria-current={cards ? undefined : "page"}>{t("A4 poster")}</Link>
          <Link href="/shop/poster?layout=cards" aria-current={cards ? "page" : undefined}>{t("4 small cards")}</Link>
        </nav>
        <PrintButton label={t("Print or save as PDF")} />
        <p className="shop-note">{t("The code opens {address}, a fixed address that always leads to your shop: print once, use for years.", { address: address.shown })}</p>
        {cards && <p className="shop-note">{t("Cut along the dashed lines: for shelves and shopping bags.")}</p>}
      </section>

      {cards ? (
        <div className="poster-sheet" lang="en"><div className="poster-cards">
          {[0, 1, 2, 3].map((i) => (
            <FitSheet key={i} className="poster-card">
              <p className="poster-shop">{name}</p>
              {code("small")}
              <p className="poster-card-line"><span className="strong">Scan to order</span><Others text="Scan to order" /></p>
              <p className="poster-url">{address.shown}</p>
              {sampleText && <p className="poster-sample">{sampleText}<Others text={sampleText} /></p>}
            </FitSheet>
          ))}
        </div></div>
      ) : (
        <div className="poster-sheet" lang="en">
          {/* The sample shop's line makes the sheet fuller: smaller from the start, for a print without JavaScript. */}
          <FitSheet className="poster-a4" start={sampleText ? 0.9 : 1}>
            {sampleText && <p className="poster-sample">{sampleText}<Others text={sampleText} /></p>}
            <p className="poster-shop">{name}</p>
            {info.address && <p className="poster-address">{info.address}</p>}
            <h2 className="poster-headline">Order on your phone,<br />pick up at the counter</h2>
            <p className="poster-zh" lang="zh-Hans">{translate("zh", "Order on your phone, pick up at the counter")}</p>
            <p className="poster-ms" lang="ms">{translate("ms", "Order on your phone, pick up at the counter")}</p>
            {code("big")}
            <p className="poster-url">{address.shown}</p>
            <ol className="poster-steps">
              {POSTER_STEPS.map((step, i) => (
                <li key={step}>
                  <span className="n">{i + 1}</span>
                  <span className="strong">{step}</span>
                  <span><Others text={step} lead={false} /></span>
                </li>
              ))}
            </ol>
            {posterPromises(info).map((line) => <p key={line} className="poster-pay">{line}<Others text={line} /></p>)}
          </FitSheet>
        </div>
      )}
    </main>
  );
}
