import type { OwnerSeason } from "../../packages/screens/index";
import { translate, type Locale } from "../locale";
import { dayLabel } from "../thumbs";

/**
 * The Buy list's season banner (pic/stockvia-shop-4-purchasing.png screen 17, ticket real-shop/08): the
 * season is not in the sales history, so its categories get the Owner's uplift; one button opens or closes
 * the season buy (those categories then cover up to the end of the uplift).
 */
export function SeasonBanner({ season, locale, setSeasonBuy }: {
  season: OwnerSeason;
  locale: Locale;
  setSeasonBuy: (festival: string | null) => Promise<void>;
}) {
  const t = (key: string, values?: Record<string, string>) => translate(locale, key, values);
  const factor = season.factors.length === 1 ? `×${season.factors[0]}` : `×${season.factors[0]}–×${season.factors.at(-1)}`;
  const values = { festival: season.festival, categories: season.categories.join(", "), factor, date: dayLabel(season.until, locale) };
  return (
    <section className="card amber" aria-label={t("{festival} season", values)}>
      <h2 className="heading">{t("{festival} season is not in your sales history", values)}</h2>
      <p>
        {season.open
          ? t("{festival} items ({categories}) get your {factor} uplift and a season buy up to {date}; other items stay normal.", values)
          : t("{festival} items ({categories}) get your {factor} uplift; other items stay normal.", values)}
      </p>
      <form action={setSeasonBuy.bind(null, season.open ? null : season.festival)}>
        <button type="submit" className={season.open ? "btn sm" : "btn sm primary"}>
          {season.open ? t("Back to the usual order") : t("Buy for the whole season, up to {date}", values)}
        </button>
      </form>
    </section>
  );
}

/** "Sales data through 4 Dec": sales after it are forecasts (ticket real-shop/08; plain words, user 2026-12-07). */
export function SalesTo({ date, locale }: { date: string; locale: Locale }) {
  return <p className="caption sales-to">{translate(locale, "Sales data through {date}. Later dates are forecasts.", { date: dayLabel(date, locale) })}</p>;
}
