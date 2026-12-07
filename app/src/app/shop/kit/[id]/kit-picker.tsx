"use client";

import { useState } from "react";
import { shopKitPrice, type ShopKit } from "../../../../packages/screens/kit-price";
import { translate, type Locale } from "../../../../ui/locale";
import { rm } from "../../../../ui/shop/format";
import { PendingButton } from "../../../../ui/shop/pending-button";

/**
 * A Festival Kit on the customer page (pic/v3-customer/01, screen 3; ticket real-shop/15): every item ticked (or as
 * the cart had it); the customer unticks what they already have and the price follows (the same rounding as the
 * order function, which prices it again). The form sends the kit and the unticked items only, never a price.
 */
export function KitPicker({ kit, locale, add, initialWithout = [], changing = false }: {
  kit: ShopKit; locale: Locale; add: (form: FormData) => Promise<void>;
  /** Opened from the cart: the choices the cart has, and saving them keeps how many kits there are. */
  initialWithout?: number[]; changing?: boolean;
}) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const [without, setWithout] = useState<number[]>(initialWithout);
  const kept = kit.items.filter((i) => !without.includes(i.productId));
  const price = kept.length ? shopKitPrice(kit, without) : null;
  const toggle = (id: number) => setWithout((w) => (w.includes(id) ? w.filter((x) => x !== id) : [...w, id]));
  return (
    <form action={add} style={{ display: "flex", flexDirection: "column", gap: 12 }}>
      <input type="hidden" name="kitId" value={kit.id} />
      {changing && <input type="hidden" name="change" value="1" />}
      {without.map((id) => <input key={id} type="hidden" name="without" value={id} />)}
      <p className="shop-note">{t("Tap what you already have at home; the price follows.")}</p>
      <section className="shop-card white" aria-label={t("What is in the kit")}>
        {kit.items.map((i) => {
          const on = !without.includes(i.productId);
          return (
            <label key={i.productId} className="shop-kit-line">
              <input type="checkbox" checked={on} onChange={() => toggle(i.productId)} aria-label={t("{name}: in the kit", { name: i.name })} />
              <span className="grow">
                <span className={on ? undefined : "shop-kit-off"}>{i.name}{i.packs > 1 ? ` × ${i.packs}` : ""}</span>
                <span className="shop-note" style={{ display: "block" }}>{on ? t(i.ingredient) : t("I have this")}</span>
              </span>
              <span className={on ? "shop-price" : "shop-was"}>{rm(i.price * i.packs)}</span>
            </label>
          );
        })}
      </section>
      {kit.alsoNeed.length > 0 && <p className="shop-note">ⓘ {t("You also need (not sold here): {items}", { items: kit.alsoNeed.map((a) => `${t(a.name)}${a.unit === "pc" ? ` × ${a.amount}` : ` ${a.amount} ${a.unit}`}`).join(", ") })}</p>}
      <section className="shop-card" aria-live="polite" aria-label={t("Kit price")}>
        {price ? (
          <div className="shop-row" style={{ alignItems: "center" }}>
            <span>
              <span className="strong" style={{ display: "block" }}>{t(kept.length === 1 ? "1 item" : "{n} items", { n: kept.length })}</span>
              <span className="shop-note">{price.saving > 0 ? t("{total} apart · you save {saving}", { total: rm(price.total), saving: rm(price.saving) }) : t("Same as buying the items apart")}</span>
            </span>
            <span className="shop-price huge">{rm(price.price)}</span>
          </div>
        ) : <p className="shop-note">{t("Tick at least one item.")}</p>}
      </section>
      {kit.atCounter
        ? <PendingButton className="shop-btn" disabled={!price}>{!price ? t("Add kit to cart") : changing ? t("Save changes · {amount}", { amount: rm(price.price) }) : t(kept.length === 1 ? "Add 1 item · {amount}" : "Add {n} items · {amount}", { n: kept.length, amount: rm(price.price) })}</PendingButton>
        : <p className="shop-band out">{t("Online payment only: coming soon")}</p>}
    </form>
  );
}
