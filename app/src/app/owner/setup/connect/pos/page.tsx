import Link from "next/link";
import { notFound } from "next/navigation";
import { translate } from "../../../../../ui/locale";
import { PosConnect } from "../../../../../ui/owner/pos-connect";
import { PageHeader } from "../../../../../ui/page-header";
import { TabBar } from "../../../../../ui/tabbar";
import { wordsFor } from "../../../../errors";
import { currentLanguage } from "../../../../language";
import { requireRole } from "../../../../session";
import { shopPos } from "../../../../store";
import { OWNER_READY } from "../../../tabs";
import { checkPosNow, connectPosKey, disconnectPos, importPosFirst, replacePosKey, undoPosImport } from "./actions";
import "../../../staff/staff.css";
import "../../setup.css";
import "./pos.css";

export const dynamic = "force-dynamic";
/** The preview and the first import read every receipt Loyverse gives (up to 200 pages): more than the default time (review r2 #4). */
export const maxDuration = 60;

/**
 * Connect the shop's POS (pic/stockvia-shop-8-pos-connect.png 36–43; on a computer
 * pic/stockvia-shop-8b-pos-connect-desktop.png): which POS, the Loyverse key, what the first pull brings in
 * before saving, then the connection's status, the one-sale check, Undo and trouble. One page for the phone
 * and the computer: it stacks under 1024 px and sits side by side above.
 */
export default async function ConnectPosPage() {
  await requireRole("owner");
  const [locale, pos] = await Promise.all([currentLanguage(), shopPos()]);
  if (!pos) notFound();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const status = await pos.status();
  // The first pull's counts, read from Loyverse before anything is saved (screen 38).
  let preview = null;
  let previewError: string | null = null;
  if (status && !status.imported) {
    try {
      preview = await pos.preview();
    } catch (e) {
      previewError = wordsFor(e);
    }
  }
  return (
    <main>
      <PageHeader title="Connect the shop's POS" subtitle={t("Connect · {step} of 4", { step: 1 })} back="/owner/setup/connect" />
      <div className="page setup-page pos-page">
        <div className="pos-crumbs">
          <Link href="/owner/workspace?view=connections" className="caption">{t("‹ Connections")}</Link>
        </div>
        <ol className="pos-steps" aria-label={t("Connect · {step} of 4", { step: 1 })}>
          {["Sales history from your POS", "Items you reorder and today's count", "Supplier chats", "Switch from sample data"].map((step, i) => (
            <li key={step} className={i === 0 ? "on" : undefined} aria-current={i === 0 ? "step" : undefined}><span aria-hidden="true" /><span><b>{i + 1}</b> {t(step)}</span></li>
          ))}
        </ol>
        <PosConnect status={status} preview={preview} previewError={previewError}
          actions={{ connect: connectPosKey, importFirst: importPosFirst, check: checkPosNow, replaceKey: replacePosKey, undo: undoPosImport, disconnect: disconnectPos }} />
      </div>
      <TabBar role="owner" active="/owner/setup" ready={OWNER_READY} />
    </main>
  );
}
