import Link from "next/link";
import { localeTags, translate } from "../../../ui/locale";
import { SetupCheckForm, SheetForm, UploadLinkForm } from "../../../ui/owner/setup-tools";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { shopSetup } from "../../store";
import { OWNER_READY } from "../tabs";
import { checkPosExport, importSheet, makeUploadLink, revokeUploadLink } from "./actions";
import "../staff/staff.css";
import "../ready/ready.css";
import "./setup.css";

export const dynamic = "force-dynamic";

/**
 * Manage · Setup (pic/stockvia-shop-4-purchasing.png, 20; ticket real-shop/09): what the POS export allows,
 * the POS computer's upload-only link, the setup sheets, and the Supplier chat backfill (screen 21).
 */
export default async function SetupPage() {
  await requireRole("owner");
  const [locale, setup] = await Promise.all([currentLanguage(), shopSetup()]);
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  if (!setup) {
    return (
      <main>
        <PageHeader title="Setup" back="/owner/workspace" />
        <div className="page"><p className="caption">{t("Setup and imports are in the real shop. The demo already has its sample data.")}</p></div>
        <TabBar role="owner" active="/owner/setup" ready={OWNER_READY} />
      </main>
    );
  }
  const links = await setup.links();
  const when = new Intl.DateTimeFormat(localeTags[locale], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", timeZone: "Asia/Kuala_Lumpur" });
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date());
  return (
    <main>
      <PageHeader title="Setup" subtitle={t("Manage")} back="/owner/workspace" />
      <div className="page setup-page">
        <Link className="card white ready-home" href="/owner/setup/connect">
          <b>{t("Connect your shop's data")}</b>
          <span className="caption">{t("Sales history, items, today's count and Supplier chats, step by step, on your own.")} ›</span>
        </Link>

        <section aria-labelledby="setup-check">
          <h2 id="setup-check" className="heading">{t("What your POS export allows")}</h2>
          <SetupCheckForm check={checkPosExport} />
        </section>

        <section aria-labelledby="setup-link">
          <h2 id="setup-link" className="heading">{t("Upload-only link for the POS computer")}</h2>
          <p className="caption">{t("It can only send a sales file and see how many lines arrived. Every upload is listed on Today with Undo for 24 hours.")}</p>
          {links.length > 0 && (
            <ul className="card white list">
              {links.map((l) => (
                <li key={l.id} className="row-item">
                  <form className="row-main" action={revokeUploadLink.bind(null, l.id)}>
                    <span className="row-name">{l.label}</span>
                    {l.revokedAt ? <span className="caption">{t("Switched off")}</span> : <button type="submit" className="chip-select line">{t("Switch off")}</button>}
                  </form>
                  <p className="caption">
                    {t("Made {date}", { date: when.format(new Date(l.createdAt)) })}
                    {l.lastUpload ? ` · ${t("last upload {date}", { date: when.format(new Date(l.lastUpload)) })}` : ` · ${t("no upload yet")}`}
                  </p>
                </li>
              ))}
            </ul>
          )}
          <UploadLinkForm make={makeUploadLink} />
        </section>

        <section aria-labelledby="setup-chats">
          <h2 id="setup-chats" className="heading">{t("Supplier chats")}</h2>
          <Link className="card white ready-home" href="/owner/setup/chat">
            <b>{t("Read a Supplier's chat export")}</b>
            <span className="caption">{t("Prices with the words they came from; the newest becomes their baseline.")} ›</span>
          </Link>
        </section>

        <section aria-labelledby="setup-sheets">
          <h2 id="setup-sheets" className="heading">{t("Setup sheets")}</h2>
          <SheetForm kind="suppliers" title="Suppliers" help="Columns: supplier, whatsapp, lead_days, order_cycle_days, delivers" day={null} action={importSheet} />
          <SheetForm kind="items" title="Items and Supplier packs" help="Columns: product, unit, pack_size, supplier, supplier_names (a|b), supplier_code, units_per_pack, pack_label, contract, needs_expiry, shelf_days, safety_stock" day={today} action={importSheet} />
          <SheetForm kind="stock" title="Opening count" help="Columns: product, quantity, expiry" day={today} action={importSheet} />
        </section>
      </div>
      <TabBar role="owner" active="/owner/setup" ready={OWNER_READY} />
    </main>
  );
}
