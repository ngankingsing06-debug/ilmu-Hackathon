import { translate } from "../../../ui/locale";
import { ShopFrame } from "../../../ui/shop/chrome";
import { MyOrderView } from "../../../ui/shop/my-order";
import { shopAlerts } from "../../store";
import { shopPage } from "../load";
import "../shop.css";
import "../v3.css";

export const dynamic = "force-dynamic";
export const metadata = { referrer: "no-referrer" as const, robots: { index: false, follow: false } };

/** My order (pic/stockvia-shop-3-real-week.png, 10): opened by the private link; the token stays after `#`. */
export default async function MyOrderPage() {
  const [{ info, locale, cartCount, sample }, alerts] = await Promise.all([shopPage(), shopAlerts()]);
  return (
    <ShopFrame locale={locale} info={info} cart={cartCount} active="order" sample={sample} title={translate(locale, "My order")}>
      <MyOrderView locale={locale} address={info.address} sandbox={["1", "true", "yes"].includes((process.env.HITPAY_SANDBOX ?? "").trim().toLowerCase())} alertsKey={alerts?.publicKey ?? null} />
    </ShopFrame>
  );
}
