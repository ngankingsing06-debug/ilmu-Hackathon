// The customer app's install manifest (grilling-log Q55 "web, add to home screen"; review 2026-12-07 r1). The root
// manifest is the Owner and Staff app's (Stockvia, opens the sign-in); a customer who adds the shop to the home
// screen gets this one: it opens /shop, stays inside it, and is named and coloured as the shop (tokens.css
// --cust-paper). The icons are still Stockvia's until the shop has its own.

export interface ShopManifest {
  id: string;
  name: string;
  short_name: string;
  description: string;
  start_url: string;
  scope: string;
  display: "standalone";
  background_color: string;
  theme_color: string;
  icons: { src: string; sizes: string; type: string; purpose: string }[];
}

/** tokens.css --cust-paper, as the manifest and the browser bar need a colour, not a CSS variable (manifest.test). */
export const CUSTOMER_PAPER = "rgb(255, 255, 255)";

export function shopManifest(shop: string): ShopManifest {
  const name = shop.trim() || "Shop";
  const short = name.length <= 12 ? name : name.split(/\s+/).reduce((s, w) => (s && `${s} ${w}`.length > 12 ? s : s ? `${s} ${w}` : w.slice(0, 12)), "");
  return {
    id: "/shop",
    name,
    short_name: short,
    description: `Order from ${name}: pickup or delivery.`,
    start_url: "/shop",
    scope: "/shop",
    display: "standalone",
    background_color: CUSTOMER_PAPER,
    theme_color: CUSTOMER_PAPER,
    icons: [
      { src: "/stockvia-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/stockvia-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/stockvia-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
