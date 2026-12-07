import Link from "next/link";
import type { OwnerFestival, OwnerFestivalItem, OwnerFestivalStock } from "../../packages/screens/index";
import { translate, type Locale } from "../locale";
import { dayLabel } from "../thumbs";
import { Icon, type IconName } from "../icons";

type T = (key: string, values?: Record<string, string | number>) => string;
const tFor = (locale: Locale): T => (key, values) => translate(locale, key, values);

/** "+8%" / "−3%" from a ratio. */
const change = (ratio: number) => {
  const p = Math.round((ratio - 1) * 100);
  return p > 0 ? `+${p}%` : `−${-p}%`;
};
const num = (x: number) => (Math.abs(x) >= 10 ? String(Math.round(x)) : String(Math.round(x * 10) / 10));

/** How a tracked festival's icon (chosen by ILMU from the holiday list) is drawn: its tint and the faint corner mark. */
const DRAW: Record<string, { deco: IconName; tone: "green" | "red" | "gold" }> = {
  tree: { deco: "snow", tone: "green" }, lantern: { deco: "burst", tone: "red" }, moon: { deco: "sparkle", tone: "green" },
  lamp: { deco: "burst", tone: "gold" }, heart: { deco: "sparkle", tone: "red" }, cake: { deco: "sparkle", tone: "gold" },
  gift: { deco: "star", tone: "red" }, star: { deco: "sparkle", tone: "gold" }, calendar: { deco: "sparkle", tone: "gold" },
};
const iconOf = (name: string | undefined): IconName => (name && name in DRAW ? (name as IconName) : "calendar");
const KNOWN = ["cny", "raya", "haji", "mid-autumn", "deepavali", "christmas"];

/**
 * The Buy page's "Seasonal stock" (ticket real-shop/16, redrawn to the user's mockup 2026-12-07 in plain words):
 * one card per festival coming up, with its last selling day, "View items" (its what-to-stock list) and
 * "Buy for {festival}" (opens or closes the season buy). The icon and the line under the name are what ILMU wrote
 * from the holiday list (festival-tracker, user 2026-12-07: nothing hard-coded); a date the list may still move
 * says so, and a new or moved one waits for the Owner's "Date is right". A season not in the sales history names
 * the Owner's uplift (ticket 08's banner) and is drawn amber.
 */
export function FestivalCards({ festivals, locale, setSeasonBuy, confirmFestival }: {
  festivals: OwnerFestival[];
  locale: Locale;
  setSeasonBuy: (festival: string | null) => Promise<void>;
  confirmFestival: (key: string, year: number) => Promise<void>;
}) {
  const t = tFor(locale);
  const shown = festivals.filter((f) => f.key !== null);
  if (!shown.length) return null;
  return (
    <section className="season-stock" aria-labelledby="season-stock-title">
      <h2 id="season-stock-title" className="season-stock-title">{t("Seasonal stock")}</h2>
      <div className="season-grid">
        {shown.map((f) => {
          // The name in the reader's language when ILMU wrote it; f.festival stays the season buy's own name.
          const values = { festival: f.look?.names[locale] ?? f.festival, date: dayLabel(f.until, locale), categories: f.categories.join(", "), factor: f.factors.length === 1 ? `×${f.factors[0]}` : `×${f.factors[0]}–×${f.factors.at(-1)}` };
          const icon = iconOf(f.look?.icon);
          const look = f.look;
          const needsTick = look !== null && !look.confirmed && (look.tentative || look.movedFrom !== null || !KNOWN.includes(f.key!));
          const blurb = look ? look.blurb[locale] : null;
          return (
            <article key={f.festival} className={`card white season-card${f.inHistory ? "" : " amber"}`} data-tone={DRAW[icon]!.tone} aria-label={t("{festival} stock", values)}>
              <span className="season-deco" aria-hidden="true"><Icon name={DRAW[icon]!.deco} size={44} stroke={1.4} /></span>
              <span className="season-icon" aria-hidden="true"><Icon name={icon} size={24} stroke={1.8} /></span>
              <div className="season-text">
                <h3 className="season-name">{t("{festival} stock", values)}</h3>
                <p className="caption">
                  {!f.inHistory && f.categories.length
                    ? t("No past sales for {festival}: uses your {factor} for {categories}.", values)
                    : blurb ?? (f.inHistory ? t("Based on past sales and current trends.") : t("No past sales for {festival}. Set an increase in Setup.", values))}
                </p>
                <p className="caption season-until"><Icon name="calendar" size={15} />{t("Until {date}", values)}</p>
                {look?.movedFrom && <p className="caption season-note">{t("Date moved from {date}", { date: dayLabel(look.movedFrom, locale) })}</p>}
                {look && !look.movedFrom && look.tentative && !look.confirmed && <p className="caption season-note">{t("Date may change")}</p>}
                {look && !KNOWN.includes(f.key!) && !look.confirmed && <p className="caption season-note">{t("New on the holiday list")}</p>}
                {f.open && <p className="caption season-open">{t("Buying for {festival}: the list below uses these amounts.", values)}</p>}
              </div>
              <div className="season-btns">
                <Link className="btn sm" href={`/owner/buy/festival/${encodeURIComponent(f.key!)}`}>{t("View items")}</Link>
                <form action={setSeasonBuy.bind(null, f.open ? null : f.festival)}>
                  <button type="submit" className={f.open ? "btn sm" : "btn sm ready-yes"}>
                    {f.open ? t("Back to the usual order") : t("Buy for {festival}", values)}
                  </button>
                </form>
                {needsTick && f.day1 && (
                  <form className="season-tick" action={confirmFestival.bind(null, f.key!, Number(f.day1.slice(0, 4)))}>
                    <button type="submit" className="btn sm quiet"><Icon name="check" size={16} />{t("Date is right")}</button>
                  </form>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </section>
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
