import Link from "next/link";
import { notFound } from "next/navigation";
import { translate } from "../../../../../ui/locale";
import { ConnectSwitch } from "../../../../../ui/owner/connect-switch";
import { PageHeader } from "../../../../../ui/page-header";
import { TabBar } from "../../../../../ui/tabbar";
import { currentLanguage } from "../../../../language";
import { requireRole } from "../../../../session";
import { shopSetup } from "../../../../store";
import { OWNER_READY } from "../../../tabs";
import { switchFromSample } from "../actions";
import "../../../staff/staff.css";
import "../../setup.css";

export const dynamic = "force-dynamic";

/** Step 4: switch from the sample data in one confirmed step (pic/stockvia-shop-6-connect-data.png, 34). */
export default async function ConnectSwitchPage() {
  await requireRole("owner");
  const [locale, setup] = await Promise.all([currentLanguage(), shopSetup()]);
  if (!setup) notFound();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const counts = await setup.sampleData();
  return (
    <main>
      <PageHeader title="Switch to your shop's data" subtitle={t("Connect · {step} of 4", { step: 4 })} back="/owner/setup/connect" />
      <div className="page setup-page">
        {counts ? <ConnectSwitch counts={counts} action={switchFromSample} /> : (
          <>
            <p className="card setup-result" role="status">{t("Your shop shows only its own data ✓ There is no sample data to remove.")}</p>
            <Link className="btn" href="/owner/setup/connect">{t("Back to the steps")}</Link>
          </>
        )}
      </div>
      <TabBar role="owner" active="/owner/setup" ready={OWNER_READY} />
    </main>
  );
}
