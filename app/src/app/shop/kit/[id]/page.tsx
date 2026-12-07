import { notFound } from "next/navigation";
import { translate } from "../../../../ui/locale";
import { ShopFrame } from "../../../../ui/shop/chrome";
import { batchUnitFor } from "../../../../ui/shop/festivals";
import { KitPicker } from "./kit-picker";
import { shopKitFront } from "../../../store";
import { addKitToCart } from "../../actions";
import { shopPage } from "../../load";
import "../../shop.css";
import "../../v3.css";
import "../kit.css";

export const dynamic = "force-dynamic";

const FESTIVAL_WORDS = { cny: "Chinese New Year kit", raya: "Hari Raya kit", haji: "Hari Raya Haji kit", "mid-autumn": "Mid-Autumn kit", deepavali: "Deepavali kit", christmas: "Christmas kit" } as const;

/**
 * One Festival Kit (pic/v3-customer/01, screen 3; ticket real-shop/15): its items, all ticked; the customer unticks
 * what they already have and the price follows. Shown only while every item can be ordered. Opened again from the
 * cart ("change"), it starts from the choices already in the cart.
 */
export default async function KitPage({ params }: { params: Promise<{ id: string }> }) {
  const { info, locale, cart, cartCount, sample } = await shopPage();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const { id } = await params;
  const kits = await shopKitFront();
  const kit = kits && /^\d{1,12}$/.test(id) ? await kits.kit(Number(id)) : null;
  if (!kit) notFound();
  const inCart = cart.kits?.find((l) => l.kitId === kit.id);
  return (
    <ShopFrame locale={locale} info={info} cart={cartCount} active="home" sample={sample} back="/shop/recipes" title={t(kit.title)}
      subtitle={`${t("For {n} {unit}", { n: kit.batch, unit: t(batchUnitFor(kit.batch, kit.batchUnit)) })} · ${t(FESTIVAL_WORDS[kit.festival])}`}>
      <p className="shop-note">
        {t("Recipe: {source}", { source: kit.source.url ? kit.source.label : t("Stockvia team library") })}
        {kit.source.url && <> · <a className="shop-link" href={kit.source.url} target="_blank" rel="noreferrer">{t("source")}</a></>} · {t("ingredients only")}
      </p>
      <KitPicker kit={kit} locale={locale} add={addKitToCart} initialWithout={inCart?.without.filter((pid) => kit.items.some((i) => i.productId === pid)) ?? []} changing={inCart !== undefined} />
    </ShopFrame>
  );
}
