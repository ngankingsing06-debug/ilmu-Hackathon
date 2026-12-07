"use client";

import { useState } from "react";
import { translate, type Locale } from "../locale";
import { rm } from "./format";
import { PendingButton } from "./pending-button";

/**
 * Quantity and "Add N · RM x" on a product page (pic/v3-customer/02, screen 6). The form sends the product and the
 * quantity only; the server prices the cart and the order again.
 */
export function AddQuantity({ productId, price, most, back, locale, add }: {
  productId: number; price: number; most: number; back: string; locale: Locale; add: (form: FormData) => Promise<void>;
}) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const [n, setN] = useState(1);
  return (
    <form action={add} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <input type="hidden" name="productId" value={productId} />
      <input type="hidden" name="quantity" value={n} />
      <input type="hidden" name="back" value={back} />
      <div className="shop-row" style={{ alignItems: "center" }}>
        <span className="strong">{t("How many")}</span>
        <span className="shop-stepper">
          <button type="button" onClick={() => setN((x) => Math.max(1, x - 1))} disabled={n <= 1} aria-label={t("One less")}>−</button>
          <span className="n" aria-live="polite">{n}</span>
          <button type="button" onClick={() => setN((x) => Math.min(most, x + 1))} disabled={n >= most} aria-label={t("One more")}>+</button>
        </span>
      </div>
      <PendingButton className="shop-btn">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="9" cy="20" r="1.5" /><circle cx="18" cy="20" r="1.5" /><path d="M2 3h3l2.6 12.2a2 2 0 0 0 2 1.6h7.9a2 2 0 0 0 2-1.5L21 8H6" /></svg>
        {t("Add {n} · {amount}", { n, amount: rm(Math.round(price * n * 100) / 100) })}
      </PendingButton>
    </form>
  );
}
