"use client";

import { useState } from "react";
import { shopKitPrice, type ShopKit } from "../../../../packages/screens/kit-price";
import { translate, type Locale } from "../../../../ui/locale";
import { rm } from "../../../../ui/shop/format";

/**
 * A Festival Kit on the customer page (pic/stockvia-shop-7-festival-kits.png, 4; ticket real-shop/15): every item
 * ticked; the customer unticks what they already have and the price follows (the same rounding as the order
 * function, which prices it again). The form sends the kit and the unticked items only, never a price.
 */
export function KitPicker({ kit, locale, add }: { kit: ShopKit; locale: Locale; add: (form: FormData) => Promise<void> }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const [without, setWithout] = useState<number[]>([]);
  const kept = kit.items.filter((i) => !without.includes(i.productId));
  const price = kept.length ? shopKitPrice(kit, without) : null;
  const toggle = (id: number) => setWithout((w) => (w.includes(id) ? w.filter((x) => x !== id) : [...w, id]));
  return (
    <form action={add}>
      <input type="hidden" name="kitId" value={kit.id} />
      {without.map((id) => <input key={id} type="hidden" name="without" value={id} />)}
      <section className="shop-card" aria-label={t("What is in the kit")}>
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
      {kit.alsoNeed.length > 0 && <p className="shop-note">{t("You also need (not sold here): {items}", { items: kit.alsoNeed.map((a) => `${t(a.name)}${a.unit === "pc" ? ` × ${a.amount}` : ` ${a.amount} ${a.unit}`}`).join(", ") })}</p>}
      <section className="shop-card gold" aria-live="polite" aria-label={t("Kit price")}>
        {price ? (
          <>
            <div className="shop-row">
              <span className="strong">{t(kept.length === 1 ? "1 item" : "{n} items", { n: kept.length })}</span>
              <span className="shop-price shop-kit-total">{rm(price.price)}</span>
            </div>
            <p className="shop-note">{price.saving > 0 ? t("{total} apart · you save {saving}", { total: rm(price.total), saving: rm(price.saving) }) : t("Same as buying the items apart")}</p>
          </>
        ) : <p className="shop-note">{t("Tick at least one item.")}</p>}
      </section>
      {kit.atCounter
        ? <button type="submit" className="shop-btn navy" disabled={!price}>{t("Add kit to cart")}</button>
        : <p className="shop-band out">{t("Online payment only: coming soon")}</p>}
    </form>
  );
}
