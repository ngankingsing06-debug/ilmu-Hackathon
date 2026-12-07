import { notFound } from "next/navigation";
import { oldPurchasingPage } from "../../../old-purchasing";
import { EveningSteps } from "../../../../../ui/owner/evening-steps";
import { QuoteEntry } from "../../../../../ui/owner/quote-entry";
import { PageHeader } from "../../../../../ui/page-header";
import { TabBar } from "../../../../../ui/tabbar";
import { translate } from "../../../../../ui/locale";
import { appStore } from "../../../../store";
import { currentLanguage } from "../../../../language";
import { requireRole } from "../../../../session";
import { addQuote, readQuote } from "../../../actions";
import { OWNER_READY } from "../../../tabs";

export const dynamic = "force-dynamic";

// Add a quote / paste their quote (review 2026-12-04 r1, B3): a Supplier's reply or price list for one item.
export default async function OwnerAddQuotePage({ params, searchParams }: { params: Promise<{ item: string }>; searchParams: Promise<{ supplier?: string }> }) {
  await requireRole("owner");
  oldPurchasingPage();
  const id = Number((await params).item);
  const supplier = Number((await searchParams).supplier);
  const [locale, entry] = await Promise.all([currentLanguage(), (await appStore()).owner().purchasing.quoteEntry(id).catch(() => null)]);
  if (!entry) notFound();
  const title = translate(locale, "Add a quote: {item}", { item: entry.item });
  const subtitle = entry.asked.length
    ? translate(locale, "You asked {suppliers} · paste their answer", { suppliers: entry.asked.join(", ") })
    : translate(locale, "A Supplier's reply or price list for tonight's order");
  return (
    <main className="owner-planning">
      <PageHeader title={title} subtitle={subtitle} back="/owner/quotes" />
      <EveningSteps at={3} />
      <div className="page">
        <QuoteEntry entry={entry} initialSupplier={entry.suppliers.some((s) => s.id === supplier) ? supplier : null} read={readQuote} save={addQuote} />
      </div>
      <TabBar role="owner" active="/owner/replenishment" ready={OWNER_READY} />
    </main>
  );
}
