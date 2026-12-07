import Link from "next/link";
import { PageHeader } from "../../../../ui/page-header";
import { TabBar } from "../../../../ui/tabbar";
import { dayLabel } from "../../../../ui/thumbs";
import { localeTags, translate } from "../../../../ui/locale";
import { rmWhole } from "../../../../ui/owner/format";
import { shopMonthlyPlan } from "../../../store";
import { currentLanguage } from "../../../language";
import { requireRole } from "../../../session";
import { OWNER_READY } from "../../tabs";
import "./month.css";

export const dynamic = "force-dynamic";

const units = (n: number) => Math.round(n).toLocaleString("en-MY");
const addDay = (day: string, n: number) => new Date(Date.parse(`${day}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);

// The month's buy plan (result/demand-forecast/README.md §9): the saved monthly forecast less the stock expected
// on the 1st, in Supplier packs, by Supplier with the day the first order must go. Read-only: orders still go
// through What to buy and the Suppliers' quotes.
export default async function OwnerMonthlyPlanPage({ searchParams }: { searchParams: Promise<{ month?: string }> }) {
  await requireRole("owner");
  const [locale, screens, { month: asked }] = await Promise.all([currentLanguage(), shopMonthlyPlan(), searchParams]);
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const month = asked && /^\d{4}-(0[1-9]|1[0-2])$/.test(asked) ? asked : undefined;
  const plan = screens ? await screens.page(month) : null;
  const monthName = (m: string) => new Intl.DateTimeFormat(localeTags[locale], { month: "long", year: "numeric" }).format(new Date(`${m}-01T00:00:00`));

  return (
    <main className="owner-planning">
      <PageHeader title="Monthly buy plan" subtitle={plan ? monthName(plan.month) : undefined} back="/owner/buy" />
      <div className="page month-plan">
        {!plan && <p className="card white">{t("The monthly plan is in the real shop: it reads the shop's own saved forecast.")}</p>}
        {plan?.refused && (
          <section className="card white month-empty">
            <b>{t(plan.refused)}</b>
            <p className="caption">{t("The forecast is made from the shop's sales and saved with: npm run forecast -- export, the pipeline, then load.")}</p>
            <Link className="btn sm" href="/owner/buy">{t("Open What to buy")}</Link>
          </section>
        )}
        {plan && !plan.refused && (
          <>
            <section className="card black month-hero">
              <span className="caption">{t("To buy for {month}, the whole month", { month: monthName(plan.month) })}</span>
              <strong className="month-total">{rmWhole(plan.totals.cost)}</strong>
              <span>{t("{packs} packs · {items} items · {suppliers} Suppliers", { packs: plan.totals.packs, items: plan.totals.buying, suppliers: plan.suppliers.filter((s) => s.buying.length).length })}</span>
              {plan.totals.unpriced > 0 && <span className="caption">{t("{n} items have no price yet and are not in the total.", { n: plan.totals.unpriced })}</span>}
              <span className="caption">{t("Expected sales: {units} units. Sales counted up to {day}.", { units: units(plan.totals.p50), day: dayLabel(plan.run!.asOf, locale) })}</span>
              {plan.run?.wape !== null && plan.run?.baselineWape !== null && plan.run && (
                <span className="caption">{t("On past months its total error was {model}% of sales, against {baseline}% for the 56-day average.", { model: Math.round(plan.run.wape! * 100), baseline: Math.round(plan.run.baselineWape! * 100) })}</span>
              )}
            </section>

            {plan.salesStale && plan.salesFrom && (
              <section className="card amber month-gap">
                <b>{t("Sales are imported only up to {day}.", { day: dayLabel(addDay(plan.salesFrom, -1), locale) })}</b>
                <p className="caption">{t("The days since are counted as forecast sales. Import the POS sales for a plan from what really sold.")}</p>
              </section>
            )}
            {plan.staleCover > 0 && (
              <section className="card amber month-gap">
                <b>{t("{n} items: their Supplier's delivery days changed after the forecast.", { n: plan.staleCover })}</b>
                <p className="caption">{t("Their safety stock is from the old setting. Run the forecast again (npm run forecast -- export, the pipeline, load).")}</p>
              </section>
            )}
            {plan.gap.items > 0 && (
              <section className="card amber month-gap">
                <b>{t("Before {day}: {items} items sell {units} more than you have or have ordered.", { day: dayLabel(`${plan.month}-01`, locale), items: plan.gap.items, units: units(plan.gap.units) })}</b>
                <p className="caption">{t("What to buy orders those first. This plan assumes they arrive, so it starts the month from 0 for them.")}</p>
                <Link className="btn sm" href="/owner/buy">{t("Open What to buy")}</Link>
              </section>
            )}

            <p className="caption">{t("Month = expected sales + safety stock − stock on the 1st, rounded up to the Supplier's pack. The first order fills up to what sells until the next delivery + safety stock; the rest comes in later orders. Worked out now from live stock; nothing is ordered from this page.")}</p>

            {plan.suppliers.filter((s) => s.buying.length > 0 || s.smallNeed.length > 0 || s.name !== null).map((s, i) => (
              <details key={s.name ?? "none"} className="card white month-supplier" open={i === 0}>
                <summary>
                  <span className="month-supplier-head">
                    <b>{s.name ?? t("No Supplier set up")}</b>
                    <span className="month-supplier-total">{s.cost > 0 ? rmWhole(s.cost) : ""}</span>
                  </span>
                  {s.orderBy && !s.late && (
                    <span className="caption">{t("First order by {day}: {packs} packs, {rm} · then every {cycle} days", { day: dayLabel(s.orderBy, locale), packs: s.firstPacks, rm: rmWhole(s.firstCost), cycle: s.cycleDays ?? 0 })}</span>
                  )}
                  {s.orderBy && s.late && (
                    <span className="caption month-late">{t("Late: the first order should have gone by {day}. Ordered today, it arrives about {arrives}.", { day: dayLabel(s.orderBy, locale), arrives: dayLabel(s.arrives!, locale) })}</span>
                  )}
                  <span className="caption">
                    {s.orderBy
                      ? t("{delivery} · {buying} of {items} items · month {packs} packs", { delivery: s.leadDays === 0 ? t("Same-day delivery") : s.leadDays === 1 ? t("Next-day delivery") : t("{lead} days to arrive", { lead: s.leadDays ?? 0 }), buying: s.buying.length, items: s.buying.length + s.smallNeed.length + s.covered, packs: s.packs })
                      : t("{buying} of {items} items, by the unit", { buying: s.buying.length, items: s.buying.length + s.smallNeed.length + s.covered })}
                  </span>
                </summary>
                <ul className="month-lines">
                  {s.buying.map((l) => (
                    <li key={l.product}>
                      <span className="month-line-head">
                        <span className="month-product">{l.product}</span>
                        <span className="month-packs">{l.packLabel ? t("{packs} × {pack}", { packs: l.firstPacks, pack: l.packLabel }) : t("{n} units", { n: l.firstPacks * l.unitsPerPack })}</span>
                      </span>
                      {l.firstPacks < l.packs && <span className="caption month-then">{t("First order; month {packs} in all", { packs: l.packs })}</span>}
                      <span className="caption">
                        {t("Sells {p50} + safety {safety}", { p50: units(l.p50), safety: units(l.safetyStock) })}
                        {l.opening !== null && <> · {t("{n} on the shelf on the 1st", { n: units(l.opening) })}</>}
                        {l.cost !== null && <> · {t("month {rm}", { rm: rmWhole(l.cost) })}</>}
                      </span>
                      {l.staleCover && <span className="caption month-late">{t("Safety stock from the Supplier's old delivery days")}</span>}
                      <span className="caption month-why">{l.why}</span>
                    </li>
                  ))}
                </ul>
                {s.smallNeed.length > 0 && (
                  <p className="caption">{t("Not bought, under a quarter of a pack (buy one only if a customer asks): {items}", { items: s.smallNeed.map((l) => l.product).join(", ") })}</p>
                )}
                {s.covered > 0 && <p className="caption">{t("{n} more items have enough stock for the month.", { n: s.covered })}</p>}
              </details>
            ))}
          </>
        )}
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
