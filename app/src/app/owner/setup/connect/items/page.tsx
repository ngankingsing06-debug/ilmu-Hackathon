import { notFound } from "next/navigation";
import { localeTags, translate } from "../../../../../ui/locale";
import { SheetForm } from "../../../../../ui/owner/setup-tools";
import { PageHeader } from "../../../../../ui/page-header";
import { TabBar } from "../../../../../ui/tabbar";
import { currentLanguage } from "../../../../language";
import { requireRole } from "../../../../session";
import { shopSetup } from "../../../../store";
import { OWNER_READY } from "../../../tabs";
import { importSheet } from "../../actions";
import "../../../staff/staff.css";
import "../../setup.css";

export const dynamic = "force-dynamic";

/**
 * Step 2: the items the shop reorders, with each Supplier's pack and words, and today's count
 * (pic/stockvia-shop-6-connect-data.png, 33). Each sheet has a template to download; the count sheet is the
 * shop's own managed items with an empty count column.
 */
export default async function ConnectItemsPage() {
  await requireRole("owner");
  const [locale, setup] = await Promise.all([currentLanguage(), shopSetup()]);
  if (!setup) notFound();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const s = await setup.connectStatus();
  const n = (value: number) => value.toLocaleString(localeTags[locale]);
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kuala_Lumpur" }).format(new Date());
  const template = (kind: string, label: string) => (
    <a className="chip-select line connect-template" href={`/owner/setup/connect/template/${kind}`} download>{t(label)} ↓</a>
  );
  return (
    <main>
      <PageHeader title="Items and opening count" subtitle={t("Connect · {step} of 4", { step: 2 })} back="/owner/setup/connect" />
      <div className="page setup-page">
        <div className="connect-bar" aria-hidden="true"><span className="on" /><span className="on" /><span /><span /></div>
        <section className="setup-sheet">
          <div className="connect-sheet-head"><h2 className="heading">{t("a · Your Suppliers")}</h2>{template("suppliers", "Template")}</div>
          <SheetForm kind="suppliers" title="Suppliers" help="Name, WhatsApp, days to deliver, how often you order. Columns: supplier, whatsapp, lead_days, order_cycle_days, delivers" day={null} action={importSheet} />
        </section>
        <section className="setup-sheet">
          <div className="connect-sheet-head"><h2 className="heading">{t("b · Items you reorder")}</h2>{template("items", "Template")}</div>
          <SheetForm kind="items" title="Items and Supplier packs" help="One row per item and Supplier: the pack, and the Supplier's own word for it (the chat reader matches it)." day={today} action={importSheet} />
        </section>
        <section className="setup-sheet">
          <div className="connect-sheet-head"><h2 className="heading">{t("c · Today's count")}</h2>{s.managed > 0 && template("stock", "Your list")}</div>
          {s.managed > 0
            ? <p className="caption">{t("Your {count} items with an empty count column: count the shelf, fill it in, pick it here.", { count: n(s.managed) })}</p>
            : <p className="caption">{t("Read the items sheet first: the count list is made from it.")}</p>}
          <SheetForm kind="stock" title="Opening count" help="Columns: product, quantity, expiry" day={today} action={importSheet} />
        </section>
        <p className="setup-note connect-note">{t("Your other POS products stay on the list for sales; only the items on this sheet are reordered.")}</p>
      </div>
      <TabBar role="owner" active="/owner/setup" ready={OWNER_READY} />
    </main>
  );
}
