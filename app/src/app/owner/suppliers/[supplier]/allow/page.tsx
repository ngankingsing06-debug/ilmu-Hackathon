import Link from "next/link";
import { notFound } from "next/navigation";
import { translate } from "../../../../../ui/locale";
import { ActForm } from "../../../../../ui/owner/ready-actions";
import { AllowRules } from "../../../../../ui/owner/trust-ladder";
import { PageHeader } from "../../../../../ui/page-header";
import { TabBar } from "../../../../../ui/tabbar";
import { currentLanguage } from "../../../../language";
import { requireRole } from "../../../../session";
import { shopNegotiation } from "../../../../store";
import { OWNER_READY } from "../../../tabs";
import { allowSupplier } from "../../trust-actions";
import "../../suppliers.css";

export const dynamic = "force-dynamic";

/**
 * Allow one Supplier (pic/stockvia-shop-9-trust-and-waste.png, 45; ADR-0014): what it means, with the Owner's own
 * limits, then "Yes, allow" or "Not now". Only after 5 readings in a row, on a channel Stockvia sends on itself.
 */
export default async function AllowSupplierPage({ params }: { params: Promise<{ supplier: string }> }) {
  await requireRole("owner");
  const [{ supplier }, locale, loop] = await Promise.all([params, currentLanguage(), shopNegotiation()]);
  const id = Number(supplier);
  if (!loop || !Number.isSafeInteger(id) || id <= 0) notFound();
  const t = (text: string, values?: Record<string, string | number>) => translate(locale, text, values);
  const trust = await loop.trust();
  const s = trust.suppliers.find((x) => x.supplierId === id);
  if (!s) notFound();
  return (
    <main>
      <PageHeader title={t("Let Stockvia order from {supplier}?", { supplier: s.supplier })} subtitle={t("Suppliers")} back="/owner/suppliers" />
      <div className="page suppliers-page">
        <AllowRules supplier={s.supplier} maxOrderTotal={trust.maxOrderTotal} weeklyCap={trust.week.cap} locale={locale} />
        {s.allowed ? (
          <p className="caption">{t("{supplier} is allowed already.", { supplier: s.supplier })}</p>
        ) : s.canAllow ? (
          <div className="trust-actions">
            <ActForm action={allowSupplier} label="Yes, allow" busy="Saving…" className="btn primary" hidden={{ supplier: s.supplierId }} />
            <Link className="btn" href="/owner/suppliers">{t("Not now")}</Link>
          </div>
        ) : (
          <p className="caption">{s.channel === "manual"
            ? t("{supplier} gets messages you send yourself: Stockvia cannot order from them alone.", { supplier: s.supplier })
            : t("{supplier} has {count} of 5 read right in a row: it can be allowed at 5.", { supplier: s.supplier, count: s.inARow })}</p>
        )}
      </div>
      <TabBar role="owner" active="/owner/suppliers" ready={OWNER_READY} />
    </main>
  );
}
