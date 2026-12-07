import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { shopName } from "../../ui/shop/chrome";
import { CUSTOMER_PAPER } from "../../ui/shop/manifest";
import { shopOnline } from "../store";

/**
 * The customer app's own name and install manifest (grilling-log Q55, review 2026-12-07 r1): "Add to home screen"
 * from any shop page opens /shop as the shop, never the Owner's Stockvia sign-in, and the tab reads the shop's name.
 */
export async function generateMetadata(): Promise<Metadata> {
  const online = await shopOnline();
  const name = online ? shopName(await online.front.info()) : "Shop";
  return {
    title: { default: name, template: `%s · ${name}` },
    manifest: "/shop/manifest.webmanifest",
    appleWebApp: { capable: true, title: name, statusBarStyle: "default" },
  };
}

export const viewport: Viewport = { themeColor: CUSTOMER_PAPER };

export default function ShopLayout({ children }: { children: ReactNode }) {
  return children;
}
