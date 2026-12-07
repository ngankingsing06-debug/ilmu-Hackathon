import { notFound } from "next/navigation";
import { translate } from "../../../../../ui/locale";
import { ConnectSales } from "../../../../../ui/owner/connect-sales";
import { PageHeader } from "../../../../../ui/page-header";
import { TabBar } from "../../../../../ui/tabbar";
import { currentLanguage } from "../../../../language";
import { requireRole } from "../../../../session";
import { shopSetup } from "../../../../store";
import { OWNER_READY } from "../../../tabs";
import { importSalesFile, readSalesFile, undoSalesImport } from "../actions";
import "../../../staff/staff.css";
import "../../setup.css";

export const dynamic = "force-dynamic";

/**
 * Step 1: the POS sales export (pic/stockvia-shop-6-connect-data.png, 30–32): columns recognised, a question
 * only where Stockvia is unsure, the preview, the switch from sample data, the import with Undo.
 */
export default async function ConnectSalesPage() {
  await requireRole("owner");
  const [locale, setup] = await Promise.all([currentLanguage(), shopSetup()]);
  if (!setup) notFound();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  return (
    <main>
      <PageHeader title="Your sales file" subtitle={t("Connect · {step} of 4", { step: 1 })} back="/owner/setup/connect/pos" />
      <div className="page setup-page">
        <div className="connect-bar" aria-hidden="true"><span className="on" /><span /><span /><span /></div>
        <ConnectSales actions={{ read: readSalesFile, importFile: importSalesFile, undo: undoSalesImport }} />
      </div>
      <TabBar role="owner" active="/owner/setup" ready={OWNER_READY} />
    </main>
  );
}
