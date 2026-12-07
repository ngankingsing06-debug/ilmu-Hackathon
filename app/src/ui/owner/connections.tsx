import Link from "next/link";
import { localeTags, translate, type Locale } from "../locale";

/** One outside service as the Connections screen shows it (data from `screens/connections`). */
export interface ConnectionRowView {
  label: string;
  state: "connected" | "test" | "not-yet" | "incomplete";
  until: string | null;
  missing: string[];
}

const PILL_CLASS = { connected: "chip solid", test: "chip", "not-yet": "chip line-chip", incomplete: "chip line-chip" } as const;

/**
 * The POS row on top (pic/stockvia-shop-8-pos-connect.png, screen 42): not connected, key checked but not imported,
 * connected, or in trouble; each opens the POS page. null in the demo (its sales are the sample's).
 */
export type PosRowView =
  | { state: "none" }
  | { state: "checked"; store: string | null }
  | { state: "connected" | "retrying" | "refused"; store: string | null; lastSaleAt: string | null };

/** Manage → Connections (pic/stockvia-shop-5-negotiation.png, screen 28). */
export function ConnectionsPanel({ rows, locale, pos = null }: { rows: ConnectionRowView[]; locale: Locale; pos?: PosRowView | null }) {
  const t = (text: string, values?: Record<string, string>) => translate(locale, text, values);
  const pills = { connected: t("Connected"), test: t("Test mode"), "not-yet": t("Not yet"), incomplete: t("Needs setup") };
  return (
    <section className="card manage-stack" aria-labelledby="connections-heading">
      <h2 className="heading" id="connections-heading">{t("Connections")}</h2>
      <ul className="list connections-list">
        {pos && (
          <li className="connection-row" key="pos">
            <div className="connection-head">
              <b>{t("POS (sales)")}</b>
              <span className={pos.state === "connected" ? PILL_CLASS.connected : PILL_CLASS["not-yet"]}>
                {t(pos.state === "connected" ? "Connected" : pos.state === "retrying" ? "Trying again" : pos.state === "refused" ? "Key stopped working" : pos.state === "checked" ? "Not imported yet" : "Not yet")}
              </span>
            </div>
            {pos.state === "none" && <p className="caption">{t("Until then: the Staff upload the day's export at closing.")}</p>}
            {pos.state === "checked" && <p className="caption">{t("Loyverse key checked; the first import is not done yet.")}</p>}
            {(pos.state === "connected" || pos.state === "retrying" || pos.state === "refused") && pos.lastSaleAt && (
              <p className="caption">{t("Loyverse · last sale in {time}", { time: new Intl.DateTimeFormat(localeTags[locale], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" }).format(new Date(pos.lastSaleAt)) })}</p>
            )}
            <Link className="caption" href="/owner/setup/connect/pos">{t(pos.state === "none" ? "Connect the POS ›" : pos.state === "checked" ? "Finish the import ›" : "Open ›")}</Link>
          </li>
        )}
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
