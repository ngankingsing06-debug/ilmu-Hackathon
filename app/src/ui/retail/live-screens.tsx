"use client";

import { LanguageSelect, useLanguage } from "./i18n";
import { NotificationPreferences, NotificationPriorities } from "./notifications";
import { lazy, Suspense, useState, type ReactNode } from "react";
import type { WorkspaceSection } from "./navigation";
import { SourceTag } from "./demand-visuals";
import { ConnectionsLive } from "./integration";
import { ProductIdentity } from "./product-identity";
import type { ReadResult } from "../../retail/contracts";
import { pageSize, useRead, useRetail } from "../../retail/live-state";
import { DataTable, FormModal, LabelStatus, PageControls, RemoteState, ResourceTable, TextField, stringField, useAllowed, useDisplay } from "./live-controls";
import { RevenueChart } from "./revenue-chart";
import { CategoryRevenue } from "./report-visuals";
import { Empty, Glyph, PageHead, Panel, Tabs, Tag } from "./view";

const Products = lazy(() => import("./live-operations").then((module) => ({ default: module.ProductsLive })));
const Inventory = lazy(() => import("./live-operations").then((module) => ({ default: module.InventoryLive })));
const Sales = lazy(() => import("./live-operations").then((module) => ({ default: module.SalesLive })));
const Suppliers = lazy(() => import("./live-operations").then((module) => ({ default: module.SuppliersLive })));
const Promotions = lazy(() => import("./promotions").then((module) => ({ default: module.PromotionsLive })));
const Orders = lazy(() => import("./live-orders").then((module) => ({ default: module.OrdersLive })));
const Insights = lazy(() => import("./live-intelligence").then((module) => ({ default: module.InsightsLive })));
const Purchasing = lazy(() => import("./live-intelligence").then((module) => ({ default: module.PurchasingLive })));

export function LiveScreen({ section, tab }: { section: WorkspaceSection; tab?: string }) {
  const content = {
    dashboard: <DashboardLive />,
    products: <Products id={tab} />,
    inventory: <Inventory tab={tab} />,
    sales: <Sales tab={tab} />,
    promotions: <Promotions productId={tab} />,
    suppliers: <Suppliers id={tab} />,
    orders: <Orders id={tab} />,
    insights: <Insights tab={tab} />,
    purchasing: <Purchasing tab={tab} />,
    reports: <ReportsLive key={tab} tab={tab} />,
    settings: <SettingsLive tab={tab} />,
  }[section];
  return <Suspense fallback={<RemoteState loading />}>{content}</Suspense>;
}

function Metric({ label, value, detail, icon, tone }: { label: string; value: string; detail?: ReactNode; icon: string; tone: string }) {
  const { t } = useLanguage();
  return <section className="rp-metric"><div className="rp-metric-top"><h2>{t(label)}</h2><span className={`rp-tile rp-tile-${tone}`}><Glyph name={icon} /></span></div><strong>{value}</strong>{detail && <p>{detail}</p>}</section>;
}

function DashboardLive() {
  const { t, locale } = useLanguage();
  const { session } = useRetail();
  const [days, setDays] = useState(7);
  const { result, retry } = useRead("dashboard", { days });
  const { date, money, quantity, percentage } = useDisplay();
  const compactDate = new Intl.DateTimeFormat(locale, { month: "short", day: "numeric", timeZone: "UTC" });
  const data = result.status === "ready" ? result.data : undefined;
  const priorities = data?.priorities.filter((priority) => priority.section !== "pos" && session.sections.includes(priority.section)) ?? [];
  return <>
    <PageHead title={t("Business overview")} description={t("Your shop at a glance · {0}", [date(session.workspace.businessDate)])}
      action={<>{session.sections.includes("reports") && <a href="#reports" className="rp-btn rp-outline"><Glyph name="chart" /> {" " + t("View reports")}</a>}{session.sections.includes("sales") && <a href="#sales/integration" className="rp-inline-link">{t("Sales data sources")}</a>}</>} />
    {data ? <>
      <div className="rp-metrics">
        <Metric label={t("Sales today")} value={money(data.salesToday)} icon="wallet" tone="blue" detail={data.salesChange === null ? null : `${percentage(data.salesChange)} vs. previous day`} />
        {data.inventoryValue !== undefined && <Metric label={t("Inventory value")} value={money(data.inventoryValue)} icon="layers" tone="violet" />}
        <Metric label={t("Active products")} value={quantity(data.activeProducts)} icon="box" tone="green" detail={`${quantity(data.lowStock)} low or out of stock`} />
        <Metric label={t("Open purchase orders")} value={quantity(data.openOrders)} icon="clipboard" tone="amber" />
      </div>
      <div className="rp-overview-main">
        <section className="rp-brief" aria-labelledby="rp-live-brief">
          <div className="rp-brief-head"><span className="rp-tile"><Glyph name="sparkle" /></span></div>
          <h2 id="rp-live-brief">{t("Today’s tasks")}</h2>
          <NotificationPriorities />
          {!priorities.length && <p>{t("No recommendations are available.")}</p>}
          <div className="rp-brief-list">{priorities.map((item) =>
            <a href={`#${item.section}`} key={item.id}><span className="rp-brief-icon"><Glyph name="info" size={17} /></span><span><strong>{item.title}</strong><small>{item.description}</small><SourceTag source={item.source} /></span><Glyph name="chevron" size={15} /></a>)}</div>
          {session.sections.includes("promotions") && <a className="rp-brief-action" href="#optimization">{t("Stock actions")}<Glyph name="arrow" size={16} /></a>}
        </section>
        <Panel className="rp-performance" title={t("Sales performance")} description={t("Recorded daily revenue")}
          action={<label className="rp-range"><span className="rp-sr-only">{t("Chart period")}</span><Glyph name="calendar" size={15} /><select value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={7}>{t("Last 7 days")}</option><option value={14}>{t("Last 14 days")}</option><option value={30}>{t("Last 30 days")}</option></select></label>}>
          {data.chart.length ? <RevenueChart data={data.chart} wide formatMoney={money} formatDate={(value) => compactDate.format(new Date(`${value}T00:00:00Z`))} /> : <Empty title={t("No sales in this period")} />}
        </Panel>
      </div>
      <div className="rp-dashboard-grid rp-dashboard-lower">
        <Panel title={t("Inventory watchlist")} description={t("Items that may need action")}>
          <DataTable label={t("Inventory watchlist")} items={data.watchlist} rowKey={(item) => item.productId} columns={[
            { label: "Product", render: (item) => <ProductIdentity name={item.productName} detail={item.sku} src={item.imageUrl} /> }, { label: "Available", render: (item) => `${quantity(item.available)} ${item.unit}` }, { label: "Status", render: (item) => <LabelStatus value={item.status} /> },
          ]} />
        </Panel>
        <Panel title={t("Best sellers")} description={t("By recorded quantity")}>
          <DataTable label={t("Best sellers")} items={data.bestSellers} rowKey={(item) => item.productId} columns={[{ label: "Product", render: (item) => <ProductIdentity name={item.name} src={item.imageUrl} detail={[item.brand, item.packaging].filter(Boolean).join(" · ")} /> }, { label: "Units", render: (item) => `${quantity(item.units)} ${item.unit}` }]} />
        </Panel>
      </div>
      <Panel title={t("Recent stock movements")}><DataTable label={t("Recent stock movements")} items={data.activity} rowKey={(item) => item.id}
        columns={[{ label: "Product", render: (item) => <ProductIdentity name={item.productName} detail={item.sku} src={item.imageUrl} /> }, { label: "Date", render: (item) => date(item.date) }, { label: "Movement", render: (item) => item.type }, { label: "Quantity", render: (item) => `${quantity(item.quantity)} ${item.unit}` }]} /></Panel>
    </> : <RemoteState loading={result.status === "loading"} error={result.status === "error" ? result.error : undefined} retry={retry} />}
  </>;
}

const reportTabs = [{ id: "sales", label: "Sales & profit" }, { id: "inventory", label: "Inventory" }, { id: "purchasing", label: "Purchasing" }, { id: "recommendations", label: "Business impact" }, { id: "optimization", label: "Stock optimization" }];

function ReportsLive({ tab }: { tab?: string }) {
  const { t } = useLanguage();
  const { go, session, service } = useRetail();
  const selected = reportTabs.find((item) => item.id === tab) ?? reportTabs[0]!;
  const [cursor, setCursor] = useState<string>();
  const [period, setPeriod] = useState<{ from?: string; to?: string }>({});
  const [dateError, setDateError] = useState("");
  const report = useRead("reports", { kind: selected.id, ...period, cursor, limit: pageSize });
  const { money, quantity, date, percentage } = useDisplay();
  const canExport = session.actions.includes("exportReport");
  return <>
    <PageHead title={t("Reports")} description={t("Review sales, inventory and purchasing metrics supplied by the business data service.")}
      action={canExport && <a className="rp-btn rp-outline" href={service.reportExportUrl({ kind: selected.id, ...period })}><Glyph name="download" /> {" " + t("Export report")}</a>} />
    <Tabs items={reportTabs} value={selected.id} onChange={(value) => { setCursor(undefined); go(`reports/${value}`); }} />
    <Panel title={t(selected.label)}>
      <form className="rp-toolbar" onSubmit={(event) => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const from = stringField(data, "from"); const to = stringField(data, "to");
        if (from && to && from > to) { setDateError("The start date must be on or before the end date."); return; }
        setDateError(""); setCursor(undefined); setPeriod({ from: from || undefined, to: to || undefined });
      }}>
        <TextField name="from" label={t("From date")} type="date" required={false} /><TextField name="to" label={t("To date")} type="date" required={false} />
        <button className="rp-btn rp-outline" type="submit">{t("Apply date range")}</button>
      </form>
      {dateError && <p role="alert" className="rp-inline-error">{t(dateError)}</p>}
      {report.result.status === "ready" ? <div className="rp-stack">
        {report.result.data.period && <p className="rp-muted">{t("Report period") + " "}{date(report.result.data.period.from)} – {date(report.result.data.period.to)}</p>}
        {!!report.result.data.metrics.length && <dl className="rp-report-values">{report.result.data.metrics.map((metric) => <div className="rp-item" key={metric.id}><dt>{t(metric.label)}</dt><dd><strong>{metric.unit === "currency" ? money(metric.value) : metric.unit === "ratio" ? percentage(metric.value) : quantity(metric.value)}</strong>{(metric.basis || selected.id === "optimization") && <Tag tone={metric.basis === "estimate" ? "blue" : metric.basis === "actual" ? "green" : "neutral"}>{t(metric.basis === "estimate" ? "Estimate" : metric.basis === "actual" ? "Recorded actual" : "Basis unreported")}</Tag>}</dd></div>)}</dl>}
        {!!report.result.data.trend.length && <RevenueChart wide data={report.result.data.trend} formatMoney={money} formatDate={date} />}
        {report.result.data.categoryRevenue && <section className="rp-item"><h3>{t("Revenue by category")}</h3><CategoryRevenue data={report.result.data.categoryRevenue} money={money} /></section>}
        <DataTable label={selected.label} items={report.result.data.rows.items} rowKey={(item) => item.id} columns={[
          { label: "Record", render: (item) => item.label }, { label: "Quantity", render: (item) => quantity(item.quantity) },
          { label: "Amount", render: (item) => money(item.value) }, { label: "Status", render: (item) => item.status ? t(item.status) : "—" },
          ...(selected.id === "optimization" ? [{ label: "Basis", render: (item: ReadResult<"reports">["rows"]["items"][number]) => t(item.basis === "actual" ? "Recorded actual" : item.basis === "estimate" ? "Estimate" : "Basis unreported") }] : []),
        ]} />
        <PageControls page={report.result.data.rows} move={setCursor} />
      </div> : <RemoteState loading={report.result.status === "loading"} error={report.result.status === "error" ? report.result.error : undefined} retry={report.retry} />}
    </Panel>
  </>;
}

type TeamUser = ReadResult<"users">["items"][number];

function SettingsLive({ tab }: { tab?: string }) {
  const { t, locale } = useLanguage();
  const { session, go } = useRetail();
  const { date } = useDisplay();
  const [user, setUser] = useState<TeamUser | "new">();
  const allow = useAllowed("saveUser");
  const settingsTabs = [{ id: "workspace", label: "Workspace" }, { id: "integrations", label: "Integrations" }, { id: "notifications", label: "Notification preferences" },
    ...(session.actions.includes("viewUsers") ? [{ id: "users", label: "Users & permissions" }] : []),
    ...(session.actions.includes("viewIntegrations") ? [{ id: "automation", label: "Agent authorization" }] : []),
    ...(session.actions.includes("viewAuditEvents") ? [{ id: "activity", label: "Activity log" }] : [])];
  const selected = settingsTabs.find((item) => item.id === tab)?.id ?? "workspace";
  const showUsers = selected === "users";
  return <>
    <PageHead title={t("Settings")} description={t("Review workspace details and manage team access.")} />
    <Tabs items={settingsTabs} value={selected} onChange={(value) => go(`settings/${value}`)} />
    {selected === "workspace" && <Panel title={t("Language preferences")}><LanguageSelect /></Panel>}
    {selected === "notifications" && <NotificationPreferences />}
    {selected === "integrations" && <ConnectionsLive />}
    {selected === "automation" && <ConnectionsLive automationOnly />}
    {selected === "activity" && <ResourceTable resource="auditEvents" title={t("Activity log")} searchable={false} rowKey={(row) => row.id} columns={[{ label: "Event", render: (row) => row.label }, { label: "Time", render: (row) => new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: session.workspace.timeZone }).format(new Date(row.at)) }, { label: "State", render: (row) => <LabelStatus value={row.state} /> }, { label: "Details", render: (row) => row.description ?? row.reference ?? "—" }]} />}
    {showUsers ? <ResourceTable resource="users" title={t("Team members")} rowKey={(item) => item.id}
      action={allow && <button type="button" className="rp-btn rp-primary" onClick={() => setUser("new")}><Glyph name="plus" /> {" " + t("Add user")}</button>}
      columns={[
        { label: "Name", render: (item) => item.name }, { label: "Email", render: (item) => item.email }, { label: "Role", render: (item) => item.role },
        { label: "Status", render: (item) => <LabelStatus value={item.active ? "Active" : "Inactive"} /> },
        ...(allow ? [{ label: "Action", render: (item: TeamUser) => <button type="button" className="rp-btn rp-outline" onClick={() => setUser(item)}>{t("Edit")}<span className="rp-sr-only"> {item.name}</span></button> }] : []),
      ]} /> : selected === "workspace" && <div className="rp-grid-2">
      <Panel title={session.workspace.name} description={t("Workspace details")}>
        <dl className="rp-definition"><div><dt>{t("Business type")}</dt><dd>{session.workspace.businessType ?? t("Not recorded")}</dd></div><div><dt>{t("Language and region")}</dt><dd>{session.workspace.locale}</dd></div><div><dt>{t("Currency")}</dt><dd>{session.workspace.currency}</dd></div><div><dt>{t("Business date")}</dt><dd>{date(session.workspace.businessDate)}</dd></div><div><dt>{t("Time zone")}</dt><dd>{session.workspace.timeZone}</dd></div></dl>
      </Panel>
      <Panel title={t("Your account")}><dl className="rp-definition"><div><dt>{t("Name")}</dt><dd>{session.user.name}</dd></div><div><dt>{t("Role")}</dt><dd>{session.user.role}</dd></div></dl></Panel>
    </div>}
    {showUsers && user && allow && <UserForm user={user === "new" ? undefined : user} close={() => setUser(undefined)} />}
  </>;
}

function UserForm({ user, close }: { user?: TeamUser; close: () => void }) {
  const { t } = useLanguage();
  const roles = useRead("roles");
  const { submit } = useRetail();
  return <FormModal title={user ? t("Edit team member") : t("Add team member")} ready={roles.result.status === "ready" && roles.result.data.length > 0} submitLabel={t("Save team member")} close={close}
    save={async (fields) => !!await submit("saveUser", { id: user?.id, version: user?.version, name: stringField(fields, "name"), email: stringField(fields, "email"), roleId: stringField(fields, "role"), active: fields.get("active") === "on" }, "Team member saved.")}>
    <div className="rp-fields">
      <TextField label={t("Name")} name="name" value={user?.name} /><TextField label={t("Email")} name="email" type="email" value={user?.email} />
      {roles.result.status === "ready" ? <label className="rp-field">{t("Role")}<select name="role" required defaultValue={user?.roleId ?? ""}><option value="">{t("Choose a role")}</option>{roles.result.data.map((role) => <option key={role.id} value={role.id}>{role.label}</option>)}</select></label>
        : <RemoteState loading={roles.result.status === "loading"} error={roles.result.status === "error" ? roles.result.error : undefined} retry={roles.retry} />}
      <label className="rp-check"><input type="checkbox" name="active" defaultChecked={user?.active ?? true} /> {" " + t("Active account")}</label>
    </div>
  </FormModal>;
}
