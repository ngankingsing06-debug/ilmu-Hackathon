import Link from "next/link";
import type { OwnerSetsPage } from "../../packages/screens/shop";
import { ReportTable } from "../report-table";
import { localeTags, translate, type Locale } from "../locale";

type Rule = OwnerSetsPage["mining"]["home"]["rules"][number];

/** "6 in 10" for 10% or more, else "3 in 100": receipts, never customers (spec "Shelf cards"). */
export function shareWords(locale: Locale, share: number): string {
  return share >= 0.095
    ? translate(locale, "{n} in 10", { n: Math.round(share * 10) })
    : translate(locale, "{n} in 100", { n: Math.max(1, Math.round(share * 100)) });
}

const SIGN_WORDS = {
  new: "Only in the last 4 weeks",
  faded: "Not holding in the last 4 weeks",
  thin: "Too few receipts in either period",
} as const;
const signOf = (r: Rule): keyof typeof SIGN_WORDS => r.sign ?? "thin";

/**
 * Sales intelligence in the shop (ticket real-shop/10): pairs bought together, ranked by evidence (the
 * lower bound of "of the receipts with A, the share that also have B" minus how often B is bought anyway),
 * early signs apart, trade receipts apart. Every number is computed in code.
 */
export function PairsSection({ page, locale }: { page: OwnerSetsPage; locale: Locale }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const numbers = new Intl.NumberFormat(localeTags[locale], { maximumFractionDigits: 1 });
  const { mining } = page;
  const row = (r: Rule, last: string) => [
    r.from, r.to, `${r.both} / ${r.withFrom}`, shareWords(locale, r.confidence), shareWords(locale, r.baseRate),
    `${r.recent.both}`, `${numbers.format(r.lift)}×`, last,
  ];
  const columns = ["Customers who buy", "Also buy", "Receipts with both / with the first", "Share", "Across the shop", "Both, last 4 weeks", "Lift", "What it is"];
  return (
    <div id="pairs" className="manage-stack">
      <section className="card white manage-stack">
        <h3 className="heading">{t("Bought together")}</h3>
        <p className="caption">
          {t("{receipts} receipts over {weeks} weeks; {items} items on 5 receipts or more; {tested} pairs tested.", { receipts: mining.home.receipts, weeks: mining.weeks, items: mining.home.items, tested: mining.home.tested })}{" "}
          {t("A pair is shown only when it is on 5 receipts or more and is bought together more than chance week by week, with at most 1 in 10 shown pairs expected to be chance. Trade receipts are kept apart; lines at RM 0.00 under one of your own bundles are left out.")}
        </p>
        {page.found
          ? <Link className="btn primary sm manage-link" href="/owner/sets">{t("New set found: {a} + {b}", { a: page.found.a, b: page.found.b })}</Link>
          : <p className="caption">{t("No new set to offer. Published sets and the ones you put off are on the sets page.")} <Link href="/owner/sets">{t("Sets")} ›</Link></p>}
      </section>
      <ReportTable name="Pairs bought together" insight numericColumns={[2, 5, 6]} photoColumns={[0, 1]} columns={columns}
        rows={mining.home.rules.map((r) => row(r, t("Rule: holds in the last 4 weeks")))} empty="No pair passes the tests yet." />
      <ReportTable name="Early signs" insight numericColumns={[2, 5, 6]} photoColumns={[0, 1]} columns={columns}
        rows={mining.home.earlySigns.map((r) => row(r, t(SIGN_WORDS[signOf(r)])))} empty="No early signs." />
      <p className="caption">{t("Early signs are not offered as sets: watch them, do not act on them yet.")}</p>
      <ReportTable name="Trade receipts: pairs bought together" insight numericColumns={[2, 5, 6]} columns={columns}
        rows={mining.trade.rules.map((r) => row(r, t("Rule: holds in the last 4 weeks")))} empty="No pair passes the tests yet." />
    </div>
  );
}
