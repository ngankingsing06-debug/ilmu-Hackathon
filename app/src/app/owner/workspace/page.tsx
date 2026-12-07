import Link from "next/link";
import { Fragment } from "react";
import { Catalog } from "../../../ui/catalog";
import { IlmuTrigger } from "../../../ui/owner/ilmu-assistant";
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
import { redirect } from "next/navigation";
import { currentLanguage } from "../../language";
import { requireRole } from "../../session";
import { OWNER_READY } from "../tabs";
import { ActionsPanel, ReportsPanel } from "./panels";

const sections = [
  ["catalog", "Stock"], ["actions", "Inbox"], ["reports", "Reports"], ["connections", "Import data"],
] as const;

export default async function WorkspacePage({ searchParams }: { searchParams: Promise<{ view?: string; q?: string; updated?: string; days?: string; range?: string; from?: string; to?: string; scope?: string; category?: string; test?: string; problem?: string }> }) {
  await requireRole("owner");
  const [query, locale, store] = await Promise.all([searchParams, currentLanguage(), appStore()]);
  const workspace = store.owner().workspace;
  // The old Integrations tab is gone: the POS is under Connections and the imports, with Undo, on Today.
  // An old link lands on Today's POS import.
  if (query.view === "integrations") redirect("/owner#pos");
  const selected = sections.find(([key]) => key === query.view)?.[0] ?? "catalog";
  const catalogSearch = typeof query.q === "string" ? query.q.slice(0, 200) : "";
  const updated = typeof query.updated === "string" && /^\d{1,16}$/.test(query.updated) ? query.updated : "";
  const t = (text: string) => translate(locale, text);
  return (
    <main>
      <PageHeader title={sections.find(([key]) => key === selected)![1]} />
      <div className="page manage-page">
        <nav className="manage-nav" aria-label={t("Manage")}>
          {sections.map(([key, label]) => (
            <Fragment key={key}>
              <Link href={`/owner/workspace?view=${key}`} aria-current={selected === key ? "page" : undefined}>{t(label)}</Link>
              {key === "catalog" && <IlmuTrigger className="manage-ilmu" />}
            </Fragment>
          ))}
          <Link href="/owner/suppliers">{t("Suppliers")}</Link>
          <Link href="/owner/staff">{t("Staff")}</Link>
          <Link href="/owner/setup">{t("Settings")}</Link>
          <Link href="/owner/shop">{t("Shop profile")}</Link>
        </nav>
        {selected === "catalog" && <Catalog key={`${updated}|${catalogSearch}`} initialSearch={catalogSearch} items={await workspace.catalog()} />}
        {selected === "actions" && <ActionsPanel alerts={await workspace.alerts()} locale={locale} category={query.category} />}
        {selected === "reports" && <ReportsPanel data={await workspace.reports(query)} locale={locale} pairs={await (await shopSets()).page()} />}
        {selected === "connections" && <ConnectionsPanel rows={connectionsPage(process.env)} locale={locale} pos={await posRow()} />}
        {selected === "connections" && <OnlinePaymentPanel locale={locale} test={query.test} problem={query.problem} />}
      </div>
      <TabBar role="owner" active={selected === "catalog" ? "/owner/workspace" : `/owner/workspace?view=${selected}`} ready={OWNER_READY} />
    </main>
  );
}

/**
 * Online payment's switch under Connections (ticket real-shop/12). Back from HitPay with `?test=<nonce>`: the test
 * payment is checked against HitPay's API (never the return address's own status).
 */
async function OnlinePaymentPanel({ locale, test, problem }: { locale: Parameters<typeof OnlinePaymentSwitch>[0]["locale"]; test?: string; problem?: string }) {
  const payments = (await shopOnline()).payments();
  const h = await headers();
  const ip = (h.get("x-real-ip")?.trim() || h.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown").slice(0, 64);
  const testResult = test && /^[A-Za-z0-9_-]{20,64}$/.test(test) ? await payments.checkTest(test, ip) : null;
  return <OnlinePaymentSwitch locale={locale} state={await payments.state()} startTest={startTestPayment} setLive={setOnlinePayment} problem={problem?.slice(0, 300) ?? null} testResult={testResult} />;
}

/** The POS row of Connections (screen 42). */
async function posRow(): Promise<PosRowView> {
  const status = await (await shopPos()).status();
  if (!status) return { state: "none" };
  if (!status.imported) return { state: "checked", store: status.store };
  return { state: status.state, store: status.store, lastSaleAt: status.lastSaleAt };
}
