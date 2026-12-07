import Link from "next/link";
import "../alerts.css";
import type { ReactNode } from "react";
import type { MorningLine as Line, MorningPush } from "../../packages/screens/shop";
import { localeTags, translate, type Locale } from "../locale";

/**
 * The morning line, first on the Owner's home page (pic/stockvia-shop-4-purchasing.png
 * screen 17, ticket real-shop/13): the same line the 07:30 push carries, with the same numbers as the Buy
 * page, and whether this morning's push reached a phone. When it did not, this card is how the line reaches
 * the Owner, and it says why and offers to turn alerts on (`alerts`).
 */
export function MorningLine({ line, push, locale, alerts }: { line: Line; push: MorningPush; locale: Locale; alerts: ReactNode }) {
  const t = (key: string, values?: Record<string, string | number>) => translate(locale, key, values);
  const time = (iso: string) => new Intl.DateTimeFormat(localeTags[locale], { hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" }).format(new Date(iso));
  const why = (reason: string) =>
    reason === "No phone has morning alerts on" ? t("No phone has morning alerts on")
      : reason.startsWith("A phone's alerts were switched off") ? t("Your phone's alerts were switched off or the app was removed: turn them on again")
        : reason.startsWith("Phone alerts are not set up") ? t("Phone alerts are not set up on this server yet.")
          : t("The push service did not take it ({reason})", { reason });
  return (
    <section className="card morning-line" aria-labelledby="morning-line">
      <p className="heading" id="morning-line">{line.text}</p>
      <div className="morning-line-actions">
        <Link href={line.url} className="btn primary sm morning-line-open">{t("Open the list")}</Link>
        {alerts}
      </div>
      {push.state === "delivered" ? (
        <p className="caption">{t("Sent to your phone at {time}", { time: time(push.at) })}</p>
      ) : push.state === "not_delivered" ? (
        <p className="caption morning-line-missed" role="status">{t("Not sent to your phone at {time}: {why}", { time: time(push.at), why: push.reasons.map(why).join("; ") })}</p>
      ) : null}
    </section>
  );
}
