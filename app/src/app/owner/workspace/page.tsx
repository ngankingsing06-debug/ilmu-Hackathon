import Link from "next/link";
import { Catalog } from "../../../ui/catalog";
import { translate } from "../../../ui/locale";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { demoStore } from "../../demo-store";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { OWNER_READY } from "../tabs";
import { ActionsPanel, IntegrationPanel, ReportsPanel } from "./panels";

const sections = [
  ["catalog", "Catalog"], ["actions", "Actions"], ["reports", "Reports"], ["integrations", "Integrations"],
] as const;

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<{ view?: string; days?: string; range?: string; from?: string; to?: string; scope?: string; category?: string }> }) {
  await requireRole("owner");
  const [query, locale, store] = await Promise.all([searchParams, currentLanguage(), demoStore()]);
  const workspace = store.owner().workspace;
  const selected = sections.find(([key]) => key === query.view)?.[0] ?? "catalog";
  const t = (text: string) => translate(locale, text);
  return (
    <main>
      <PageHeader title="Manage" />
      <div className="page manage-page">
        <nav className="manage-nav" aria-label={t("Manage")}>
          {sections.map(([key, label]) => <Link key={key} href={`/owner/workspace?view=${key}`} aria-current={selected === key ? "page" : undefined}>{t(label)}</Link>)}
        </nav>
        {selected === "catalog" && <Catalog items={await workspace.catalog()} />}
        {selected === "actions" && <ActionsPanel alerts={await workspace.alerts()} locale={locale} category={query.category} />}
        {selected === "reports" && <ReportsPanel data={await workspace.reports(query)} locale={locale} />}
        {selected === "integrations" && <IntegrationPanel data={await workspace.integration()} locale={locale} />}
      </div>
      <TabBar role="owner" active={selected === "catalog" ? "/owner/workspace" : `/owner/workspace?view=${selected}`} ready={OWNER_READY} />
    </main>
  );
}
