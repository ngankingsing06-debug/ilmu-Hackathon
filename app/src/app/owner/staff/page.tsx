import Link from "next/link";
import { translate } from "../../../ui/locale";
import { AddStaffForm, NewPinForm } from "../../../ui/owner/staff-access";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { currentLanguage } from "../../language";
import { appMode } from "../../mode";
import { requireRole, sessionActor } from "../../session";
import { signOut } from "../../sign-in/actions";
import { shopAuth } from "../../store";
import { OWNER_READY } from "../tabs";
import { addStaff, removeDevice, setStaffPin, signOutEverywhere } from "./actions";
import "./staff.css";

export const dynamic = "force-dynamic";

/** Manage · Staff (pic/stockvia-shop-4-purchasing.png, 15): who can sign in, and on which devices. */
export default async function StaffPage() {
  await requireRole("owner");
  const locale = await currentLanguage();
  const t = (text: string, values?: Record<string, string>) => translate(locale, text, values);
  if (appMode(process.env) !== "shop") {
    return (
      <main>
        <PageHeader title="Staff" back="/owner/workspace" />
        <div className="page"><p className="caption">{t("Staff accounts and their phones are set up in the real shop. The demo's Staff need no PIN.")}</p></div>
        <TabBar role="owner" active="/owner/workspace" ready={OWNER_READY} />
      </main>
    );
  }
  const [actor, auth] = await Promise.all([sessionActor(), shopAuth()]);
  const [staff, devices] = await Promise.all([auth.staff(actor!), auth.devices(actor!)]);
  return (
    <main>
      <PageHeader title="Staff" back="/owner/workspace" />
      <div className="page staff-access">
        <section aria-labelledby="staff-people">
          <h2 id="staff-people" className="heading">{t("Staff")}</h2>
          {staff.length ? (
            <ul className="card white list">
              {staff.map((s) => (
                <li key={s.id} className="row-item">
                  <div className="row-main">
                    <span className="row-name">{s.name}</span>
                    <Link className="chip-select line" href={`/owner/staff/phone/${s.id}`}>{t("Add phone")}</Link>
                  </div>
                  <NewPinForm who={s.id} set={setStaffPin} />
                </li>
              ))}
            </ul>
          ) : (
            <p className="caption">{t("No Staff yet. Add each person with a 4-digit PIN, then add their phone.")}</p>
          )}
          <AddStaffForm add={addStaff} />
        </section>

        <section aria-labelledby="staff-devices">
          <h2 id="staff-devices" className="heading">{t("Devices that can sign in")}</h2>
          {devices.length ? (
            <ul className="card white list">
              {devices.map((d) => (
                <li key={d.id} className="row-item">
                  <form className="row-main" action={removeDevice.bind(null, d.id)}>
                    <span className="row-name">{d.label}</span>
                    <button type="submit" className="chip-select line">{t("Remove")}</button>
                  </form>
                </li>
              ))}
            </ul>
          ) : (
            <p className="caption">{t("No device yet. A Staff PIN works only on a device you added.")}</p>
          )}
          <Link className="btn sm" href="/owner/staff/phone/shared">{t("Add a shared device (POS computer)")}</Link>
        </section>

        <section aria-labelledby="owner-sign-in">
          <h2 id="owner-sign-in" className="heading">{t("Your sign-in")}</h2>
          <form action={signOut}><button type="submit" className="btn sm">{t("Sign out of this phone")}</button></form>
          <form action={signOutEverywhere}><button type="submit" className="btn sm danger">{t("Sign out every device")}</button></form>
          <p className="caption">{t("Lost a phone? Sign out every device, then sign in again on yours.")}</p>
        </section>
      </div>
      <TabBar role="owner" active="/owner/workspace" ready={OWNER_READY} />
    </main>
  );
}
