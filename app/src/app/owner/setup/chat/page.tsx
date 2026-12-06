import { notFound } from "next/navigation";
import { translate } from "../../../../ui/locale";
import { ChatImportForm } from "../../../../ui/owner/setup-tools";
import { PageHeader } from "../../../../ui/page-header";
import { TabBar } from "../../../../ui/tabbar";
import { currentLanguage } from "../../../language";
import { requireRole } from "../../../session";
import { shopSetup } from "../../../store";
import { OWNER_READY } from "../../tabs";
import { importChatExport } from "../actions";
import "../../staff/staff.css";
import "../../ready/ready.css";
import "../setup.css";

export const dynamic = "force-dynamic";

/**
 * A Supplier's chat export (pic/stockvia-shop-4-purchasing.png, 21; spec "Backfill quotes"): prices with the
 * words and line they came from become price history and baselines; the file is read and dropped.
 */
export default async function ChatImportPage() {
  await requireRole("owner");
  const [locale, setup] = await Promise.all([currentLanguage(), shopSetup()]);
  if (!setup) notFound();
  const t = (text: string) => translate(locale, text);
  const suppliers = await setup.chatSuppliers();
  return (
    <main>
      <PageHeader title="Supplier chat export" subtitle={t("Setup")} back="/owner/setup" />
      <div className="page setup-page">
        <p className="caption">{t("Stockvia reads the prices the Supplier wrote next to the names on your items sheet. Anything unclear is held for you, never guessed.")}</p>
        {suppliers.length ? <ChatImportForm suppliers={suppliers} action={importChatExport} /> : <p className="caption">{t("No Suppliers yet. Read the Suppliers and items sheets first.")}</p>}
      </div>
      <TabBar role="owner" active="/owner/setup" ready={OWNER_READY} />
    </main>
  );
}
