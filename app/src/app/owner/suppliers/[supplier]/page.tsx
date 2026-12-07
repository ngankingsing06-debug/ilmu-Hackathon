import { notFound } from "next/navigation";
import { translate } from "../../../../ui/locale";
import { SupplierComposer } from "../../../../ui/owner/supplier-actions";
import { SupplierThread } from "../../../../ui/owner/suppliers";
import { ActForm } from "../../../../ui/owner/ready-actions";
import Link from "next/link";
import { PageHeader } from "../../../../ui/page-header";
import { TabBar } from "../../../../ui/tabbar";
import { currentLanguage } from "../../../language";
import { requireRole } from "../../../session";
import { appStore, shopNegotiation } from "../../../store";
import { OWNER_READY } from "../../tabs";
import { sendToSupplier } from "../actions";
import { cancelWaiting } from "../trust-actions";
import "../suppliers.css";
import "../../ready/ready.css";

export const dynamic = "force-dynamic";

/**
 * A Supplier's conversation (pic/stockvia-shop-5-negotiation.png, 24; pic/suppliers-telegram/03): every message in
 * and out, kept here. Until they tap their Telegram link, what is sent to them waits here, with Cancel.
 */
export default async function SupplierConversationPage({ params }: { params: Promise<{ supplier: string }> }) {
  await requireRole("owner");
  const [{ supplier }, locale, store] = await Promise.all([params, currentLanguage(), appStore()]);
  const id = Number(supplier);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const t = (text: string, values?: Record<string, string>) => translate(locale, text, values);
  const conversation = await store.owner().suppliers.conversation(id).catch((e: unknown) => {
    if (e instanceof Error && e.message === "No such Supplier") notFound();
    throw e;
  });
  const { supplier: s } = conversation;
  // The agent's notes between the messages (what it read and decided).
  const agent = await (await shopNegotiation()).conversation(id);
  return (
    <main>
      <PageHeader title={`${s.name} · Telegram`} subtitle={t("Suppliers")} back="/owner/suppliers" />
      <div className="page suppliers-page">
        {s.telegram !== "connected" && (
          <p className="demo-note">
            {s.telegram === "off"
              ? t("Telegram is not connected yet: messages to Suppliers wait until it is.")
              : t("{supplier} has not tapped their Telegram link yet. What you send waits here and goes out on Telegram the moment they tap it.", { supplier: s.name })}
            {s.telegram !== "off" && <> <Link className="btn sm" href={`/owner/suppliers#supplier-${s.id}`}>{t("Show their link ›")}</Link></>}
          </p>
        )}
        <SupplierThread
          messages={agent.messages}
          supplier={s.name}
          locale={locale}
          notes={agent.notes}
          reader={agent.reader}
          cancel={(id) => <ActForm action={cancelWaiting} label="Cancel" busy="Cancelling…" className="chip-select line" hidden={{ id }} />}
        />
        <p className="demo-note">{t("Every message is kept here. Nothing is ordered until you tap Yes.")}</p>
        <SupplierComposer supplier={s.id} send={sendToSupplier} />
      </div>
      <TabBar role="owner" active="/owner/suppliers" ready={OWNER_READY} />
    </main>
  );
}
