import Link from "next/link";
import { Catalog } from "../../../ui/catalog";
import { ConnectionsPanel } from "../../../ui/owner/connections";
import { connectionsPage } from "../../../packages/screens/connections";
import { translate } from "../../../ui/locale";
import { PageHeader } from "../../../ui/page-header";
import { TabBar } from "../../../ui/tabbar";
import { appStore, shopOnline, shopPos, shopSets } from "../../store";
import type { PosRowView } from "../../../ui/owner/connections";
import { OnlinePaymentSwitch } from "../../../ui/owner/online-payments";
import { setOnlinePayment, startTestPayment } from "../payments/actions";
import { headers } from "next/headers";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { OWNER_READY } from "../tabs";
import { ActionsPanel, IntegrationPanel, ReportsPanel } from "./panels";

const sections = [
  ["catalog", "Catalog"], ["actions", "Actions"], ["reports", "Reports"], ["integrations", "Integrations"], ["connections", "Connections"],
] as const;

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<{ view?: string; days?: string; range?: string; from?: string; to?: string; scope?: string; category?: string; test?: string; problem?: string }> }) {
  await requireRole("owner");
  const [query, locale, store] = await Promise.all([searchParams, currentLanguage(), appStore()]);
  const workspace = store.owner().workspace;
  const selected = sections.find(([key]) => key === query.view)?.[0] ?? "catalog";
  const t = (text: string) => translate(locale, text);
  return (
    <main>
      <PageHeader title="Manage" />
      <div className="page manage-page">
        <nav className="manage-nav" aria-label={t("Manage")}>
          {sections.map(([key, label]) => <Link key={key} href={`/owner/workspace?view=${key}`} aria-current={selected === key ? "page" : undefined}>{t(label)}</Link>)}
          <Link href="/owner/suppliers">{t("Suppliers")}</Link>
          <Link href="/owner/staff">{t("Staff")}</Link>
          <Link href="/owner/setup">{t("Setup")}</Link>
        </nav>
        {selected === "catalog" && <Catalog items={await workspace.catalog()} />}
        {selected === "actions" && <ActionsPanel alerts={await workspace.alerts()} locale={locale} category={query.category} />}
        {selected === "reports" && <ReportsPanel data={await workspace.reports(query)} locale={locale} pairs={await (await shopSets())?.page()} />}
        {selected === "integrations" && <IntegrationPanel data={await workspace.integration()} locale={locale} />}
        {selected === "connections" && <ConnectionsPanel rows={connectionsPage(process.env)} locale={locale} pos={await posRow()} />}
        {selected === "connections" && <OnlinePaymentPanel locale={locale} test={query.test} problem={query.problem} />}
      </div>
      <TabBar role="owner" active={selected === "catalog" ? "/owner/workspace" : `/owner/workspace?view=${selected}`} ready={OWNER_READY} />
    </main>
  );
}

/**
 * Online payment's switch under Connections (ticket real-shop/12). Back from HitPay with `?test=<nonce>`: the test
 * payment is checked against HitPay's API (never the return address's own status). Only in the real shop.
 */
async function OnlinePaymentPanel({ locale, test, problem }: { locale: Parameters<typeof OnlinePaymentSwitch>[0]["locale"]; test?: string; problem?: string }) {
  const online = await shopOnline();
  if (!online) return null;
  const payments = online.payments();
  const h = await headers();
  const ip = (h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown").slice(0, 64);
  const testResult = test && /^[A-Za-z0-9_-]{20,64}$/.test(test) ? await payments.checkTest(test, ip) : null;
  return <OnlinePaymentSwitch locale={locale} state={await payments.state()} startTest={startTestPayment} setLive={setOnlinePayment} problem={problem?.slice(0, 300) ?? null} testResult={testResult} />;
}

/** The POS row of Connections (screen 42): null in the demo. */
async function posRow(): Promise<PosRowView | null> {
  const pos = await shopPos();
  if (!pos) return null;
  const status = await pos.status();
  if (!status) return { state: "none" };
  if (!status.imported) return { state: "checked", store: status.store };
  return { state: status.state, store: status.store, lastSaleAt: status.lastSaleAt };
}
