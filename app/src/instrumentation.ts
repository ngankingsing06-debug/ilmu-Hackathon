import { appMode, checkShopSecrets, checkShopUrl } from "./app/mode";

/**
 * Runs once when the server starts (Next.js instrumentation). The real shop refuses to start without its
 * signing secrets (ticket real-shop/01): better a failed deploy than random sign-outs in the shop. A production
 * shop also needs its public address, STOCKVIA_SHOP_URL (review r2 nit).
 */
export function register(): void {
  if (appMode(process.env) !== "shop") return;
  checkShopSecrets(process.env);
  checkShopUrl(process.env);
}
