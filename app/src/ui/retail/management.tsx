"use client";

import { LanguageSelect, useLanguage, useSampleFormat } from "./i18n";
import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { compareQuotes, orderTotals, salesSummary } from "../../retail/development/analytics";
import { SalesPerformance } from "./dashboard";
import { NotificationPreferences } from "./notifications";
import { CategoryRevenue } from "./report-visuals";
import { Table } from "./operations-shared";
import { sampleShop } from "../../retail/development/seed";
import { createDemoState, DEMO_TODAY, inventoryRows, saveUser, shiftDate, type User } from "../../retail/development/model";
import { Empty, Glyph, Modal, PageHead, Panel, Tabs, Tag, type ScreenProps } from "./view";

const reportTabs = [{ id: "sales", label: "Sales & profit" }, { id: "inventory", label: "Inventory" }, { id: "purchasing", label: "Purchasing" }, { id: "recommendations", label: "Business impact" }, { id: "optimization", label: "Stock optimization" }];
const movementNames = { "stock-in": "Stock in", "stock-out": "Stock out", adjustment: "Adjustment", damaged: "Damaged stock", expired: "Expired stock", sale: "Sale", receipt: "Purchase receipt" };

function exportCsv(name: string, rows: (string | number)[][]) {
  const cell = (value: string | number) => {
    if (typeof value === "number") return String(value);
    const safe = /^[\t\r\n ]*[=+@-]/.test(value) ? `'${value}` : value;
    return `"${safe.replaceAll('"', '""')}"`;
  };
  const file = new Blob([rows.map((row) => row.map(cell).join(",")).join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(file);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `stockvia-sample-${name}.csv`;
  anchor.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function DetailsTable({ cols, rows, empty }: { cols: string[]; rows: { key: string; cells: ReactNode[] }[]; empty: string }) {
  if (!rows.length) return <Empty title={empty} />;
  return <Table columns={cols}>
    {rows.map(({ key, cells }) => <tr key={key}>{cells.map((cell, index) => index === 0 ? <th scope="row" key={index}>{cell}</th> : <td key={index}>{cell}</td>)}</tr>)}
  </Table>;
}

function Values({ data }: { data: { label: string; value: string; detail?: string }[] }) {
  const { t } = useLanguage();
  return <div className="rp-report-values">{data.map(({ label, value, detail }) => <div key={label} className="rp-panel"><h2>{t(label)}</h2><strong>{value}</strong>{detail && <p>{t(detail)}</p>}</div>)}</div>;
}

export function Reports({ state, role, tab, go }: ScreenProps) {
  const { money, number, dayLabel, percent } = useSampleFormat();
  const { t } = useLanguage();
  const selected = reportTabs.some(({ id }) => id === tab) ? tab : "sales";
  const [days, setDays] = useState(30);
  const start = shiftDate(DEMO_TODAY, 1 - days);
  const overview = useMemo(() => salesSummary(state, days), [state, days]);
  const inventory = useMemo(() => inventoryRows(state).filter(({ product }) => product.active), [state]);
  const inventoryValue = inventory.reduce((sum, item) => sum + item.value, 0);
  const productName = (id: string) => state.products.find((product) => product.id === id)?.name ?? id;
  const stockChanges = state.movements.filter(({ date }) => date >= start && date <= DEMO_TODAY);
  const losses = stockChanges.filter(({ type }) => type === "damaged" || type === "expired");
  const orders = state.orders.filter(({ createdOn }) => createdOn >= start && createdOn <= DEMO_TODAY);
  const received = orders.filter(({ status }) => status === "Received");
  const supplierRows = state.suppliers.map((supplier) => {
    const matching = orders.filter(({ supplierId, status }) => supplierId === supplier.id && status !== "Cancelled");
    return { supplier, count: matching.length, received: matching.filter(({ status }) => status === "Received").length, value: matching.reduce((sum, order) => sum + orderTotals(order).total, 0) };
  }).filter(({ count }) => count > 0);
  const recommendationEvents = state.recommendationHistory.filter(({ date }) => date >= start && date <= DEMO_TODAY);
  const benchmark = sampleShop.quoteBenchmark;
  const benchmarkQuotes = selected === "purchasing" ? compareQuotes(state, benchmark.productId, benchmark.quantity) : [];
  const quickest = Math.min(...benchmarkQuotes.filter((quote) => quote.quantity === benchmark.quantity).map(({ quote }) => quote.leadTime));
  const comparable = benchmarkQuotes.filter(({ quantity, quote }) => quantity === benchmark.quantity && quote.leadTime === quickest);
  const estimatedSavings = comparable.length > 1 ? Math.max(...comparable.map((quote) => quote.total)) - Math.min(...comparable.map((quote) => quote.total)) : null;

  function download() {
    if (selected === "inventory") exportCsv("inventory", [["Product", "SKU", "Available", "Unit", "Status", "Available value MYR", "Expiring units"], ...inventory.map(({ product, stock, status, value, expiring }) => [product.name, product.sku, stock, product.unit, status, value, expiring])]);
    else if (selected === "purchasing") exportCsv("purchasing", [["Supplier", "Orders", "Received", "Open and received order value MYR"], ...supplierRows.map(({ supplier, count, received, value }) => [supplier.name, count, received, value])]);
    else if (selected === "recommendations") exportCsv("recommendations", [["Date", "Product", "Action", "Notes"], ...recommendationEvents.map((event) => [event.date, productName(event.productId), event.action, event.note])]);
    else if (selected === "optimization") exportCsv("stock-optimization", [["Date", "Product", "Reason", "Units", "Basis"], ...losses.map((item) => [item.date, productName(item.productId), item.type, Math.abs(item.quantity), "sample-record"])]);
    else exportCsv("sales", [["Product", "SKU", "Units", "Revenue MYR"], ...overview.bestSellers.map(({ product, quantity, revenue }) => [product.name, product.sku, quantity, revenue])]);
  }

  if (role !== "owner") return <Empty title={t("Reports are available in owner view")} />;
  return <>
    <PageHead title={t("Reports")} description={t("Review sales, inventory and purchasing performance from the demo records.")}
      action={<button type="button" className="rp-btn rp-outline" onClick={download}><Glyph name="download" /> {" " + t("Export CSV")}</button>} />
    <div className="rp-management-toolbar">
      <Tabs items={reportTabs} value={selected ?? "sales"} onChange={(id) => go(`reports/${id}`)} />
      <label className="rp-range"><Glyph name="calendar" size={15} /><span className="rp-sr-only">{t("Report period")}</span><select value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={1}>{t("Today")}</option><option value={7}>{t("Last 7 days")}</option><option value={30}>{t("Last 30 days")}</option><option value={56}>{t("Last 56 days")}</option></select></label>
    </div>
    {selected === "sales" && <>
      <Values data={[{ label: "Revenue", value: money(overview.revenue), detail: t("{0} transactions", [number.format(overview.transactions)]) }, { label: "Recorded cost of goods", value: money(overview.cost) }, { label: "Gross profit", value: money(overview.profit), detail: overview.revenue ? t("{0} gross margin", [percent.format(overview.profit / overview.revenue)]) : "Gross margin unavailable" }, { label: "Average order", value: money(overview.averageOrder) }]} />
      <div className="rp-grid-2">
        <SalesPerformance state={state} fixedDays={days} />
        <Panel title={t("Revenue by category")} description={`${dayLabel(start)} – ${dayLabel(DEMO_TODAY)}`}>
          <CategoryRevenue data={overview.categories} money={money} />
        </Panel>
      </div>
      <Panel title={t("Product performance")} description={t("Ranked by recorded quantity")}>
        <DetailsTable cols={["Product", "SKU", "Quantity", "Revenue"]} empty={t("There are no sales in this period")}
          rows={overview.bestSellers.map(({ product, quantity, revenue }) => ({ key: product.id, cells: [product.name, product.sku, `${number.format(quantity)} ${product.unit}`, money(revenue)] }))} />
      </Panel>
    </>}
    {selected === "inventory" && <>
      <Values data={[{ label: "Available stock value", value: money(inventoryValue), detail: "At current unit cost" }, { label: "Stock risks", value: String(inventory.filter(({ status }) => status !== "In stock").length), detail: "Low, out of stock or overstocked" }, { label: "Write-off records", value: String(losses.length), detail: "Expired and damaged in this period" }, { label: "Turnover estimate", value: inventoryValue ? `${number.format(overview.cost / inventoryValue)}×` : "—", detail: "Period cost of goods ÷ current stock value" }]} />
      <Panel title={t("Stock health")} description={t("Current inventory across active products")}>
        <DetailsTable cols={["Product", "Available", "Inventory value", "Expiring within 7 days", "Status"]} empty={t("No active products")}
          rows={inventory.map(({ product, stock, value, expiring, status }) => ({ key: product.id, cells: [product.name, `${number.format(stock)} ${product.unit}`, money(value), number.format(expiring), <Tag tone={status === "In stock" ? "green" : status === "Out of stock" ? "red" : "amber"}>{status}</Tag>] }))} />
      </Panel>
      <Panel title={t("Expired and damaged stock")} description={t("Recorded write-offs in the selected period")}>
        <DetailsTable cols={["Product", "Date", "Reason", "Units"]} empty={t("No write-offs recorded in this period")}
          rows={losses.map((movement) => ({ key: movement.id, cells: [productName(movement.productId), dayLabel(movement.date), t(movementNames[movement.type]), number.format(Math.abs(movement.quantity))] }))} />
      </Panel>
    </>}
    {selected === "purchasing" && <>
      <Values data={[{ label: "Orders created", value: String(orders.length) }, { label: "Fully received", value: String(received.length) }, { label: "Received order cost", value: money(received.reduce((sum, order) => sum + orderTotals(order).total, 0)) }, { label: "Illustrative savings", value: estimatedSavings === null ? "—" : money(estimatedSavings), detail: t("{0} units of {1}, same delivery window", [number.format(benchmark.quantity), productName(benchmark.productId)]) }]} />
      <Panel title={t("Supplier activity")} description={t("Orders created during the selected period")}>
        <DetailsTable cols={["Supplier", "Non-cancelled orders", "Fully received", "Order value"]} empty={t("No supplier activity in this period")}
          rows={supplierRows.map(({ supplier, count, received, value }) => ({ key: supplier.id, cells: [supplier.name, count, received, money(value)] }))} />
      </Panel>
    </>}
    {selected === "optimization" && <Panel title={t("Recorded stock outcomes")} description={t("This sample report uses recorded stock movements. Financial impact scenarios stay in the simulator.")} action={<Tag>{t("Sample records")}</Tag>}>
      <DetailsTable cols={["Product", "Date", "Reason", "Units"]} empty={t("No write-offs recorded in this period")}
        rows={losses.map((item) => ({ key: item.id, cells: [productName(item.productId), dayLabel(item.date), t(movementNames[item.type]), number.format(Math.abs(item.quantity))] }))} />
    </Panel>}
    {selected === "recommendations" && <Panel title={t("Recommendation history")} description={t("Owner decisions on simulated replenishment suggestions")}>
      <DetailsTable cols={["Product", "Date", "Action", "Notes"]} empty={t("No recommendation decisions in this period")}
        rows={recommendationEvents.map((event, index) => ({ key: `${event.productId}-${index}`, cells: [productName(event.productId), dayLabel(event.date), <Tag tone={event.action === "Draft created" ? "green" : "neutral"}>{event.action}</Tag>, event.note || "—"] }))} />
    </Panel>}
  </>;
}

const newUser: Omit<User, "id"> = { name: "", email: "", role: "Staff", active: true };

export function Settings({ state, role, tab, go, commit }: ScreenProps) {
  const { dayLabel } = useSampleFormat();
  const { t } = useLanguage();
  const [user, setUser] = useState<User | "new" | null>(null);
  const [resetOpen, setResetOpen] = useState(false);
  const formUser = user && user !== "new" ? user : newUser;
  if (role !== "owner") return <Empty title={t("Settings are available in owner view")} />;

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const input = { id: user && user !== "new" ? user.id : undefined, name: String(data.get("name")), email: String(data.get("email")), role: data.get("role") === "Owner" ? "Owner" as const : "Staff" as const, active: data.get("active") === "on" };
    if (commit((current) => saveUser(current, input), user === "new" ? "Demo user added" : "Demo user updated")) setUser(null);
  }

  return <>
    <PageHead title={t("Settings")} description={t("Manage the demo workspace and preview access for your team.")} />
    <Tabs items={[{ id: "workspace", label: "Workspace" }, { id: "integrations", label: "Integrations" }, { id: "notifications", label: "Notification preferences" }, { id: "users", label: "Users & permissions" }, { id: "automation", label: "Agent authorization" }]}
      value={tab === "users" || tab === "integrations" || tab === "automation" || tab === "notifications" ? tab : "workspace"} onChange={(id) => go(`settings/${id}`)} />
    {(tab === undefined || tab === "workspace") && <Panel title={t("Language preferences")}><LanguageSelect /></Panel>}
    {tab === "notifications" && <NotificationPreferences />}
    {tab === "integrations" && <Panel title={t("Sample integrations")} description={t("Production workspace connectors provide their own access, health and sync history.")}>
      <dl className="rp-definition">{["External POS", "Business database", "Supplier communication", "Supplier payments", "Logistics"].map((label) => <div key={label}><dt>{t(label)}</dt><dd><Tag>{t("Not configured")}</Tag></dd></div>)}</dl>
    </Panel>}
    {tab === "automation" && <Panel title={t("Agent authorization")} description={t("Sample purchasing supports local draft preparation and approval rehearsal.")}>
      <dl className="rp-definition"><div><dt>{t("Supplier communication")}</dt><dd>{t("Copy a reviewed draft")}</dd></div><div><dt>{t("Ordering, payment & shipping")}</dt><dd>{t("Execution unavailable in sample")}</dd></div></dl>
    </Panel>}
    {tab === "users" ? <>
      <Panel title={t("Team members")} description={t("Demo users and their workspace roles")}
        action={<button className="rp-btn rp-primary" type="button" onClick={() => setUser("new")}><Glyph name="plus" /> {" " + t("Add user")}</button>}>
        <DetailsTable cols={["Name", "Email", "Role", "Status", "Actions"]} empty={t("No demo users")}
          rows={state.users.map((item) => ({ key: item.id, cells: [item.name, item.email, t(item.role), <Tag tone={item.active ? "green" : "neutral"}>{item.active ? t("Active") : t("Inactive")}</Tag>, <button className="rp-btn rp-outline" type="button" onClick={() => setUser(item)}>{t("Edit")}<span className="rp-sr-only"> {item.name}</span></button>] }))} />
      </Panel>
      <Panel title={t("Access by role")} description={t("The header selector previews these permissions for the hackathon demo.")}>
        <DetailsTable cols={["Permission", "Owner", "Staff"]} empty={t("No permissions")} rows={[
          { key: "retail", cells: [t("Sales history, product lookup and stock operations"), t("Allowed"), t("Allowed")] },
          { key: "receipt", cells: [t("Record actual purchase receipts"), t("Allowed"), t("Allowed")] },
          { key: "cost", cells: [t("Unit costs, supplier quotes and profit"), t("Allowed"), t("Restricted")] },
          { key: "buy", cells: [t("Draft and confirm purchase orders"), t("Allowed"), t("Restricted")] },
          { key: "team", cells: [t("Manage roles and demo accounts"), t("Allowed"), t("Restricted")] },
        ]} />
      </Panel>
    </> : tab !== "integrations" && tab !== "automation" && tab !== "notifications" && <>
      <div className="rp-grid-2">
        <Panel title={sampleShop.name} description={t("Workspace information")}>
          <dl className="rp-definition"><div><dt>{t("Business type")}</dt><dd>{sampleShop.businessType}</dd></div><div><dt>{t("Currency")}</dt><dd>{sampleShop.currencyLabel}</dd></div><div><dt>{t("Business date")}</dt><dd>{dayLabel(DEMO_TODAY)}</dd></div></dl>
        </Panel>
        <Panel title={t("Data source")} description={t("How this workspace generates and stores results")}>
          <dl className="rp-definition"><div><dt>{t("Operational records")}</dt><dd><Tag tone="blue">{t("Sample data")}</Tag></dd></div><div><dt>{t("Forecasts & recommendations")}</dt><dd><Tag>{t("Calculated from sample records")}</Tag></dd></div><div><dt>{t("Storage")}</dt><dd>{t("Current page session")}</dd></div><div><dt>{t("Backend connection")}</dt><dd>{t("Sample runs in memory")}</dd></div></dl>
        </Panel>
      </div>
      <Panel title={t("Reset demo")} description={t("Restore the original sample products, transactions and orders in this browser.")}
        action={<button type="button" className="rp-btn rp-danger" onClick={() => setResetOpen(true)}>{t("Reset demo data")}</button>}>
        <p className="rp-muted">{t("Reset removes the changes you made during this demonstration.")}</p>
      </Panel>
    </>}
    {user && <Modal title={user === "new" ? t("Add demo user") : t("Edit demo user")} description={t("Changes update the local team list.")} onClose={() => setUser(null)}>
      <form onSubmit={submit} autoComplete="off">
        <div className="rp-fields">
          <label className="rp-field"><span>{t("Name")}</span><input name="name" required maxLength={80} defaultValue={formUser.name} /></label>
          <label className="rp-field"><span>{t("Email")}</span><input name="email" type="email" required maxLength={120} defaultValue={formUser.email} /></label>
          <label className="rp-field"><span>{t("Role")}</span><select name="role" defaultValue={formUser.role}><option value="Owner">{t("Owner")}</option><option value="Staff">{t("Staff")}</option></select></label>
          <label className="rp-check"><input type="checkbox" name="active" defaultChecked={formUser.active} /> {" " + t("Active account")}</label>
        </div>
        <div className="rp-actions"><button className="rp-btn rp-outline" type="button" onClick={() => setUser(null)}>{t("Cancel")}</button><button className="rp-btn rp-primary" type="submit">{t("Save user")}</button></div>
      </form>
    </Modal>}
    {resetOpen && <Modal title={t("Reset demo data?")} description={t("This will clear your local edits and restore the sample records.")} onClose={() => setResetOpen(false)}>
      <div className="rp-actions"><button className="rp-btn rp-outline" type="button" onClick={() => setResetOpen(false)}>{t("Keep changes")}</button><button className="rp-btn rp-danger" type="button" onClick={() => { if (commit(createDemoState, "Demo data reset")) setResetOpen(false); }}>{t("Reset demo data")}</button></div>
    </Modal>}
  </>;
}
