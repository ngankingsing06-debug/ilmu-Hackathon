import Link from "next/link";
import { notFound } from "next/navigation";
import { localeTags, translate } from "../../../../../ui/locale";
import { currentLanguage } from "../../../../language";
import { requireRole } from "../../../../session";
import { shopKits } from "../../../../store";
import "../../../sets/sets.css";
import "../../kits.css";

export const dynamic = "force-dynamic";

const FESTIVAL_WORDS = { cny: "Chinese New Year kit", raya: "Hari Raya kit", haji: "Hari Raya Haji kit", "mid-autumn": "Mid-Autumn kit", deepavali: "Deepavali kit", christmas: "Christmas kit" } as const;

/**
 * The kit's shelf card (pic/stockvia-shop-7-festival-kits.png, 5; ticket real-shop/15): printed and put next to
 * the items. The kit's items and price, the link where a customer leaves out what they already have, the POS key.
 */
export default async function ShelfCard({ params }: { params: Promise<{ id: string }> }) {
  await requireRole("owner");
  const [{ id }, locale, kits] = await Promise.all([params, currentLanguage(), shopKits()]);
  if (!kits || !/^\d{1,12}$/.test(id)) notFound();
  const kit = await kits.kit(Number(id));
  if (!kit) notFound();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const money = new Intl.NumberFormat(localeTags[locale], { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rm = (n: number) => `RM ${money.format(n)}`;
  const link = kits.link(kit.id);
  return (
    <main className="page">
      <p className="kits-no-print kits-actions">
        <Link className="chip-select line" href="/owner/kits">‹ {t("Festival Kits")}</Link>
        <span className="caption">{t("Print this page (Ctrl+P) and put the card by the items.")}</span>
      </p>
      <article className="kits-shelf" aria-label={t("Shelf card")}>
        <p className="caption">{t(FESTIVAL_WORDS[kit.festival])} · {t("for {n} {unit}", { n: kit.batch, unit: t(kit.batchUnit) })}</p>
        <h1>{t(kit.title)}</h1>
        <ul>
          {kit.items.map((i) => <li key={i.position}>{i.name}{i.packs > 1 ? ` × ${i.packs}` : ""}</li>)}
        </ul>
        <div className="kits-row">
          <span className="kits-big">{rm(kit.price)}</span>
          {kit.saving > 0 && <span className="chip sets-save">{t("Save {saving}", { saving: rm(kit.saving) })}</span>}
        </div>
        <p className="caption">{t("Have some already? Choose online and pay only for the rest:")}</p>
        <p className="kits-link">{link}</p>
        {kit.posKey && <p className="caption">{t("At the counter: {key}", { key: kit.posKey })}</p>}
        {kit.alsoNeed.length > 0 && <p className="caption">{t("Not in the kit: {items}", { items: kit.alsoNeed.map((a) => t(a.name)).join(", ") })}</p>}
      </article>
    </main>
  );
}
