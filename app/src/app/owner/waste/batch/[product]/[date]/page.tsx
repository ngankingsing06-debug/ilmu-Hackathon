import { translate } from "../../../../../../ui/locale";
import { BatchStoryView, dayOf } from "../../../../../../ui/owner/less-waste";
import { PageHeader } from "../../../../../../ui/page-header";
import { TabBar } from "../../../../../../ui/tabbar";
import { wordsFor } from "../../../../../errors";
import { currentLanguage } from "../../../../../language";
import { requireRole } from "../../../../../session";
import { shopWaste } from "../../../../../store";
import { OWNER_READY } from "../../../../tabs";
import "../../../waste.css";

export const dynamic = "force-dynamic";

/** What happened to one batch (pic/stockvia-shop-9-trust-and-waste.png, 50; ticket real-shop/20). */
export default async function BatchPage({ params }: { params: Promise<{ product: string; date: string }> }) {
  await requireRole("owner");
  const [{ product, date }, locale, waste] = await Promise.all([params, currentLanguage(), shopWaste()]);
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  let story = null;
  let problem: string | null = null;
  if (waste) {
    try {
      story = await waste.batch(Number(product), date);
    } catch (e) {
      problem = wordsFor(e);
    }
  }
  return (
    <main>
      <PageHeader title={story ? t("{product} · batch to {date}", { product: story.product, date: dayOf(locale, story.expiryDate) }) : "What happened to one batch"} back="/owner/waste/month" />
      <div className="page waste-page">
        {!waste && <p className="caption">{t("Less waste is in the real shop.")}</p>}
        {problem && <p className="card amber" role="alert">{t(problem)}</p>}
        {story && <div className="waste-split"><BatchStoryView locale={locale} story={story} /></div>}
      </div>
      <TabBar role="owner" active="/owner" ready={OWNER_READY} />
    </main>
  );
}
