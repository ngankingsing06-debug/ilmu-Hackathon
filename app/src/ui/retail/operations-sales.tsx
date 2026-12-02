import { useLanguage, useSampleFormat } from "./i18n";
import { useState } from "react";
import type { FormEvent } from "react";
import type { Product, Sale } from "../../retail/development/model";
import { DEMO_TODAY, importSalesCsv, shiftDate } from "../../retail/development/model";
import { roundMoney } from "../../retail/development/retail-types";
import { Empty, FilePicker, Modal, PageHead, Panel, Tabs, Tag } from "./view";
import { ConnectionNotice, salesTabs } from "./integration";
import { InsightLinks } from "./workflow";
import type { ScreenProps } from "./view";
import { matchesProduct, Pager, ProductName, Receipt, SearchField, Table } from "./operations-shared";

const pageSize = 12;

function SalesImport({ commit, state, onClose }: Pick<ScreenProps, "commit" | "state"> & { onClose: () => void }) {
  const { t } = useLanguage();
  const [contents, setContents] = useState("");
  const [issue, setIssue] = useState("");
  const [loading, setLoading] = useState(false);
  const head = "transaction_id,date,sku,quantity,unit_price,discount";
  const sample = state.products.find((product) => product.active);
  const preview = sample ? `${head}\nIMPORT-EXAMPLE,${DEMO_TODAY},${sample.sku},1,${sample.price.toFixed(2)},0` : head;

  async function readFile(file: File | undefined) {
    setIssue("");
    if (!file) return;
    setContents("");
    if (!file.name.toLowerCase().endsWith(".csv")) { setIssue("Choose a .csv export."); return; }
    if (file.size > 2_000_000) { setIssue("Choose a CSV smaller than 2 MB, or split it into several files."); return; }
    setLoading(true);
    try { setContents(await file.text()); }
    catch { setIssue("The file could not be read. Choose it again or paste its contents."); }
    finally { setLoading(false); }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!contents.trim()) return;
    if (commit((current) => importSalesCsv(current, contents, "history-only"), "Sales records imported.")) onClose();
  }

  return <Modal title={t("Import sales CSV")} description={t("Use the column names shown below. Repeat a transaction ID for every line in the same receipt. Discount is optional.")} onClose={onClose}>
    <form onSubmit={submit} className="rp-stack" autoComplete="off">
      <div className="rp-op-info"><p>{t("Imported receipts support analysis. The business database remains the stock source.")}</p><pre>{preview}</pre></div>
      <FilePicker label={t("CSV file")} name="sales-file" accept=".csv,text/csv" disabled={loading} onSelect={(file) => { void readFile(file); }} />
      <label className="rp-field">{t("Or paste CSV text")}<textarea name="sales-data" rows={7} spellCheck={false} value={contents} required disabled={loading} maxLength={2_000_000} onChange={(event) => { setContents(event.target.value); setIssue(""); }} /></label>
      {issue && <p className="rp-op-error" role="alert">{t(issue)}</p>}
      <div className="rp-actions rp-op-form-actions"><button type="button" className="rp-btn rp-outline" onClick={onClose}>{t("Cancel")}</button><button className="rp-btn rp-primary" type="submit" disabled={loading}>{loading ? t("Reading CSV…") : t("Import sales")}</button></div>
    </form>
  </Modal>;
}


const salesPeriods = [{ id: "today", name: "Today", days: 0 }, { id: "week", name: "Last 7 days", days: 6 }, { id: "month", name: "Last 30 days", days: 29 }, { id: "all", name: "All dates", days: Infinity }];

export function Sales({ state, role, commit, go, tab }: ScreenProps) {
  const { money, displayQty, displayDate } = useSampleFormat();
  const { t } = useLanguage();
  const [query, setQuery] = useState("");
  const [period, setPeriod] = useState("month");
  const [sort, setSort] = useState("revenue");
  const [page, setPage] = useState(0);
  const [receipt, setReceipt] = useState<Sale | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const view = salesTabs.find((item) => item.id === tab)?.id ?? "transactions";
  const days = salesPeriods.find((range) => range.id === period)?.days ?? Infinity;
  const start = Number.isFinite(days) ? shiftDate(DEMO_TODAY, -days) : "";
  const products = new Map(state.products.map((product) => [product.id, product]));
  const periodSales = state.sales.filter((sale) => sale.date >= start && sale.date <= DEMO_TODAY);
  const normalized = query.trim().toLowerCase();
  const transactions = periodSales.filter((sale) => sale.id.toLowerCase().includes(normalized) || sale.lines.some((line) => {
    const product = products.get(line.productId);
    return product && matchesProduct(product, query);
  })).sort((left, right) => right.date.localeCompare(left.date) || right.id.localeCompare(left.id, "en", { numeric: true }));
  const net = periodSales.reduce((sum, sale) => sum + sale.total, 0);
  const discounts = periodSales.reduce((sum, sale) => sum + sale.discount, 0);
  const grouped = new Map<string, { name: string; quantity: number; revenue: number; product?: Product }>();

  if (view !== "transactions") {
    for (const product of state.products) {
      const id = view === "products" ? product.id : product.category;
      if (product.active && !grouped.has(id)) grouped.set(id, { name: view === "products" ? product.name : product.category, quantity: 0, revenue: 0, product: view === "products" ? product : undefined });
    }
    for (const sale of periodSales) {
      const subtotal = sale.total + sale.discount;
      const ratio = subtotal > 0 ? sale.total / subtotal : 0;
      for (const line of sale.lines) {
        const product = products.get(line.productId);
        const name = view === "products" ? product?.name ?? line.productId : product?.category ?? "Uncategorized";
        const id = view === "products" ? line.productId : name;
        const row = grouped.get(id) ?? { name, quantity: 0, revenue: 0, product: view === "products" ? product : undefined };
        row.quantity += line.quantity;
        row.revenue += roundMoney(line.quantity * line.unitPrice) * ratio;
        grouped.set(id, row);
      }
    }
  }
  const aggregate = [...grouped.values()].filter((row) => row.name.toLowerCase().includes(normalized) || (row.product && matchesProduct(row.product, query)))
    .sort((left, right) => (sort === "slow" ? left.quantity - right.quantity : sort === "popular" ? right.quantity - left.quantity : right.revenue - left.revenue) || left.name.localeCompare(right.name));
  const count = view === "transactions" ? transactions.length : aggregate.length;
  const shownPage = Math.min(page, Math.max(0, Math.ceil(count / pageSize) - 1));

  return <div className="rp-stack">
    <PageHead title={t("Sales")} description={t("Review sales records, product performance and external POS connections.")} action={<div className="rp-actions">
      {role === "owner" && <button className="rp-btn rp-outline" type="button" onClick={() => setImportOpen(true)}>{t("Import sales")}</button>}
    </div>} />
    <dl className="rp-op-stats">
      <div><dt>{t("Net sales")}</dt><dd>{money(net)}</dd></div>
      <div><dt>{t("Transactions")}</dt><dd>{periodSales.length}</dd></div>
      <div><dt>{t("Average receipt")}</dt><dd>{money(periodSales.length ? net / periodSales.length : 0)}</dd></div>
      <div><dt>{t("Discounts")}</dt><dd>{money(discounts)}</dd></div>
    </dl>
    <div className="rp-viewbar"><Tabs items={salesTabs} value={view} onChange={(id) => { setPage(0); setQuery(""); go(id === "transactions" ? "sales" : `sales/${id}`); }} />
    {role === "owner" && <InsightLinks items={[{ href: "#insights/forecast", label: "Demand forecast" }, { href: "#insights/basket", label: "Market basket", icon: "link" }]} />}</div>
    {view === "integration" ? <><ConnectionNotice sample /><Panel title={t("External connections")}><Empty title={t("POS and business database unavailable in the sample")} description={t("Connect a business workspace to see synchronization status, imports and product mapping.")} /></Panel></> : <Panel>
      <div className="rp-toolbar">
        <SearchField name="sales-search" value={query} onChange={(value) => { setQuery(value); setPage(0); }} placeholder={view === "transactions" ? t("Search receipt numbers or products…") : t("Search {0}…", [view])} />
        <select name="sales-period" aria-label={t("Sales period")} value={period} onChange={(event) => { setPeriod(event.target.value); setPage(0); }}>{salesPeriods.map((entry) => <option value={entry.id} key={entry.id}>{t(entry.name)}</option>)}</select>
        {view !== "transactions" && <select name="sales-sort" aria-label={t("Sort sales")} value={sort} onChange={(event) => { setSort(event.target.value); setPage(0); }}><option value="revenue">{t("Highest sales")}</option><option value="popular">{t("Best selling")}</option><option value="slow">{t("Slow moving")}</option></select>}
      </div>
      {count === 0 ? <Empty title={t("No matching sales")} description={t("Try a wider date range or a different search.")} /> : view === "transactions" ?
        <Table label={t("Sales transactions")} columns={["Receipt", "Date", "Items", "Source", "Discount", "Total", "Action"]}>
          {transactions.slice(shownPage * pageSize, (shownPage + 1) * pageSize).map((sale) => <tr key={sale.id}>
            <td><strong translate="no">{sale.id}</strong></td><td>{displayDate(sale.date)}</td><td className="rp-op-number">{sale.lines.length}</td>
            <td><Tag tone={sale.channel === "POS" ? "green" : "blue"}>{sale.channel}</Tag></td>
            <td className="rp-op-number">{money(sale.discount)}</td><td className="rp-op-number">{money(sale.total)}</td>
            <td><button type="button" className="rp-op-link" aria-label={t("View receipt {0}", [sale.id])} onClick={() => setReceipt(sale)}>{t("View receipt")}</button></td>
          </tr>)}
        </Table> : <Table label={t("Sales by {0}", [view === "products" ? "product" : "category"])} columns={[view === "products" ? "Product" : "Category", "Quantity sold", "Net sales"]}>
          {aggregate.slice(shownPage * pageSize, (shownPage + 1) * pageSize).map((row) => <tr key={row.product?.id ?? row.name}>
            <td>{row.product ? <ProductName product={row.product} detail={row.product.sku} /> : <strong>{row.name}</strong>}</td><td className="rp-op-number">{displayQty(row.quantity)} {row.product?.unit}</td><td className="rp-op-number">{money(row.revenue)}</td>
          </tr>)}
        </Table>}
      <Pager name={view === "transactions" ? "transactions" : view} total={count} page={shownPage} pageSize={pageSize} setPage={setPage} />
    </Panel>}
    {receipt && <Receipt sale={receipt} products={state.products} onClose={() => setReceipt(null)} />}
    {importOpen && <SalesImport commit={commit} state={state} onClose={() => setImportOpen(false)} />}
  </div>;
}
