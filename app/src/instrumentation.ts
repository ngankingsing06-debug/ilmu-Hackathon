import { appMode, checkShopSecrets } from "./app/mode";

/**
 * Runs once when the server starts (Next.js instrumentation). The real shop refuses to start without its
 * signing secrets (ticket real-shop/01): better a failed deploy than random sign-outs in the shop.
 */
export function register(): void {
  if (appMode(process.env) === "shop") checkShopSecrets(process.env);
}
