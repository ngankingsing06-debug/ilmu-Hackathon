import { notFound } from "next/navigation";

/**
 * Any /shop path that matches no page (an old or mistyped link, review 2026-12-07 r2): the shop's own "not in the
 * shop" page (../not-found.tsx), never the app's root page with the Owner's button. Next.js gives a segment's
 * not-found only to notFound() calls, so this catch-all makes the call.
 */
export default function MissingShopPage(): never {
  notFound();
}
