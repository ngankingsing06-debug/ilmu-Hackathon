import { notFound } from "next/navigation";
import { sampleOrdersOn } from "../../packages/screens/shop";
import type { SampleShop } from "../../ui/shop/chrome";
import { currentLanguage } from "../language";
import { shopHasSampleData, shopOnline } from "../store";
import { cartCount, readCart } from "./cart";

/**
 * What every customer page starts from: the shop's public facts, the reader's language, their cart and
 * whether the shop still shows sample data (and whether that sample shop takes orders: STOCKVIA_SAMPLE_ORDERS,
 * the judges' copy only). The shop page exists only in the real shop (404 in the demo).
 */
export async function shopPage() {
  const online = await shopOnline();
  if (!online) notFound();
  const [info, locale, cart, hasSample] = await Promise.all([online.front.info(), currentLanguage(), readCart(), shopHasSampleData()]);
  const sample: SampleShop = hasSample && (sampleOrdersOn(process.env) ? "orders" : "look");
  return { front: online.front, info, locale, cart, cartCount: cartCount(cart), sample };
}
