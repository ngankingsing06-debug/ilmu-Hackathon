import Link from "next/link";
import { localeTags, translate } from "../../../../ui/locale";
import { dayOf, LessWasteCard } from "../../../../ui/owner/less-waste";
import { PageHeader } from "../../../../ui/page-header";
import { TabBar } from "../../../../ui/tabbar";
import { currentLanguage } from "../../../language";
import { requireRole } from "../../../session";
import { shopWaste } from "../../../store";
import { OWNER_READY } from "../../tabs";
import "../waste.css";

export const dynamic = "force-dynamic";

/** Less waste this month, each batch and what was thrown away (51 "See each batch ›"; ticket real-shop/20). */
export default async function LessWasteMonthPage() {
  await requireRole("owner");
  const [locale, waste] = await Promise.all([currentLanguage(), shopWaste()]);
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const card = waste ? await waste.lessWaste() : null;
  const kg = new Intl.NumberFormat(localeTags[locale], { maximumFractionDigits: 2 });
  return (
    <main>
      <PageHeader title="Less waste" back="/owner" />
      <div className="page waste-page">
        {!card && <p className="caption">{t("Less waste is in the real shop.")}</p>}
        {card && (
          <div className="waste-split">
            <LessWasteCard locale={locale} card={card} nearDate={0} eachBatch={false} />
            <section className="card white waste-card" aria-labelledby="each-batch">
              <h2 id="each-batch" className="heading">{t("Each batch")}</h2>
              {card.batches.length ? (
                <ul className="waste-list">
                  {card.batches.map((b) => (
                    <li key={`${b.productId}-${b.expiryDate}`}>
                      <Link href={`/owner/waste/batch/${b.productId}/${b.expiryDate}`}>{t("{product} · batch to {date}", { product: b.product, date: dayOf(locale, b.expiryDate) })} ›</Link>
                      <span className="caption"> · {t("{n} fewer thrown than expected", { n: b.outcome.fewerThrown.units })}</span>
                    </li>
                  ))}
                </ul>
              ) : <p className="caption">{t("No batch was cleared, set or donated this month yet.")}</p>}
              <h2 className="heading">{t("Thrown away")}</h2>
              {card.thrownLines.length ? (
                <ul className="waste-list">
                  {card.thrownLines.map((l, i) => (
                    <li key={i} className="caption">{l.product}{l.expiryDate ? ` · ${dayOf(locale, l.expiryDate)}` : ""} · {l.amount.units} · {l.amount.kg === null ? "—" : `${kg.format(l.amount.kg)} kg`}</li>
                  ))}
                </ul>
              ) : <p className="caption">{t("Nothing thrown away this month.")}</p>}
            </section>
          </div>
        )}
      </div>
      <TabBar role="owner" active="/owner" ready={OWNER_READY} />
    </main>
  );
}
