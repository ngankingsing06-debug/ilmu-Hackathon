import Link from "next/link";
import { translate } from "../../../ui/locale";
import { NearDateCards } from "../../../ui/owner/less-waste";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { shopWaste } from "../../store";
import { OWNER_READY } from "../tabs";
import { clearBatch, makeClearanceSet, notNowBatch } from "./actions";
import "./waste.css";

export const dynamic = "force-dynamic";

const DONE_WORDS = {
  clear: "Cleared. Add the key in your POS and print the labels; Staff see the task to move every pack of the date.",
  set: "The clearance set is on the shop page until the date. Add its key in your POS for the counter.",
  donated: "Recorded. What the food bank did not take is back on the list.",
} as const;

/** Sell before it expires (pic/stockvia-shop-9-trust-and-waste.png, 48; ticket real-shop/20). */
export default async function NearDatePage({ searchParams }: { searchParams: Promise<{ problem?: string; done?: string }> }) {
  await requireRole("owner");
  const [query, locale, waste] = await Promise.all([searchParams, currentLanguage(), shopWaste()]);
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const cards = waste ? await waste.nearDate() : [];
  const done = query.done && query.done in DONE_WORDS ? DONE_WORDS[query.done as keyof typeof DONE_WORDS] : null;
  return (
    <main>
      <PageHeader title="Sell before it expires" back="/owner" />
      <div className="page waste-page">
        {!waste && <p className="caption">{t("Less waste is in the real shop.")}</p>}
        {query.problem && <p className="card amber" role="alert">{t(query.problem.slice(0, 300))}</p>}
        {done && <p className="card white" role="status">{t(done)}</p>}
        {waste && cards.length === 0 && <p className="card white caption">{t("Nothing is near its date: no batch has 5 days or less left.")}</p>}
        {waste && cards.length > 0 && <div className="waste-grid"><NearDateCards locale={locale} cards={cards} clear={clearBatch} notNow={notNowBatch} makeSet={makeClearanceSet} /></div>}
        <p className="caption waste-note">{t("Clearance from 4 days left, all of that date at one price; sets or donation from 5 (donation while 3+ remain). Never below cost. Goods sell through their date; Staff pull them the day after.")}</p>
        {waste && <Link className="text-link" href="/owner/waste/month">{t("Less waste this month")} ›</Link>}
      </div>
      <TabBar role="owner" active="/owner" ready={OWNER_READY} />
    </main>
  );
}
