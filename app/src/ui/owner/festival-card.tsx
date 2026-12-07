import Link from "next/link";
import type { FestivalAlert } from "../../packages/screens/shop";
import { localeTags, translate, type Locale } from "../locale";

/**
 * The festival alert on the Owner's Today (pic/stockvia-shop-7-festival-kits.png, 1; ticket real-shop/15): from
 * 8 weeks before a festival, a card that leads to its Festival Kits, and a gazetted date to confirm once.
 */
export function FestivalCards({ locale, alerts, confirm }: { locale: Locale; alerts: (FestivalAlert & { id: string; live: number })[]; confirm: (form: FormData) => Promise<void> }) {
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const date = (d: string) => new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).format(new Date(`${d}T00:00:00Z`));
  return (
    <>
      {alerts.map((a) => (
        <section key={a.id} className="card white festival-alert" style={{ boxShadow: "inset 4px 0 0 var(--gold), inset 0 0 0 1px var(--gray-100)" }} aria-label={t(a.name)}>
          <div className="card-head">
            <h2 className="heading">{t(a.weeksLeft <= 1 ? "{festival} in {days} days" : "{festival} in {weeks} weeks", { festival: t(a.name), weeks: a.weeksLeft, days: a.daysLeft })}</h2>
            <span className="chip solid">{date(a.day1)}</span>
          </div>
          <p className="caption" style={{ marginTop: 6 }}>
            {a.live > 0
              ? t(a.live === 1 ? "1 Festival promotion is on your shop page." : "{n} Festival promotions are on your shop page.", { n: a.live })
              : t("Home bakers start buying weeks before. Stockvia picked festival promotions from what you sell: pick one, check it and publish it.")}
          </p>
          {a.needsConfirming && (
            <form action={confirm} style={{ marginTop: 8 }}>
              <input type="hidden" name="festival" value={a.festival} />
              <input type="hidden" name="year" value={a.year} />
              <input type="hidden" name="day1" value={a.day1} />
              <input type="hidden" name="back" value="home" />
              <p className="caption">{t("The gazetted date is {date}; moon sighting can move it a day.", { date: date(a.day1) })}</p>
              <button type="submit" className="chip-select line" style={{ marginTop: 6 }}>{t("{date} is right", { date: date(a.day1) })}</button>{" "}
              <Link className="text-link caption" href={`/owner/kits?f=${a.id}`}>{t("Change date")}</Link>
            </form>
          )}
          <Link href={`/owner/kits?f=${a.id}`} className="btn sm" style={{ marginTop: 10, background: "var(--gold)", boxShadow: "none" }}>{t(a.live > 0 ? "Open Festival promotion ›" : "See the kits ›")}</Link>
        </section>
      ))}
    </>
  );
}
