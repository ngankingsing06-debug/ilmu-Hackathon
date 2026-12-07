import Link from "next/link";
import type { OwnerFestival, OwnerFestivalItem, OwnerFestivalStock } from "../../packages/screens/index";
import { translate, type Locale } from "../locale";
import { dayLabel } from "../thumbs";

type T = (key: string, values?: Record<string, string | number>) => string;
const tFor = (locale: Locale): T => (key, values) => translate(locale, key, values);

/** "+8%" / "−3%" from a ratio. */
const change = (ratio: number) => {
  const p = Math.round((ratio - 1) * 100);
  return p > 0 ? `+${p}%` : `−${-p}%`;
};
const num = (x: number) => (Math.abs(x) >= 10 ? String(Math.round(x)) : String(Math.round(x * 10) / 10));

/**
 * The Buy list's festival cards (ticket real-shop/16): each festival coming up links to its "what to stock"
 * list and opens or closes the season buy. A season from the sales history says so; one that is not in it
 * names the Owner's uplift (ticket 08's banner words).
 */
export function FestivalCards({ festivals, locale, setSeasonBuy }: {
  festivals: OwnerFestival[];
  locale: Locale;
  setSeasonBuy: (festival: string | null) => Promise<void>;
}) {
  const t = tFor(locale);
  return (
    <>
      {festivals.filter((f) => f.key !== null).map((f) => {
        const values = { festival: f.festival, date: dayLabel(f.until, locale), categories: f.categories.join(", "), factor: f.factors.length === 1 ? `×${f.factors[0]}` : `×${f.factors[0]}–×${f.factors.at(-1)}` };
        return (
          <section key={f.festival} className={f.inHistory ? "card white ready-card gold" : "card amber"} aria-label={t("{festival}: what to stock", values)}>
            <h2 className="heading">{t("{festival}: what to stock", values)}</h2>
            <p className="caption">
              {f.inHistory
                ? t("From last {festival}'s sales and this year's trend. Selling weeks to {date}.", values)
                : f.categories.length
                  ? t("{festival} is not in your sales history: your {factor} uplift for {categories}.", values)
                  : t("{festival} is not in your sales history and has no uplift yet: set one in Settings.", values)}
            </p>
            {f.open && <p className="caption">{t("Season buy open: the Buy list orders these quantities.")}</p>}
            <div className="card-btns">
              <Link className="btn sm" href={`/owner/buy/festival/${encodeURIComponent(f.key!)}`}>{t("See what to stock")}</Link>
              <form action={setSeasonBuy.bind(null, f.open ? null : f.festival)}>
                <button type="submit" className={f.open ? "btn sm" : "btn sm ready-yes"}>
                  {f.open ? t("Back to the usual order") : t("Buy for the whole season, up to {date}", values)}
                </button>
              </form>
            </div>
          </section>
        );
      })}
    </>
  );
}

/** One item of the list: what to order now, the top-up, and the plain line in the reader's language. */
function ItemCard({ item, festival, locale }: { item: OwnerFestivalItem; festival: string; locale: Locale }) {
  const t = tFor(locale);
  // An item the festival does not raise stays on its usual order: its line stops before the order words.
  const orderPhrases = ["Order {order} {unit} now ({packs} × {pack}).", "Enough in stock and on order for now.", "Top up about {quantity} {unit} around {date}."];
  const line = item.phrases.filter((p) => item.raised || !orderPhrases.includes(p.key)).map((p) => {
    const values = Object.fromEntries(Object.entries(p.values).map(([k, v]) => [k, typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? dayLabel(v, locale) : v]));
    return translate(locale, p.key, values);
  }).join(" ");
  const kind = item.kind === "perishable" && item.shelfDays !== null ? t("Keeps {days} days", { days: item.shelfDays })
    : item.kind === "festival-only" ? t("Festival only") : t("All year");
  return (
    <li className="card white ready-card gold festival-item">
      <div className="connection-head">
        <b>{item.product}</b>
        <span className="ready-total">{!item.raised ? t("On the usual order") : item.orderUnits > 0 ? t("Order {order} {unit} now", { order: num(item.orderUnits), unit: item.unit }) : t("Enough in stock")}</span>
      </div>
      <div className="chips">
        {item.uplift !== null && item.source !== "none" && item.expected > 0 && (
          <span className="chip line-chip">{item.source === "owner" ? t("×{uplift} your answer", { uplift: item.uplift }) : t("×{uplift} last {festival}", { uplift: Math.round(item.uplift * 10) / 10, festival })}</span>
        )}
        <span className="chip line-chip">{kind}</span>
        <span className="chip line-chip">{t("{share}% sure", { share: Math.round(item.level * 100) })}</span>
        {item.raised && item.topUp && <span className="chip solid">{t("Top up {quantity} {unit} on {date}", { quantity: num(item.topUp.quantity), unit: item.unit, date: dayLabel(item.topUp.orderOn, locale) })}</span>}
      </div>
      <p className="ready-lines">{line}</p>
      <p className="caption">{t("Expect {expected} · in stock {stock} · on order {onOrder}", { expected: num(item.expected), stock: num(item.stock), onOrder: num(item.onOrder) })}</p>
    </li>
  );
}

/** "CNY: what to stock" (ticket real-shop/16): the basis, the season buy, raised items, then the rest. */
export function FestivalStockList({ stock, locale, setSeasonBuy }: { stock: OwnerFestivalStock; locale: Locale; setSeasonBuy: (festival: string | null) => Promise<void> }) {
  const t = tFor(locale);
  const raised = stock.items.filter((i) => i.raised);
  const usual = stock.items.filter((i) => !i.raised);
  const d = (iso: string) => dayLabel(iso, locale);
  return (
    <div className="ready-page festival-page">
      <section className={stock.inHistory ? "card white ready-card gold" : "card amber"}>
        <p className="caption">{t("Selling weeks {from} – {to} · day 1 {day1}", { from: d(stock.window.from), to: d(stock.window.to), day1: d(stock.day1) })}</p>
        <p>
          {stock.lastYear
            ? stock.shopTrend !== null && Math.round((stock.shopTrend - 1) * 100) !== 0
              ? t("Last {festival}: {from} – {to}. The shop sells {trend} on the same weeks last year.", { festival: stock.festival, from: d(stock.lastYear.from), to: d(stock.lastYear.to), trend: change(stock.shopTrend) })
              : t("Last {festival}: {from} – {to}. The shop sells as much as the same weeks last year.", { festival: stock.festival, from: d(stock.lastYear.from), to: d(stock.lastYear.to) })
            : t("Not in your sales history yet: your uplift answers from Setup are used, and each line says so.")}
        </p>
        {stock.salesTo && <p className="caption">{t("Based on sales to {date}; later days are projected.", { date: d(stock.salesTo) })}</p>}
        <div className="card-btns">
          <form action={setSeasonBuy.bind(null, stock.open ? null : stock.festival)}>
            <button type="submit" className={stock.open ? "btn sm" : "btn sm ready-yes"}>
              {stock.open ? t("Back to the usual order") : t("Buy for the whole season, up to {date}", { date: d(stock.window.to) })}
            </button>
          </form>
          <Link className="btn sm" href="/owner/buy">{t("Open the Buy list")}</Link>
        </div>
        {stock.open && <p className="caption">{t("Season buy open: the Buy list orders these quantities.")}</p>}
      </section>
      {raised.length > 0 && <h2 className="ready-section">{t("Stock up for {festival}", { festival: stock.festival })}</h2>}
      <ul className="ready-list">
        {raised.map((item) => <ItemCard key={item.product} item={item} festival={stock.festival} locale={locale} />)}
      </ul>
      {usual.length > 0 && (
        <details className="card white">
          <summary className="heading">{t("Stay on the usual order ({count})", { count: usual.length })}</summary>
          <ul className="ready-list festival-usual">
            {usual.map((item) => <ItemCard key={item.product} item={item} festival={stock.festival} locale={locale} />)}
          </ul>
        </details>
      )}
      <p className="caption">{t("Every number is worked out by code from your sales, stock and orders; the line under each item explains it. Leftover values are the team's assumptions until you set your own.")}</p>
    </div>
  );
}
