import { notFound } from "next/navigation";
import { translate } from "../../../../ui/locale";
import { SupplierComposer } from "../../../../ui/owner/supplier-actions";
import { SupplierThread } from "../../../../ui/owner/suppliers";
import { PageHeader } from "../../../../ui/page-header";
import { TabBar } from "../../../../ui/tabbar";
import { currentLanguage } from "../../../language";
import { requireRole } from "../../../session";
import { appStore, shopNegotiation } from "../../../store";
import { OWNER_READY } from "../../tabs";
import { sendToSupplier } from "../actions";
import "../suppliers.css";
import "../../ready/ready.css";

export const dynamic = "force-dynamic";

/** A Supplier's conversation (pic/stockvia-shop-5-negotiation.png, 24): every message in and out, kept here. */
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
  const { supplier: s, messages } = conversation;
  // In the real shop, the agent's notes between the messages (what it read and decided).
  const loop = await shopNegotiation();
  const agent = loop ? await loop.conversation(id) : null;
  const channel = s.telegram === "connected" ? "Telegram" : "WhatsApp";
  return (
    <main>
      <PageHeader title={`${s.name} · ${channel}`} subtitle={t("Suppliers")} back="/owner/suppliers" />
      <div className="page suppliers-page">
        {s.telegram !== "connected" && (
          <p className="demo-note">
            {s.telegram === "off"
              ? t("Telegram is not connected yet. Until then: Stockvia prepares each message and you send it on WhatsApp.")
              : t("{supplier} has not tapped your Telegram link yet: messages are prepared for you to send on WhatsApp.", { supplier: s.name })}
          </p>
        )}
        <SupplierThread messages={agent?.messages ?? messages} supplier={s.name} locale={locale} notes={agent?.notes ?? []} reader={agent?.reader ?? "stand-in"} />
        <p className="demo-note">{t("Every message is kept here. Nothing is ordered until you tap Yes.")}</p>
        <SupplierComposer supplier={s.id} send={sendToSupplier} />
      </div>
      <TabBar role="owner" active="/owner/suppliers" ready={OWNER_READY} />
    </main>
  );
}
