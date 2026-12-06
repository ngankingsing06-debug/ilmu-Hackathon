import { notFound } from "next/navigation";
import { currentLanguage } from "../language";
import { shopHasSampleData, shopOnline } from "../store";
import { cartCount, readCart } from "./cart";

/**
 * What every customer page starts from: the shop's public facts, the reader's language, their cart and
 * whether the shop still shows sample data. The shop page exists only in the real shop (404 in the demo).
 */
export async function shopPage() {
  const online = await shopOnline();
  if (!online) notFound();
  const [info, locale, cart, sample] = await Promise.all([online.front.info(), currentLanguage(), readCart(), shopHasSampleData()]);
  return { front: online.front, info, locale, cart, cartCount: cartCount(cart), sample };
}
