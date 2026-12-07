import { translate } from "../../../ui/locale";
import { SupplierLinkForm } from "../../../ui/owner/supplier-actions";
import { SupplierCard } from "../../../ui/owner/suppliers";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { appStore, shopNegotiation } from "../../store";
import { ActForm, AutoSendSwitch } from "../../../ui/owner/ready-actions";
import { TrustList, WaitingList } from "../../../ui/owner/trust-ladder";
import { setAutomaticSending } from "../ready/actions";
import { OWNER_READY } from "../tabs";
import { cancelSupplierLink, makeSupplierLink } from "./actions";
import { cancelWaiting, sendWaiting, stopSupplier } from "./trust-actions";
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
  // The stop switch for what Stockvia sends on its own.
  const loop = await shopNegotiation();
  const sending = await loop.automaticSending();
  // The trust ladder (ticket real-shop/19, screen 44) and what waited while sending was off (ADR-0014).
  const [trust, waiting] = await Promise.all([loop.trust(), loop.waiting()]);
  return (
    <main>
      <PageHeader title="Suppliers" subtitle={t("Shop")} back="/owner/workspace" />
      <div className="page suppliers-page">
        <p className="caption">{t("Stockvia talks to Suppliers on Telegram only. Each Supplier taps their own link once; until then, what you send them waits here.")}</p>
        {!telegram && (
          <p className="demo-note">{t("Telegram is not connected yet: messages to Suppliers wait until it is.")}</p>
        )}
        {suppliers.length ? (
          <ul className="supplier-list">
            {suppliers.map((s) => (
              <SupplierCard
                key={s.id}
                s={s}
                locale={locale}
                linkForm={<SupplierLinkForm supplier={s.id} name={s.name} again={s.telegram === "link-made"} waiting={s.waiting} make={makeSupplierLink} />}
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
        <TrustList
          trust={trust}
          locale={locale}
          stopFor={(id) => <ActForm action={stopSupplier} label="Stop: every order waits for me" busy="Stopping…" className="btn sm" hidden={{ supplier: id }} />}
        />
        <AutoSendSwitch on={sending.automatic} action={setAutomaticSending} />
        <p className="caption">{t("On again: you choose Send or Cancel for each that waited. Only Suppliers Stockvia sends to itself can be allowed; Stop keeps the count.")}</p>
        <WaitingList
          list={waiting}
          locale={locale}
          send={(id) => <ActForm action={sendWaiting} label="Send" busy="Sending…" className="btn primary sm" hidden={{ id }} />}
          cancel={(id) => <ActForm action={cancelWaiting} label="Cancel" busy="Cancelling…" className="btn sm" hidden={{ id }} />}
        />
      </div>
      <TabBar role="owner" active="/owner/suppliers" ready={OWNER_READY} />
    </main>
  );
}
