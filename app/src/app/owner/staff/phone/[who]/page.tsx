import { notFound } from "next/navigation";
import { translate } from "../../../../../ui/locale";
import { EnrolPhone } from "../../../../../ui/owner/staff-access";
import { PageHeader } from "../../../../../ui/page-header";
import { TabBar } from "../../../../../ui/tabbar";
import { currentLanguage } from "../../../../language";
import { appMode } from "../../../../mode";
import { requireRole, sessionActor } from "../../../../session";
import { shopAuth } from "../../../../store";
import { OWNER_READY } from "../../../tabs";
import { startEnrolment } from "../../actions";
import "../../staff.css";

export const dynamic = "force-dynamic";

/** Add a Staff phone, or the shared POS computer (pic/stockvia-shop-4-purchasing.png, 15). */
export default async function AddPhonePage({ params }: { params: Promise<{ who: string }> }) {
  await requireRole("owner");
  if (appMode(process.env) !== "shop") notFound();
  const [{ who }, locale, actor, auth] = await Promise.all([params, currentLanguage(), sessionActor(), shopAuth()]);
  const t = (text: string, values?: Record<string, string>) => translate(locale, text, values);
  const person = who === "shared" ? null : (await auth.staff(actor!)).find((s) => String(s.id) === who);
  if (who !== "shared" && !person) notFound();
  return (
    <main>
      <PageHeader title={person ? t("Add {name}'s phone", { name: person.name }) : t("Add a shared device")} subtitle={t("Manage · Staff")} back="/owner/staff" />
      <div className="page staff-access">
        <EnrolPhone who={who} name={person?.name ?? null} start={startEnrolment} />
      </div>
      <TabBar role="owner" active="/owner/workspace" ready={OWNER_READY} />
    </main>
  );
}
