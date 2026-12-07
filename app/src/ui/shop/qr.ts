// The counter QR (grilling-log Q55, Q59; pic/v3-customer/04): printed once, it keeps working, because it holds the
// fixed address /qr on the shop's own origin and our server sends /qr on to the shop. Encoded here on the server
// with uqr (research/2026-12-07-qr-library.md): error correction M, the standard 4-module quiet zone.
import { encode } from "uqr";

/**
 * Where printed codes point (Q59: the shop's free vercel.app address). STOCKVIA_QR_ORIGIN when set, else the shop's
 * own address: a shop that later moves STOCKVIA_SHOP_URL to a domain of its own sets STOCKVIA_QR_ORIGIN to the old
 * vercel.app address, so new posters match the ones already up and none depends on the paid domain (review r1).
 */
export function counterOrigin(qrOrigin: string | undefined, shopOrigin: string): string {
  const value = qrOrigin?.trim();
  if (!value) return shopOrigin;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error("STOCKVIA_QR_ORIGIN must be an https:// address, such as https://your-shop.vercel.app");
  }
  // A code that stays up for years: https only (http just for a local run), as the error says (review r2).
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1";
  if (url.protocol !== "https:" && !(local && url.protocol === "http:")) throw new Error("STOCKVIA_QR_ORIGIN must be an https:// address, such as https://your-shop.vercel.app");
  return url.origin;
}

/** The address the code holds, and how the poster writes it for someone who types it in. */
export function counterAddress(shopUrl: string): { url: string; shown: string } {
  const origin = new URL(shopUrl);
  return { url: `${origin.origin}/qr`, shown: `${origin.host}/qr` };
}

/** The code's modules: its side (quiet zone included), the dark ones as "x,y", and one SVG path drawing them. */
export function qrModules(text: string): { size: number; dark: Set<string>; path: string } {
  const code = encode(text, { ecc: "M", border: 4 });
  const dark = new Set<string>();
  let path = "";
  code.data.forEach((row, y) => row.forEach((on, x) => {
    if (!on) return;
    dark.add(`${x},${y}`);
    path += `M${x} ${y}h1v1h-1z`;
  }));
  return { size: code.size, dark, path };
}
