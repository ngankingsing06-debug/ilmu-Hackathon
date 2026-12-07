import Link from "next/link";
import type { Amount, BatchStory, LessWaste, NearDateCard } from "../../packages/screens/waste";
import { localeTags, translate, type Locale } from "../locale";

/**
 * Less waste (ticket real-shop/20; pic/stockvia-shop-9-trust-and-waste.png): the near-date cards (48), what happened
 * to one batch (50) and the monthly card on the Owner's home page (51). Every number comes from the server.
 */
type Act = (form: FormData) => Promise<void>;

const tr = (locale: Locale) => (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
const money = (locale: Locale) => {
  const f = new Intl.NumberFormat(localeTags[locale], { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (n: number) => `RM ${f.format(n)}`;
};
const kgOf = (locale: Locale) => {
  const f = new Intl.NumberFormat(localeTags[locale], { minimumFractionDigits: 1, maximumFractionDigits: 2 });
  return (n: number | null) => (n === null ? "—" : `${f.format(n)} kg`);
};
export const dayOf = (locale: Locale, date: string) =>
  new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${date}T00:00:00Z`));
const timeOf = (locale: Locale, at: string) =>
  new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" }).format(new Date(at));

function Hidden({ c }: { c: Pick<NearDateCard, "productId" | "expiryDate"> }) {
  return <><input type="hidden" name="product" value={c.productId} /><input type="hidden" name="date" value={c.expiryDate} /></>;
}

/** Screen 48: one card per batch near its date, in the order of what to do. */
export function NearDateCards({ locale, cards, clear, notNow, makeSet }: { locale: Locale; cards: NearDateCard[]; clear: Act; notNow: Act; makeSet: Act }) {
  const t = tr(locale);
  const rm = money(locale);
  const kg = kgOf(locale);
  return (
    <>
      {cards.map((c) => {
        const s = c.suggestion;
        const id = `${c.productId}-${c.expiryDate}`;
        if (c.daysLeft < 0) {
          return (
            <section key={id} className="card amber waste-card" aria-labelledby={`b-${id}`}>
              <div className="waste-row"><h2 id={`b-${id}`} className="strong">{t("{product} · {left} left", { product: c.product, left: c.left })}</h2><span className="caption">{t("expired {date}", { date: dayOf(locale, c.expiryDate) })}</span></div>
              {c.donation ? (
                <div className="waste-done">
                  <p className="caption">{t("{bank} · pickup by {time} · Staff: {state}", { bank: c.donation.foodBank, time: timeOf(locale, c.donation.pickupBy), state: t(c.donation.staffDone ? "handed over" : "waiting") })}</p>
                  <p className="caption waste-ink">{t("Offered before its date: record what the food bank took. The rest Staff record thrown away.")}</p>
                  <Link className="text-link" href={`/owner/waste/donate/${c.productId}/${c.expiryDate}`}>{t("Record the pickup")} ›</Link>
                </div>
              ) : <p className="caption waste-ink">{t("Past its date: Staff record it thrown away. It is never sold, set or donated.")}</p>}
              {c.dismissedOn && <p className="caption">{t("Offered before; you tapped Not now on {date}.", { date: dayOf(locale, c.dismissedOn) })}</p>}
            </section>
          );
        }
        const slow = s.expectedSold === 0;
        // One way per batch: once one is taken, the others are not offered (review r1).
        const free = !c.handledBy && !c.dismissed;
        return (
          <section key={id} className="card white waste-card waste-gold" aria-labelledby={`b-${id}`}>
            <div className="waste-row">
              <h2 id={`b-${id}`} className="strong">{t("{product} · {left} left", { product: c.product, left: c.left })}</h2>
              <span className="caption">{t(c.daysLeft === 0 ? "last day · {date}" : c.daysLeft === 1 ? "1 day · {date}" : "{days} days · {date}", { days: c.daysLeft, date: dayOf(locale, c.expiryDate) })}</span>
            </div>
            <p className="caption waste-ink">
              {slow
                ? t("At usual sales ({rate} a week) none go before then, so a clearance price alone would not clear them.", { rate: c.ratePerWeek })
                : t(s.expectedSold === 1 ? "At usual sales ({rate} a week) {sold} goes before then; {expected} would be left." : "At usual sales ({rate} a week) {sold} go before then; {expected} would be left.", { rate: c.ratePerWeek, sold: s.expectedSold, expected: s.expectedLeft })}
            </p>

            {c.clearing ? (
              <div className="waste-done">
                <div className="waste-row"><span className="chip solid">{t("On clearance")}</span><span className="waste-price">{rm(c.clearing.price)}</span></div>
                <p className="caption">{t("Key {key} in your POS at {price}, {labels} labels. Staff: {state}.", { key: c.clearing.posKey, price: rm(c.clearing.price), labels: c.left, state: t(c.clearing.staffDone ? "moved to the basket" : "not moved yet") })}</p>
                <Link className="text-link" href={`/owner/waste/batch/${c.productId}/${c.expiryDate}`}>{t("What happened to this batch")} ›</Link>
              </div>
            ) : s.clearance && free ? (
              <>
                <p className="caption waste-ink">{t("All {n} of this date: one price, in the clearance basket.", { n: c.left })}</p>
                <div className="waste-row waste-line"><span>{t("Clearance price")}</span><span><s className="caption">{rm(c.shelfPrice)}</s> <b className="waste-price">{rm(s.clearance.price)}</b></span></div>
                {c.unitCost !== null && <p className="caption">{c.boughtOn ? t("Above the {cost} you paid for this batch ({date})", { cost: rm(c.unitCost), date: dayOf(locale, c.boughtOn) }) : t("Above the {cost} you paid", { cost: rm(c.unitCost) })}</p>}
                <div className="waste-buttons">
                  <form action={clear}><Hidden c={c} /><button type="submit" className="btn primary sm">{t("Clear all {n}", { n: c.left })} ›</button></form>
                  <form action={notNow}><Hidden c={c} /><button type="submit" className="btn sm">{t("Not now")}</button></form>
                </div>
                <p className="caption">{t("Add the key {key} at {price} in your POS and print {n} labels; Staff move them.", { key: c.keys.clearance, price: rm(s.clearance.price), n: c.left })}</p>
              </>
            ) : null}

            {c.set ? (
              <div className="waste-done">
                <div className="waste-row"><span className="chip solid">{t("Set on the shop page")}</span><span className="waste-price">{rm(c.set.price)}</span></div>
                <p className="caption">{t("{a} + {b} · key {key} · off the shop page after {date}", { a: c.product, b: c.set.partner, key: c.set.posKey ?? "—", date: dayOf(locale, c.expiryDate) })}</p>
              </div>
            ) : s.set && free ? (
              <>
                <div className="waste-row waste-line"><span>{t("Set with {partner}", { partner: s.set.partner })}</span><b className="waste-price">{rm(s.set.price)}</b></div>
                <p className="caption">
                  {t("Usually {total}, {pct}% off (clearance sets may pass your 5% limit, never below cost) · cost {cost}, keep {keep} · together {n}× in {weeks} wks · {stock} in stock · key {key}", {
                    total: rm(s.set.total), pct: Math.round(s.set.discountPercent), cost: rm(s.set.cost), keep: rm(s.set.keep), n: s.set.together, weeks: s.set.weeks,
                    stock: c.partnerInStock ?? 0, key: c.keys.set,
                  })}
                </p>
              </>
            ) : null}

            {c.donation ? (
              <div className="waste-done">
                <div className="waste-row"><span className="chip solid">{t("Donation offered")}</span><span className="caption">{kg(c.kgPerUnit === null ? null : c.donation.offered * c.kgPerUnit)}</span></div>
                <p className="caption">{t("{bank} · pickup by {time} · Staff: {state}", { bank: c.donation.foodBank, time: timeOf(locale, c.donation.pickupBy), state: t(c.donation.staffDone ? "handed over" : "waiting") })}</p>
                <Link className="text-link" href={`/owner/waste/donate/${c.productId}/${c.expiryDate}`}>{t("Record the pickup")} ›</Link>
              </div>
            ) : null}

            {free && (s.set || s.donate) ? (
              <div className="waste-buttons">
                {s.set && <form action={makeSet}><Hidden c={c} /><button type="submit" className="btn sm">{t("Make the set")} ›</button></form>}
                {s.donate && <Link className="btn sm" href={`/owner/waste/donate/${c.productId}/${c.expiryDate}`}>{t("Donate")} ›</Link>}
              </div>
            ) : null}
            {free && !s.clearance && (s.set || s.donate) && (
              <form action={notNow}><Hidden c={c} /><button type="submit" className="btn quiet text-btn">{t("Not now")}</button></form>
            )}
            {c.dismissed && <p className="caption">{t("You tapped Not now on {date}.", { date: dayOf(locale, c.dismissedOn!) })}</p>}
          </section>
        );
      })}
    </>
  );
}

const Line = ({ label, value }: { label: string; value: string }) => <div className="waste-row waste-stat"><span>{label}</span><span className="num">{value}</span></div>;

/** Screen 50: what happened to one batch. */
export function BatchStoryView({ locale, story }: { locale: Locale; story: BatchStory }) {
  const t = tr(locale);
  const rm = money(locale);
  const kg = kgOf(locale);
  const o = story.outcome;
  const amt = (a: Amount) => `${a.units} · ${kg(a.kg)} · ${a.rm === null ? "—" : rm(a.rm)}`;
  return (
    <>
      <section className="card white waste-card" aria-label={t("What happened")}>
        <Line label={story.boughtOn && story.unitCost !== null ? t("Came in {date} ({cost} each)", { date: dayOf(locale, story.boughtOn), cost: rm(story.unitCost) }) : t("Came in")} value={String(story.cameIn)} />
        <Line label={t("Sold at full price")} value={String(story.soldFullPrice)} />
        <Line label={t(story.kind === "clearance" ? "Sold on the clearance key" : story.kind === "set" ? "Sold while in the set" : "Sold after the donation was offered")} value={String(story.rescueSold)} />
        {story.donated > 0 && <Line label={t("Donated")} value={String(story.donated)} />}
        <Line label={t("Thrown away (Staff)")} value={String(story.thrown)} />
        {story.remaining > 0 && <Line label={t(story.ended ? "Still on the shelf by the ledger (counted as thrown)" : "Still on the shelf")} value={String(story.remaining)} />}
        <div className="waste-sep" />
        <Line label={t("Expected left, on {date}", { date: dayOf(locale, story.expectedOn) })} value={String(story.expectedLeft)} />
        {/* Fewer thrown is counted only once the date has passed (review r1 N-1): before that it would be a guess. */}
        {story.ended && <Line label={t("Fewer thrown than expected")} value={amt(o.fewerThrown)} />}
        {story.ended && <Line label={t("Wasted")} value={amt(o.wasted)} />}
        {story.kind === "clearance" && <Line label={t("Price given up to clear")} value={rm(o.priceGivenUp)} />}
        {story.kind === "clearance" && <p className="caption">{t("Clearance sold {sold}: {anyway} would have sold at full price", { sold: o.clearanceSold, anyway: o.wouldHaveSoldAnyway })}</p>}
        {!story.ended && <p className="caption waste-ink">{t("Not over yet: the batch sells through {date}. Fewer thrown than expected is counted the day after.", { date: dayOf(locale, story.expiryDate) })}</p>}
      </section>
      <p className="caption waste-note">{t("Counted as kept out of the bin: only how many fewer were thrown than the forecast expected, never every clearance sale. Clearance-key and set sales come from the POS; a donation is your tap; thrown away is the Staff's Waste record. Which batch a full-price sale came from is worked out first-expired-first-out. RM is what you paid for this batch.")}</p>
    </>
  );
}

/** Screen 51: the "Less waste" card on the Owner's home page. */
export function LessWasteCard({ locale, card, nearDate, eachBatch = true }: { locale: Locale; card: LessWaste; nearDate: number; eachBatch?: boolean }) {
  const t = tr(locale);
  const rm = money(locale);
  const kg = kgOf(locale);
  const range = `${new Intl.DateTimeFormat(localeTags[locale], { day: "numeric", timeZone: "UTC" }).format(new Date(`${card.from}T00:00:00Z`))}–${new Intl.DateTimeFormat(localeTags[locale], { day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${card.to}T00:00:00Z`))}`;
  return (
    <section className="card white waste-card waste-gold" aria-labelledby="less-waste">
      <div className="waste-row"><h2 id="less-waste" className="heading">{t("Less waste · {range}", { range })}</h2></div>
      <div className="waste-row waste-big"><span className="num">{kg(card.fewerThrown.kg)}</span><span className="num">{rm(card.fewerThrown.rm ?? 0)}</span></div>
      <p className="caption">{t("less thrown away than expected")}</p>
      {/* Only the ways that moved stock (UI polish: four lines of "0.0 kg · RM 0.00" said nothing). */}
      {[["Clearance", card.clearance], ["Clearance sets", card.sets], ["Donated", card.donated], ["Thrown away", card.thrown]].some(([, v]) => ((v as { kg: number | null }).kg ?? 0) > 0) && <div className="waste-sep" />}
      {([["Clearance", card.clearance], ["Clearance sets", card.sets], ["Donated", card.donated], ["Thrown away", card.thrown]] as const)
        .filter(([, v]) => (v.kg ?? 0) > 0).map(([label, v]) => <Line key={label} label={t(label)} value={`${kg(v.kg)} · ${rm(v.rm ?? 0)}`} />)}
      {nearDate > 0 && <Link className="text-link" href="/owner/waste">{t("{n} batches near their date: sell before it expires", { n: nearDate })} ›</Link>}
      {eachBatch && <div className="waste-buttons"><Link className="btn sm" href="/owner/waste/month">{t("See each batch")} ›</Link></div>}
      <details className="caption">
        <summary>{t("How is this calculated?")}</summary>
        <p>{t("fewer thrown away than expected, at what you paid (not profit)")}</p>
        {card.priceGivenUp > 0 && <p>{t("Clearance sold {n}; price given up to clear: {rm}.", { n: card.clearanceSold, rm: rm(card.priceGivenUp) })}</p>}
        <p>{t("No CO2e: no Malaysian factor for food waste was found, so none is made up.")}</p>
        <a className="text-link" href="/owner/waste/esg" download>{t("Export ESG summary (CSV)")}</a>
      </details>
    </section>
  );
}
