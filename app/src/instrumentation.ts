import { checkMode, checkShopSecrets, checkShopUrl } from "./app/mode";

/**
 * Runs once when the server starts (Next.js instrumentation). An environment written for the old demo mode stops
 * it (mode.ts). The shop refuses to start without its
 * signing secrets (ticket real-shop/01): better a failed deploy than random sign-outs in the shop. A production
 * shop also needs its public address, STOCKVIA_SHOP_URL (review r2 nit).
 */
export function register(): void {
  checkMode(process.env);
  checkShopSecrets(process.env);
  checkShopUrl(process.env);
}
