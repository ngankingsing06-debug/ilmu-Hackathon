import { translate } from "../../../ui/locale";
import { SupplierLinkForm } from "../../../ui/owner/supplier-actions";
import { SupplierCard } from "../../../ui/owner/suppliers";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { appStore, shopNegotiation } from "../../store";
import { AutoSendSwitch } from "../../../ui/owner/ready-actions";
import { setAutomaticSending } from "../ready/actions";
import { OWNER_READY } from "../tabs";
import { cancelSupplierLink, makeSupplierLink } from "./actions";
import "../staff/staff.css";
import "./suppliers.css";
import "../ready/ready.css";

export const dynamic = "force-dynamic";

/** Manage · Suppliers (pic/stockvia-shop-5-negotiation.png, 23): who is on Telegram, and their one-time links. */
export default async function SuppliersPage() {
  await requireRole("owner");
  const [locale, store] = await Promise.all([currentLanguage(), appStore()]);
  const t = (text: string) => translate(locale, text);
  const { telegram, suppliers } = await store.owner().suppliers.list();
  // The stop switch exists where Stockvia sends on its own: the real shop.
  const loop = await shopNegotiation();
  const sending = loop ? await loop.automaticSending() : null;
  return (
    <main>
      <PageHeader title="Suppliers" subtitle={t("Manage")} back="/owner/workspace" />
      <div className="page suppliers-page">
        <p className="caption">{t("Stockvia talks to a Supplier on Telegram once they tap your shop's link one time.")}</p>
        {!telegram && (
          <p className="demo-note">{t("Telegram is not connected yet. Until then: Stockvia prepares each message and you send it on WhatsApp.")}</p>
        )}
        {suppliers.length ? (
          <ul className="supplier-list">
            {suppliers.map((s) => (
              <SupplierCard
                key={s.id}
                s={s}
                locale={locale}
                linkForm={<SupplierLinkForm supplier={s.id} again={s.telegram === "link-made"} make={makeSupplierLink} />}
                cancel={
                  <form action={cancelSupplierLink.bind(null, s.id)}>
                    <button type="submit" className="chip-select line">{t("Cancel the link")}</button>
                  </form>
                }
              />
            ))}
          </ul>
        ) : (
          <p className="caption">{t("No Suppliers yet. They come in with your shop's setup import.")}</p>
        )}
        {sending && <AutoSendSwitch on={sending.automatic} action={setAutomaticSending} />}
      </div>
      <TabBar role="owner" active="/owner/suppliers" ready={OWNER_READY} />
    </main>
  );
}
