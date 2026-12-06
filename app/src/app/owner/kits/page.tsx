import Link from "next/link";
import type { KitSuggestion } from "../../../packages/screens/shop";
import { localeTags, translate } from "../../../ui/locale";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { shopKits } from "../../store";
import { OWNER_READY } from "../tabs";
import { confirmFestivalDate, publishKit, unpublishKit } from "./actions";
import { draftFields, draftFrom, draftHref, paramsSource } from "./draft";
import "../sets/sets.css";
import "./kits.css";

export const dynamic = "force-dynamic";

const EASE_WORDS = { 1: "easy", 2: "takes an afternoon", 3: "needs practice" } as const;
const UNIT_WORDS = { pieces: "pieces", cakes: "cakes" } as const;

/**
 * Festival Kits (pic/stockvia-shop-7-festival-kits.png, 2 and 3; ticket real-shop/15): the coming festivals,
 * 3 kits for the chosen one ranked in code, then one kit customised (batch, swap, remove, confirm a proposed
 * match), priced within the Owner's limit and published to the shop, with its shelf card and share message.
 */
export default async function KitsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireRole("owner");
  const [params, locale, kits] = await Promise.all([searchParams, currentLanguage(), shopKits()]);
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  if (!kits) {
    return (
      <main>
        <PageHeader title="Festival Kits" back="/owner" />
        <div className="page"><p className="caption">{t("Festival Kits are in the real shop.")}</p></div>
        <TabBar role="owner" active="/owner" ready={OWNER_READY} />
      </main>
    );
  }
  const one = (name: string) => (Array.isArray(params[name]) ? params[name]![0] : params[name]) as string | undefined;
  const asked = draftFrom(paramsSource(params));
  let page: Awaited<ReturnType<typeof kits.page>>;
  let problem = one("problem") ?? null;
  try {
    page = await kits.page({ festival: one("f"), draft: asked });
  } catch (e) {
    problem = e instanceof Error ? e.message : String(e);
    page = await kits.page({ festival: one("f") });
  }
  const money = new Intl.NumberFormat(localeTags[locale], { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const rm = (n: number) => `RM ${money.format(n)}`;
  const percent = new Intl.NumberFormat(localeTags[locale], { maximumFractionDigits: 2 });
  const date = (d: string) => new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  const amount = (a: { amount: number; unit: string }) => (a.unit === "pc" ? `× ${a.amount}` : `${a.amount >= 1000 ? `${percent.format(a.amount / 1000)} ${a.unit === "g" ? "kg" : "L"}` : `${percent.format(a.amount)} ${a.unit}`}`);
  const festival = page.festival;
  const draft = page.draft;

  const suggestionCard = (s: KitSuggestion, best: boolean) => {
    const counted = s.plan.lines.length + s.plan.alsoNeed.length;
    return (
      <section key={s.recipe.key} className={`card white kits-suggestion${best ? " kits-best" : ""}`} aria-label={t(s.recipe.title)}>
        <div className="card-head">
          <h2 className="heading">{t("{title} · {n} {unit}", { title: t(s.recipe.title), n: s.plan.batch, unit: t(UNIT_WORDS[s.plan.batchUnit]) })}</h2>
          {best && <span className="chip sets-save">{t("Best fit")}</span>}
        </div>
        <p className="caption">
          {t("You sell {sold} of its {lines} lines", { sold: s.plan.lines.length, lines: counted })}
          {s.plan.alsoNeed.length > 0 && ` (${t("not {items}", { items: s.plan.alsoNeed.map((a) => t(a.name)).join(", ") })})`} · {t(EASE_WORDS[s.recipe.difficulty])}
        </p>
        <div className="kits-bar" aria-hidden="true"><i style={{ width: `${Math.round(s.plan.soldShare * 100)}%` }} /></div>
        <div className="kits-row">
          {s.availability.offered
            ? <span className="caption">{t("{n} items · enough above the buffer ✓", { n: s.plan.lines.length })}</span>
            : <span className="caption red-ink">{t("Not offered now: {items} below the buffer", { items: s.availability.short.map((x) => x.name).join(", ") })}</span>}
          <span className="sets-price">{rm(s.price.price)}{s.price.saving > 0 && <s className="caption kits-was">{rm(s.price.total)}</s>}</span>
        </div>
        <p className="caption">{t("Recipe: {source}", { source: s.recipe.source.kind === "team" ? t("Stockvia team library") : s.recipe.source.label })}{s.recipe.source.url && <> · <a className="text-link" href={s.recipe.source.url} target="_blank" rel="noreferrer">{t("source")}</a></>}</p>
        <Link className="btn primary sm" href={`/owner/kits?f=${festival!.id}&recipe=${s.recipe.key}`}>{t("Customise and publish")}</Link>
      </section>
    );
  };

  return (
    <main>
      <PageHeader title="Festival Kits" subtitle={festival ? t("{festival} · {date}", { festival: t(festival.name), date: date(festival.day1) }) : undefined} back={draft ? `/owner/kits?f=${festival!.id}` : "/owner"} />
      <div className="page sets-page kits-page">
        {problem && <p className="card amber" role="alert">{t(problem)}</p>}
        {one("published") && <p className="card white" role="status">{t("Published. Customers see the kit on the shop page.")}</p>}

        <nav className="kits-festivals" aria-label={t("Coming festivals")}>
          {page.festivals.filter((f) => f.festival !== "haji" && f.daysLeft <= 330).slice(0, 6).map((f) => (
            <Link key={f.id} href={`/owner/kits?f=${f.id}`} className="chip-select line" aria-pressed={f.id === festival?.id}>
              {t(f.name)} · {date(f.day1)}{f.needsConfirming ? " ?" : ""}{f.live > 0 ? ` · ${f.live} ✓` : ""}
            </Link>
          ))}
        </nav>

        {festival?.needsConfirming && (
          <form action={confirmFestivalDate} className="card amber kits-confirm">
            <h2 className="heading">{t("{festival}: confirm the date", { festival: t(festival.name) })}</h2>
            <p className="caption">{t("The gazetted list says {date}. Moon sighting can move it a day: confirm or change it once, and the alert and kits follow your date.", { date: date(festival.day1) })}</p>
            <input type="hidden" name="f" value={festival.id} />
            <input type="hidden" name="festival" value={festival.festival} />
            <input type="hidden" name="year" value={festival.year} />
            <label className="kits-date"><span className="caption">{t("Day 1")}</span><input className="field" type="date" name="day1" defaultValue={festival.day1} min={`${festival.year}-01-01`} max={`${festival.year}-12-31`} /></label>
            <button type="submit" className="btn sm">{t("Confirm this date")}</button>
          </form>
        )}

        {festival && !draft && (
          <>
            <p className="caption kits-note">{t(page.search.note)} {t("Only ingredient lists and quantities are used, never recipe text.")}</p>
            {festival.daysLeft > 56 && <p className="caption">{t("{days} days away: the alert opens 8 weeks before.", { days: festival.daysLeft })}</p>}
            {page.suggestions.length === 0 && <p className="card white caption">{t("No recipe for this festival fits what the shop sells yet.")}</p>}
            {page.suggestions.map((s, i) => suggestionCard(s, i === 0))}
          </>
        )}

        {festival && draft && (() => {
          const fields = draftFields(asked!, draft.plan.batch);
          const unconfirmed = draft.plan.lines.filter((l) => !l.confirmed);
          const canPublish = draft.availability.offered && unconfirmed.length === 0 && draft.plan.lines.length > 0;
          return (
            <>
              <h2 className="title kits-title">{t("{title} kit", { title: t(draft.recipe.title) })}</h2>
              <nav className="kits-festivals" aria-label={t("Batch size")}>
                {draft.recipe.batchChoices.map((n) => (
                  <Link key={n} href={draftHref(festival.id, asked!, draft.plan.batch, { batch: n })} className="chip-select line" aria-pressed={n === draft.plan.batch}>
                    {n} {t(UNIT_WORDS[draft.plan.batchUnit])}
                  </Link>
                ))}
              </nav>

              <form method="get" action="/owner/kits" className="card white kits-lines">
                <input type="hidden" name="f" value={festival.id} />
                {fields.filter(([k]) => k === "recipe" || k === "batch").map(([k, v]) => <input key={k} type="hidden" name={k} value={v} />)}
                {(asked!.removed ?? []).map((r) => <input key={`rm-${r}`} type="hidden" name="rm" value={r} />)}
                {draft.plan.lines.map((l) => {
                  const options = [l.product, ...l.choices.filter((c) => c.id !== l.product.id)];
                  return (
                    <div key={l.ingredient} className="kits-line">
                      <div className="kits-line-main">
                        <span className="strong">{t(l.ingredient)} · {amount(l.need)}</span>
                        <span className="kits-pick">
                          <select className="field" name={`x.${l.ingredient}`} defaultValue={l.product.id} aria-label={t("Product for {ingredient}", { ingredient: t(l.ingredient) })}>
                            {options.map((o) => <option key={o.id} value={o.id}>{o.name} · {rm(o.price)}</option>)}
                          </select>
                          <span className="caption">× {l.packs}</span>
                        </span>
                        {l.how === "proposed" && (
                          <label className="caption kits-check"><input type="checkbox" name="ok" value={l.ingredient} defaultChecked={l.confirmed} /> {t("ILMU suggested this product: tick if it is right")}</label>
                        )}
                        <label className="caption kits-check"><input type="checkbox" name="rm" value={l.ingredient} /> {t("Take out of the kit")}</label>
                      </div>
                      <span className="sets-price">{money.format(l.lineTotal)}</span>
                    </div>
                  );
                })}
                {draft.plan.removed.map((r) => (
                  <div key={r} className="kits-line kits-removed"><span className="caption"><s>{t(r)}</s> · {t("taken out")}</span><Link className="text-link caption" href={draftHref(festival.id, asked!, draft.plan.batch, { putBack: r })}>{t("Put back")}</Link></div>
                ))}
                {draft.plan.alsoNeed.length > 0 && <p className="caption">{t("Customers also need (not sold here): {items}", { items: draft.plan.alsoNeed.map((a) => `${t(a.name)} ${amount(a)}`).join(", ") })}</p>}
                <button type="submit" className="btn sm">{t("Update the kit")}</button>
              </form>

              <form action={publishKit} className="sets-form">
                <input type="hidden" name="f" value={festival.id} />
                {fields.map(([k, v], i) => <input key={`${k}-${i}`} type="hidden" name={k} value={v} />)}
                <fieldset className="card white sets-discount">
                  <legend className="sets-legend">
                    <span className="strong">{t("Kit discount")}</span>
                    <span className="chip line-chip">{t("your limit {cap}%", { cap: percent.format(page.cap) })}</span>
                  </legend>
                  {draft.price.saving > 0 && (
                    <label className="sets-choice">
                      <input type="radio" name="discount" value={page.cap} defaultChecked />
                      <span className="caption">{t("{saving} off (rounded so it stays within {cap}%)", { saving: rm(draft.price.saving), cap: percent.format(page.cap) })}</span>
                      <span className="sets-price">{rm(draft.price.price)}</span>
                    </label>
                  )}
                  <label className="sets-choice">
                    <input type="radio" name="discount" value="0" defaultChecked={draft.price.saving <= 0} />
                    <span className="caption">{t("No discount")}</span>
                    <span className="sets-price">{rm(draft.price.total)}</span>
                  </label>
                </fieldset>
                <label className="card white sets-key">
                  <span className="strong">{t("POS discount key for the counter")}</span>
                  <input className="field" name="posKey" maxLength={40} pattern="[A-Za-z0-9][A-Za-z0-9 ._+/\-]*" placeholder="KIT-TART" autoComplete="off" />
                  <span className="caption">{t("Create it in the POS first; without it the kit is not offered for pickup or door delivery.")}</span>
                </label>
                <label className="card white sets-key">
                  <span className="strong">{t("Kits you expect to sell before the festival")}</span>
                  <input className="field" name="expected" type="number" min={0} max={10000} step={1} defaultValue={10} />
                  <span className="caption">{t("Your estimate: the festival stock plan adds it to each item's demand.")}</span>
                </label>
                <p className="caption sets-see">{t("Customers will see")}</p>
                <div className="card white sets-preview">
                  <div className="card-head">
                    <span className="strong">{t("{festival} kit: {title} ({n})", { festival: t(festival.name), title: t(draft.recipe.title), n: draft.plan.batch })}</span>
                    {draft.price.saving > 0 && <span className="chip sets-save">{t("Save {saving}", { saving: rm(draft.price.saving) })}</span>}
                  </div>
                  <p className="caption">{t("Untick what you already have; the price follows.")}</p>
                </div>
                {!draft.availability.offered && <p className="card amber caption" role="alert">{t("Not offered now: {items} below the buffer", { items: draft.availability.short.map((x) => x.name).join(", ") })}</p>}
                {unconfirmed.length > 0 && <p className="card amber caption" role="alert">{t("Tick the suggested products first: {items}", { items: unconfirmed.map((l) => t(l.ingredient)).join(", ") })}</p>}
                <button type="submit" className="btn primary sets-publish" disabled={!canPublish}>{t("Publish to shop")}</button>
              </form>
            </>
          );
        })()}

        <section className="card white manage-stack" aria-labelledby="live-kits">
          <h2 id="live-kits" className="heading">{t("Kits on the shop page")}</h2>
          {page.live.length ? (
            <ul className="sets-list">
              {page.live.map((k) => {
                const share = kits.share(k, locale);
                return (
                  <li key={k.id} className="sets-live">
                    <form action={unpublishKit.bind(null, k.id)} className="row-main">
                      <span className="strong">{t(k.title)} ({k.batch})</span>
                      <button type="submit" className="chip-select line">{t("Take off the shop")}</button>
                    </form>
                    <p className="caption">
                      {t(FESTIVAL_NAME[k.festival])} · {rm(k.price)}{k.saving > 0 ? ` · ${t("Save {saving}", { saving: rm(k.saving) })}` : ""} · {k.posKey ? t("POS key {key}", { key: k.posKey }) : t("Online payment only (no POS key)")}
                    </p>
                    {!k.offeredNow && <p className="caption red-ink">{t("Hidden on the shop page now: an item is below its buffer.")}</p>}
                    <p className="kits-actions">
                      <Link className="chip-select line" href={`/owner/kits/${k.id}/card`}>{t("Shelf card")}</Link>
                      <a className="chip-select line" href={share.whatsapp} target="_blank" rel="noreferrer">{t("Share on WhatsApp ›")}</a>
                    </p>
                  </li>
                );
              })}
            </ul>
          ) : <p className="caption">{t("No kit is on the shop page yet.")}</p>}
        </section>
      </div>
      <TabBar role="owner" active="/owner" ready={OWNER_READY} />
    </main>
  );
}

const FESTIVAL_NAME = { cny: "Chinese New Year", raya: "Hari Raya Aidilfitri", haji: "Hari Raya Haji", "mid-autumn": "Mid-Autumn Festival", deepavali: "Deepavali", christmas: "Christmas" } as const;
