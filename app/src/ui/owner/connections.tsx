import { translate, type Locale } from "../locale";

/** One outside service as the Connections screen shows it (data from `screens/connections`). */
export interface ConnectionRowView {
  label: string;
  state: "connected" | "test" | "not-yet" | "incomplete";
  until: string | null;
  missing: string[];
}

const PILL_CLASS = { connected: "chip solid", test: "chip", "not-yet": "chip line-chip", incomplete: "chip line-chip" } as const;

/** Manage → Connections (pic/stockvia-shop-5-negotiation.png, screen 28). */
export function ConnectionsPanel({ rows, locale }: { rows: ConnectionRowView[]; locale: Locale }) {
  const t = (text: string, values?: Record<string, string>) => translate(locale, text, values);
  const pills = { connected: t("Connected"), test: t("Test mode"), "not-yet": t("Not yet"), incomplete: t("Needs setup") };
  return (
    <section className="card manage-stack" aria-labelledby="connections-heading">
      <h2 className="heading" id="connections-heading">{t("Connections")}</h2>
      <ul className="list connections-list">
        {rows.map((row) => {
          return (
            <li className="connection-row" key={row.label}>
              <div className="connection-head">
                <b>{t(row.label)}</b>
                <span className={PILL_CLASS[row.state]}>{pills[row.state]}</span>
              </div>
              {row.state === "test" && <p className="caption">{t("Test keys: no real money or deliveries yet.")}</p>}
              {row.until && <p className="caption">{t(row.until)}</p>}
              {row.missing.length > 0 && <p className="caption">{t("Still to set on the server: {names}", { names: row.missing.join(", ") })}</p>}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
