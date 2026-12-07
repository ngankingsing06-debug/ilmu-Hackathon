import Link from "next/link";
import type { ShopProduct } from "../../packages/customer-shop/index";
import { translate, type Locale } from "../locale";
import { bandWords, plainMoney } from "./format";
import { productIcon } from "./shelves";
import { groupVariants } from "./variants";

/** How a band reads in a row: underlined "Few left", bold "In stock", red when it cannot be ordered. */
export const bandClass = (p: Pick<ShopProduct, "band" | "orderable">) => `shop-band ${!p.orderable ? "out" : p.band === "few" ? "few" : p.band === "in_stock" ? "in" : ""}`;

const RANK = { in_stock: 0, few: 1, same_day: 2, back: 3, out: 4 } as const;

/**
 * Product rows (pic/v3-customer/02, screen 5): picture tile, name, band, price, and a round black "+" that adds one
 * (a grey "+" when it cannot be ordered). The sizes of one product are one row, "4 sizes · from RM 12.90", whose "›"
 * opens the product page to choose the size. `back` is the page "+" comes back to.
 */
export function ProductRows({ products, locale, back, add }: { products: ShopProduct[]; locale: Locale; back: string; add: (form: FormData) => Promise<void> }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  return (
    <ul className="shop-items">
      {groupVariants(products).map((row) => {
        if (row.kind === "sizes") {
          const best = [...row.sizes].map((s) => s.product).sort((a, b) => Number(b.orderable) - Number(a.orderable) || RANK[a.band] - RANK[b.band])[0]!;
          const first = row.sizes.find((s) => s.product.orderable)?.product ?? row.sizes[0]!.product;
          return (
            <li key={`sizes-${first.id}`} className="shop-item">
              <span className="shop-ico" aria-hidden="true">{productIcon(row.name, first.category)}</span>
              <Link href={`/shop/p/${first.id}`} className="grow">
                <span className="nm">{row.name}</span>
                <span className="mt"><span className="keep">{t("{n} sizes", { n: row.sizes.length })} · </span><span className={bandClass(best)}>{bandWords(best.band, best.backOn, locale)}</span></span>
              </Link>
              <span className="shop-price row">{t("from {amount}", { amount: plainMoney(row.from) })}</span>
              <Link href={`/shop/p/${first.id}`} className="shop-add" aria-label={t("Choose a size of {name}", { name: row.name })}>›</Link>
            </li>
          );
        }
        const p = row.product;
        return (
          <li key={p.id} className="shop-item">
            <span className="shop-ico" aria-hidden="true">{productIcon(p.name, p.category)}</span>
            <Link href={`/shop/p/${p.id}`} className="grow">
              <span className="nm">{p.name}</span>
              <span className="mt"><span className={bandClass(p)}>{bandWords(p.band, p.backOn, locale)}</span></span>
            </Link>
            <span className="shop-price row">{plainMoney(p.price)}</span>
            {p.orderable ? (
              <form action={add}>
                <input type="hidden" name="productId" value={p.id} />
                <input type="hidden" name="quantity" value="1" />
                <input type="hidden" name="back" value={back} />
                <button type="submit" className="shop-add" aria-label={t("Add one {name} to the cart", { name: p.name })}>+</button>
              </form>
            ) : (
              <button type="button" className="shop-add" disabled aria-label={t("{name} cannot be ordered online right now", { name: p.name })}>+</button>
            )}
          </li>
        );
      })}
    </ul>
  );
}
