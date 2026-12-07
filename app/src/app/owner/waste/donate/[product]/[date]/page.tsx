import { localeTags, translate } from "../../../../../../ui/locale";
import { PageHeader } from "../../../../../../ui/page-header";
import { TabBar } from "../../../../../../ui/tabbar";
import { TookStepper } from "../../../../../../ui/owner/waste-took";
import { wordsFor } from "../../../../../errors";
import { currentLanguage } from "../../../../../language";
import { requireRole } from "../../../../../session";
import { shopWaste } from "../../../../../store";
import { OWNER_READY } from "../../../../tabs";
import { recordDonation, saveFoodBank, sendDonation } from "../../../actions";
import "../../../waste.css";

export const dynamic = "force-dynamic";

/**
 * Donate to a food bank (pic/stockvia-shop-9-trust-and-waste.png, 49; ticket real-shop/20): the food bank added once,
 * a prepared message the Owner sends from their own WhatsApp (Stockvia sends nothing), then "Took N of M".
 */
export default async function DonatePage({ params, searchParams }: { params: Promise<{ product: string; date: string }>; searchParams: Promise<{ problem?: string }> }) {
  await requireRole("owner");
  const [{ product, date }, query, locale, waste] = await Promise.all([params, searchParams, currentLanguage(), shopWaste()]);
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const productId = Number(product);
  const bank = waste ? await waste.foodBank() : null;
  let draft = null;
  let problem = query.problem ? query.problem.slice(0, 300) : null;
  if (waste && bank) {
    try {
      draft = await waste.donation(productId, date);
    } catch (e) {
      problem ??= wordsFor(e);
    }
  }
  const money = new Intl.NumberFormat(localeTags[locale], { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const hidden = <><input type="hidden" name="product" value={productId} /><input type="hidden" name="date" value={date} /></>;
  return (
    <main>
      <PageHeader title="Donate to a food bank" back="/owner/waste" />
      <div className="page waste-page">
        {!waste && <p className="caption">{t("Less waste is in the real shop.")}</p>}
        {problem && <p className="card amber" role="alert">{t(problem)}</p>}
        <div className="waste-split">
          {waste && (
            <form action={saveFoodBank} className="card white waste-card">
              {hidden}
              <h2 className="strong">{t("Your food bank (added once)")}</h2>
              <label className="waste-field"><span>{t("Name")}</span><input className="field" name="name" required maxLength={100} defaultValue={bank?.name ?? ""} placeholder="Food Aid Foundation" /></label>
              <label className="waste-field"><span>{t("WhatsApp")}</span><input className="field" name="whatsapp" inputMode="tel" maxLength={20} defaultValue={bank?.whatsapp ?? ""} placeholder="+60 12-345 6789" /></label>
              <label className="waste-field"><span>{t("Days they need before the date")}</span><input className="field" name="leadDays" type="number" min={0} max={14} required defaultValue={bank?.leadDays ?? 2} /></label>
              <p className="caption">{t("Klang Valley food banks that take shop stock: Food Aid Foundation, The Lost Food Project, Kechara Soup Kitchen. Ask yours once what they take.")}</p>
              <button type="submit" className="btn sm">{t(bank ? "Save food bank" : "Add food bank")}</button>
            </form>
          )}
          {draft && (
            <div className="waste-stack">
              <p className="waste-msg">{draft.message}</p>
              {!draft.waiting && (
                <form action={sendDonation}>
                  {hidden}
                  <button type="submit" className="btn primary">{t("Send from my WhatsApp")}</button>
                </form>
              )}
              {draft.waiting && (
                <form action={recordDonation} className="card white waste-card">
                  {hidden}
                  <h2 className="strong">{t("When it is collected")}</h2>
                  <TookStepper offered={draft.offered} label={t("taken")} words={t("Took {n} of {offered}", { n: "{n}", offered: draft.offered })} />
                  <button type="submit" className="btn sm">{t("Donated ✓")}</button>
                  <p className="caption">{t("Fewer taken: the rest goes back to the list. Not collected: record 0 and it is back on the list too.")}</p>
                </form>
              )}
              <p className="caption">{t("Once collected, it is recorded as donated: about {kg} kg ({rm} at what you paid). Only food still within its date is offered.", { kg: draft.kg ?? "—", rm: draft.rm === null ? "—" : `RM ${money.format(draft.rm)}` })}</p>
            </div>
          )}
        </div>
      </div>
      <TabBar role="owner" active="/owner" ready={OWNER_READY} />
    </main>
  );
}
