import Link from "next/link";
import { localeTags, translate } from "../../../../ui/locale";
import { PageHeader } from "../../../../ui/page-header";
import { TabBar } from "../../../../ui/tabbar";
import { currentLanguage } from "../../../language";
import { requireRole } from "../../../session";
import { shopSetup } from "../../../store";
import { OWNER_READY } from "../../tabs";
import "../../staff/staff.css";
import "../setup.css";

export const dynamic = "force-dynamic";

/**
 * Connect your shop's data (pic/stockvia-shop-6-connect-data.png, 29; ticket real-shop/18, grilling-log Q53):
 * the four steps with where the Owner is, and the short guide that replaces the team's setup evening.
 */
export default async function ConnectPage() {
  await requireRole("owner");
  const [locale, setup] = await Promise.all([currentLanguage(), shopSetup()]);
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  if (!setup) {
    return (
      <main>
        <PageHeader title="Connect your shop's data" back="/owner/setup" />
        <div className="page"><p className="caption">{t("Setup and imports are in the real shop. The demo already has its sample data.")}</p></div>
        <TabBar role="owner" active="/owner/setup" ready={OWNER_READY} />
      </main>
    );
  }
  const s = await setup.connectStatus();
  const n = (value: number) => value.toLocaleString(localeTags[locale]);
  const day = (iso: string) => new Intl.DateTimeFormat(localeTags[locale], { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${iso}T00:00:00Z`));
  const stepCards = [
    {
      href: "/owner/setup/connect/pos", title: t("Sales history from your POS"),
      done: s.sales.imports > 0 && !s.sample,
      line: s.sales.imports > 0 && !s.sample && s.sales.to ? t("{lines} lines · sales up to {day}", { lines: n(s.sales.lines), day: day(s.sales.to) }) : t("Loyverse key, or your POS export file"),
    },
    {
      href: "/owner/setup/connect/items", title: t("Items you reorder and today's count"),
      done: s.managed > 0 && s.counted > 0 && !s.sample,
      line: s.managed > 0 && !s.sample ? t("{managed} items managed · {counted} counted", { managed: n(s.managed), counted: n(s.counted) }) : t("Two short sheets; the templates are here"),
    },
    {
      href: "/owner/setup/chat", title: t("Supplier chats"),
      done: s.chats > 0 && !s.sample,
      line: s.chats > 0 && !s.sample ? t("{count} chat exports read", { count: n(s.chats) }) : t("WhatsApp or Telegram export, one Supplier at a time"),
    },
    {
      href: "/owner/setup/connect/switch", title: t("Switch from sample data"),
      done: !s.sample,
      line: s.sample ? t("Removes all the sample data. Happens before your first import is saved.") : t("Your shop shows only its own data ✓"),
    },
  ];
  return (
    <main>
      <PageHeader title="Connect your shop's data" subtitle={t("Setup")} back="/owner/setup" />
      <div className="page setup-page connect">
        <p className="caption">{t("About 30 minutes, on your own. Each step shows what it will do before it saves anything.")}</p>
        <ol className="card white list connect-steps">
          {stepCards.map((step, i) => (
            <li key={step.href} className="row-item">
              <Link href={step.href} className="connect-step">
                <span className={`connect-num${step.done ? " done" : ""}`} aria-hidden="true">{step.done ? "✓" : i + 1}</span>
                <span className="connect-step-text">
                  <span className="strong">{step.title}</span>
                  <span className="caption">{step.line}</span>
                </span>
                {i === 3 && s.sample ? <span className="chip-sample">{t("Sample data")}</span> : <span aria-hidden="true">›</span>}
              </Link>
            </li>
          ))}
        </ol>

        <section aria-labelledby="connect-guide">
          <h2 id="connect-guide" className="heading">{t("Before you start")}</h2>
          <ul className="card white connect-guide">
            <li><b>{t("POS:")}</b> {t("back office › Reports › Sales by item (or line items) › Export › CSV. One row per item sold, with its receipt number, date and time, quantity and price.")}</li>
            <li><b>{t("Excel file?")}</b> {t("Open it, choose File › Save As › CSV UTF-8, then pick that file.")}</li>
            <li><b>{t("Items you reorder:")}</b> {t("only the ones you buy from Suppliers. The rest of your POS products stay on the list for sales.")}</li>
            <li><b>{t("WhatsApp:")}</b> {t("the Supplier's chat › ⋮ › More › Export chat › Without media. Telegram Desktop: Export chat history › JSON.")}</li>
            <li><b>{t("Changed your mind?")}</b> {t("Undo works for 24 hours after each sales import.")}</li>
            <li><b>{t("Your POS computer")}</b> {t("can send new sales files itself afterwards: make its upload-only link on the Setup page.")}</li>
          </ul>
        </section>
      </div>
      <TabBar role="owner" active="/owner/setup" ready={OWNER_READY} />
    </main>
  );
}
