import { localeTags, translate, type Locale } from "../locale";

type Line = {
  id: number; at: string; source: "owner" | "upload_link" | "setup" | "pos"; covers: { from: string; to: string };
  receipts: number; lines: number; refunds: number; newProducts: number; canUndo: boolean; undoneAt: string | null;
};

const SOURCE = { owner: "You", upload_link: "POS computer", setup: "Settings", pos: "Loyverse" } as const;

/**
 * Each POS import of the last 7 days on the Owner home page, with Undo for 24 hours (spec "Upload-only device
 * link": a leaked link cannot quietly corrupt stock or baskets). Ticket real-shop/09.
 */
export function ImportLines({ imports, locale, undo }: { imports: Line[]; locale: Locale; undo: (id: number) => Promise<void> }) {
  if (!imports.length) return null;
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const when = new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" });
  const day = new Intl.DateTimeFormat(localeTags[locale], { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
  return (
    <section className="card white import-lines" aria-labelledby="imports-title">
      <h2 className="heading" id="imports-title">{t("Sales imports")}</h2>
      <ul className="import-lines">
        {imports.map((i) => (
          <li key={i.id} className={`import-line${i.undoneAt ? " undone" : ""}`}>
            <span>
              <span className="row-name">{when.format(new Date(i.at))} · {t(SOURCE[i.source])}</span>
              <span className="caption"> · {t("{lines} lines · {receipts} receipts · sales up to {day}", { lines: i.lines, receipts: i.receipts, day: day.format(new Date(`${i.covers.to}T00:00:00Z`)) })}
                {i.refunds > 0 ? ` · ${t("{count} refunds", { count: i.refunds })}` : ""}{i.newProducts > 0 ? ` · ${t("{count} new products", { count: i.newProducts })}` : ""}</span>
            </span>
            {i.undoneAt ? <span className="caption">{t("Undone")}</span> : i.canUndo ? (
              <form action={undo.bind(null, i.id)}><button type="submit" className="chip-select line">{t("Undo")}</button></form>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );
}
