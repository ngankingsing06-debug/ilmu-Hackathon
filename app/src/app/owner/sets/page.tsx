import Link from "next/link";
import type { FoundSet } from "../../../packages/screens/shop";
import { localeTags, translate } from "../../../ui/locale";
import { PageHeader } from "../../../ui/page-header";
import { shareWords } from "../../../ui/owner/pairs";
import { TabBar } from "../../../ui/tabbar";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { shopSets } from "../../store";
import { OWNER_READY } from "../tabs";
import { notNowSet, publishSet, saveSetLimit, unpublishSet } from "./actions";
import "./sets.css";

export const dynamic = "force-dynamic";

const RECHECK_WORDS = { rule: "Still holds in the receipts", "early-sign": "Weakened: only an early sign now", "not-found": "Not found in the receipts any more" } as const;

/**
 * New set found (pic/stockvia-shop-2-backoffice.png, 8; ticket real-shop/10): the best pair rule as a two-item
 * set, its evidence in plain words, the price within the Owner's limit, the POS key, Publish or Not now.
 */
export default async function SetsPage({ searchParams }: { searchParams: Promise<{ pick?: string; problem?: string; published?: string }> }) {
  await requireRole("owner");
  const [query, locale, sets] = await Promise.all([searchParams, currentLanguage(), shopSets()]);
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  if (!sets) {
    return (
      <main>
        <PageHeader title="New set found" back="/owner/workspace?view=reports#pairs" />
        <div className="page"><p className="caption">{t("Sets for the customer shop are in the real shop.")}</p></div>
        <TabBar role="owner" active="/owner/workspace?view=reports" ready={OWNER_READY} />
      </main>
    );
  }
  const page = await sets.page();
  const offers: FoundSet[] = page.found ? [page.found, ...page.more] : [];
  const pick = Math.min(Math.max(0, Number(query.pick) || 0), Math.max(0, offers.length - 1));
  const set = offers[pick] ?? null;
  const money = new Intl.NumberFormat(localeTags[locale], { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rm = (n: number) => `RM ${money.format(n)}`;
  const percent = new Intl.NumberFormat(localeTags[locale], { maximumFractionDigits: 2 });
  const when = new Intl.DateTimeFormat(localeTags[locale], { day: "numeric", month: "short", timeZone: "Asia/Kuala_Lumpur" });
  const evidence = (s: FoundSet) => t("{c} receipts with {a} also have {b}; across the shop, {base} do.", {
    c: shareWords(locale, s.rule.confidence), a: s.a, b: s.b, base: shareWords(locale, s.rule.baseRate),
  });
  return (
    <main>
      <PageHeader title="New set found" subtitle={t("Sales intelligence")} back="/owner/workspace?view=reports#pairs" />
      <div className="page sets-page">
        {query.problem && <p className="card amber" role="alert">{t(query.problem)}</p>}
        {query.published && <p className="card white" role="status">{t("Published. Customers see it on the shop page.")}</p>}

        {set ? (
          <>
            <section className="card white sets-evidence" aria-labelledby="set-name">
              <h2 id="set-name" className="heading">{set.a} + {set.b}</h2>
              <p className="caption">
                {t("{both} of {withFrom} receipts with {a} also have {b}: {share}, against {base} across the shop.", {
                  both: set.rule.both, withFrom: set.rule.withFrom, a: set.a, b: set.b,
                  share: shareWords(locale, set.rule.confidence), base: shareWords(locale, set.rule.baseRate),
                })}{" "}
                {t("Holds in the last 4 weeks ({n} receipts).", { n: set.rule.recent.both })}{" "}
                {t("Not one of your own bundles.")}
              </p>
              <p className="caption">{t("Trade receipts kept apart · {weeks} weeks of receipts", { weeks: page.mining.weeks })}</p>
            </section>

            <form action={publishSet} className="sets-form">
              <input type="hidden" name="a" value={set.a} />
              <input type="hidden" name="b" value={set.b} />
              <label className="card white sets-key">
                <span className="strong">{t("POS key for the counter")}</span>
                <input className="field" name="posKey" maxLength={40} pattern="[A-Za-z0-9][A-Za-z0-9 ._+/\-]*" placeholder="TIN-BOARD" autoComplete="off" />
                <span className="caption">{t("Create it in the POS before publishing; without it the set is not offered for pickup or door delivery.")}</span>
              </label>

              <fieldset className="card white sets-discount">
                <legend className="sets-legend">
                  <span className="strong">{t("Set discount")}</span>
                  <span className="chip line-chip">{t("your limit {cap}%", { cap: percent.format(page.cap) })}</span>
                </legend>
                {set.saving > 0 && (
                  <label className="sets-choice">
                    <input type="radio" name="discount" value={set.discountPercent} defaultChecked />
                    <span className="caption">{t("{saving} off (rounded so it stays within {cap}%)", { saving: rm(set.saving), cap: percent.format(page.cap) })}</span>
                    <span className="sets-price">{rm(set.price)}</span>
                  </label>
                )}
                <label className="sets-choice">
                  <input type="radio" name="discount" value="0" defaultChecked={set.saving <= 0} />
                  <span className="caption">{t("No discount")}</span>
                  <span className="sets-price">{rm(set.total)}</span>
                </label>
              </fieldset>

              <p className="caption sets-see">{t("Customers will see")}</p>
              <div className="card white sets-preview">
                <div className="card-head">
                  <span className="strong">{t("{a} + {b} set", { a: set.a, b: set.b })}</span>
                  {set.saving > 0 && <span className="chip sets-save">{t("Save {saving}", { saving: rm(set.saving) })}</span>}
                </div>
                <p className="caption">{evidence(set)}</p>
              </div>

              <button type="submit" className="btn primary sets-publish">{t("Publish to shop")}</button>
            </form>
            <form action={notNowSet}>
              <input type="hidden" name="a" value={set.a} />
              <input type="hidden" name="b" value={set.b} />
              <button type="submit" className="btn">{t("Not now")}</button>
            </form>
            <p className="caption">{t("Receipts that use this set are left out of future mining, so the set can't prove itself.")}</p>

            {offers.length > 1 && (
              <section className="card white manage-stack" aria-labelledby="more-sets">
                <h2 id="more-sets" className="heading">{t("Other sets found")}</h2>
                <ul className="sets-list">
                  {offers.map((o, i) => i === pick ? null : (
                    <li key={`${o.a}+${o.b}`}><Link href={`/owner/sets?pick=${i}`}>{o.a} + {o.b}</Link> <span className="caption">· {evidence(o)}</span></li>
                  ))}
                </ul>
              </section>
            )}
          </>
        ) : (
          <section className="card white manage-stack" aria-labelledby="no-set">
            <h2 id="no-set" className="heading">{t("No set passes the tests yet")}</h2>
            <p className="caption">{t("A set is offered only when its two items are on 5 receipts or more together, more than chance week by week, and still in the last 4 weeks. The shop page shows categories without sets until then.")}</p>
            {page.mining.home.earlySigns.length > 0 && (
              <>
                <p className="caption">{t("Early signs (not offered as sets):")}</p>
                <ul className="sets-list">
                  {page.mining.home.earlySigns.slice(0, 5).map((r) => <li key={`${r.from}>${r.to}`}>{r.from} → {r.to} <span className="caption">· {t("{both} of {withFrom} receipts", { both: r.both, withFrom: r.withFrom })}</span></li>)}
                </ul>
              </>
            )}
            <Link className="text-link" href="/owner/workspace?view=reports#pairs">{t("All pairs in Sales intelligence")} ›</Link>
          </section>
        )}

        <section className="card white manage-stack" aria-labelledby="live-sets">
          <h2 id="live-sets" className="heading">{t("On the shop page")}</h2>
          {page.live.length ? (
            <ul className="sets-list">
              {page.live.map((s) => (
                <li key={s.id} className="sets-live">
                  <form action={unpublishSet.bind(null, s.id)} className="row-main">
                    <span className="strong">{s.a} + {s.b}</span>
                    <button type="submit" className="chip-select line">{t("Take off the shop")}</button>
                  </form>
                  <p className="caption">
                    {rm(s.price)}{s.saving > 0 ? ` · ${t("Save {saving}", { saving: rm(s.saving) })}` : ""} · {s.posKey ? t("POS key {key}", { key: s.posKey }) : t("Online payment only (no POS key)")} · {t("published {date}", { date: when.format(new Date(s.publishedAt)) })}
                  </p>
                  <p className={s.now === "rule" ? "caption" : "caption red-ink"}>{t(RECHECK_WORDS[s.now])}</p>
                </li>
              ))}
            </ul>
          ) : <p className="caption">{t("No set is published yet.")}</p>}
        </section>

        <form action={saveSetLimit} className="card white sets-limit">
          <label className="sets-limit-row">
            <span className="strong">{t("Most a set may take off")}</span>
            <span className="sets-limit-input"><input className="field" name="cap" type="number" min={0} max={30} step={0.5} defaultValue={page.cap} aria-describedby="limit-note" /> %</span>
          </label>
          <p id="limit-note" className="caption">{t("The set price is the items' total less this, rounded up to the next 10 sen, so the saving never goes over it.")}</p>
          <button type="submit" className="btn sm">{t("Save limit")}</button>
        </form>
      </div>
      <TabBar role="owner" active="/owner/workspace?view=reports" ready={OWNER_READY} />
    </main>
  );
}
