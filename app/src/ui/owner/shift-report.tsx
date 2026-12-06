import type { OwnerShift } from "../../packages/screens/index";
import { explain, localeTags, translate, type Locale } from "../locale";

/**
 * "While you were away" and "Your time this week" (pic/stockvia-shop-4-purchasing.png 17, ticket
 * real-shop/04): what the clerk did since the Owner last looked, from the agent's log, and the burden
 * account against the Owner's own stated baseline. Every number is a count of logged events.
 */
export function ShiftReport({ shift, locale, saveBaseline }: { shift: OwnerShift; locale: Locale; saveBaseline: (form: FormData) => Promise<void> }) {
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const since = shift.since
    ? t("Since {time}", {
        time: new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" }).format(new Date(shift.since)),
      })
    : t("Last 7 days");
  const { week } = shift;
  const rows: { label: string; value: string | number; show: boolean }[] = [
    { label: t("Sales imported"), value: t("{lines} lines", { lines: shift.imported.lines }), show: shift.imported.files > 0 },
    { label: t("Replies read"), value: shift.read, show: true },
  ];
  const after: { label: string; value: number; show: boolean }[] = [
    { label: t("Quote requests drafted"), value: shift.drafted, show: true },
    { label: t("Counter-offers drafted"), value: shift.countered, show: shift.countered > 0 },
    { label: t("Supplier chased (no reply 12 h)"), value: shift.chased, show: true },
    { label: t("Messages and orders sent"), value: shift.sent, show: shift.sent > 0 },
  ];
  const outside = week.estimatedMinutes === null ? t("only time in Stockvia; outside steps not timed yet") : t("outside steps estimated");
  const versus = week.baseline === null || week.saved === null
    ? null
    : week.saved >= 0
      ? t("About {saved} min less than your usual {baseline} ({outside})", { saved: week.saved, baseline: week.baseline, outside })
      : t("About {more} min more than your usual {baseline} ({outside})", { more: -week.saved, baseline: week.baseline, outside });

  return (
    <section className="shift-report" aria-labelledby="shift-title">
      <div className="card-head">
        <h2 className="heading" id="shift-title">{t("While you were away")}</h2>
        <span className="caption">{since}</span>
      </div>
      <div className="card white shift-card">
        <div className="shift-col">
          {rows.filter((r) => r.show).map((r) => (
            <p key={r.label} className="shift-row"><span>{r.label}</span><b className="num">{r.value}</b></p>
          ))}
          <p className="shift-row"><span>{t("Held for you")}</span><b className="num">{shift.held.count}</b></p>
          {shift.held.items.map((h) => (
            <p key={h.at + (h.reason ?? "")} className="caption shift-why">
              {[h.supplier, h.item].filter(Boolean).join(" · ")}{h.supplier || h.item ? ": " : ""}{h.reason ? explain(locale, h.reason) : t("You decide")}
            </p>
          ))}
          {after.filter((r) => r.show).map((r) => (
            <p key={r.label} className="shift-row"><span>{r.label}</span><b className="num">{r.value}</b></p>
          ))}
        </div>
        <hr className="shift-sep" />
        <div className="shift-col">
          <p className="shift-row">
            <span>{t("Your time this week")}</span>
            <b className={`num${week.over ? " amber-ink" : ""}`}>{t("{minutes} of {cap} min", { minutes: week.minutes, cap: Math.floor(week.cap) })}</b>
          </p>
          {versus && <p className="caption">{versus}</p>}
          {week.over && <p className="caption amber-ink">{t("Over this week's limit: the team will look at which step took longest.")}</p>}
          <p className="caption">{t(week.taps === 1 ? "{taps} tap this week" : "{taps} taps this week", { taps: week.taps })}</p>
          {week.baseline === null ? (
            <form action={saveBaseline} className="shift-baseline">
              <label className="caption" htmlFor="baseline-minutes">{t("How many minutes a week does buying take you now, without Stockvia? Your time is measured against it.")}</label>
              <div className="shift-baseline-row">
                <input id="baseline-minutes" className="field" name="minutes" type="number" inputMode="numeric" min={1} max={10080} step={1} required placeholder={t("Minutes a week")} />
                <button type="submit" className="btn sm primary">{t("Save")}</button>
              </div>
            </form>
          ) : (
            <details className="caption shift-baseline">
              <summary>{t("Change your usual minutes")}</summary>
              <form action={saveBaseline} className="shift-baseline-row">
                <label className="visually-hidden" htmlFor="baseline-minutes">{t("Minutes a week")}</label>
                <input id="baseline-minutes" className="field" name="minutes" type="number" inputMode="numeric" min={1} max={10080} step={1} required defaultValue={week.baseline} />
                <button type="submit" className="btn sm">{t("Save")}</button>
              </form>
            </details>
          )}
        </div>
      </div>
    </section>
  );
}
