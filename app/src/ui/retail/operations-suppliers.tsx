import { useLanguage, useSampleFormat } from "./i18n";
import { useState } from "react";
import type { FormEvent } from "react";
import type { Quote, Supplier } from "../../retail/development/model";
import { saveQuote, saveSupplier } from "../../retail/development/model";
import { Empty, Glyph, Modal, PageHead, Panel, Tabs, Tag } from "./view";
import type { ScreenProps } from "./view";
import { matchesProduct, Pager, ProductName, SearchField, Table } from "./operations-shared";

function SupplierEditor({ supplier, commit, onClose }: Pick<ScreenProps, "commit"> & { supplier?: Supplier; onClose: () => void }) {
  const { t } = useLanguage();
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const supplierDetails = {
      id: supplier?.id,
      name: String(form.get("name")).trim(),
      contact: String(form.get("contact")).trim(),
      email: String(form.get("email")).trim(),
      phone: String(form.get("phone")).trim(),
      active: form.get("status") === "active",
    };
    if (commit((current) => saveSupplier(current, supplierDetails), supplier ? "Supplier updated." : "Supplier added.")) onClose();
  }

  return <Modal title={supplier ? t("Edit supplier") : t("Add supplier")} description={t("Keep purchasing contacts together so you can quote and reorder faster.")} onClose={onClose}>
    <form onSubmit={submit} className="rp-stack" autoComplete="off">
      <div className="rp-fields">
        <label className="rp-field rp-op-wide">{t("Supplier name")}<input name="name" required maxLength={80} defaultValue={supplier?.name} /></label>
        <label className="rp-field">{t("Contact person")}<input name="contact" maxLength={80} defaultValue={supplier?.contact} /></label>
        <label className="rp-field">{t("Status")}<select name="status" defaultValue={supplier && !supplier.active ? "paused" : "active"}><option value="active">{t("Active")}</option><option value="paused">{t("Inactive")}</option></select></label>
        <label className="rp-field">{t("Email")}<input name="email" type="email" maxLength={90} spellCheck={false} defaultValue={supplier?.email} /></label>
        <label className="rp-field">{t("Phone")}<input name="phone" type="tel" maxLength={25} defaultValue={supplier?.phone} /></label>
      </div>
      <div className="rp-actions rp-op-form-actions"><button type="button" className="rp-btn rp-outline" onClick={onClose}>{t("Cancel")}</button><button type="submit" className="rp-btn rp-primary">{t("Save supplier")}</button></div>
    </form>
  </Modal>;
}

function QuoteEditor({ state, commit, quote, supplierId, onClose }: Pick<ScreenProps, "state" | "commit"> & {
  quote?: Quote; supplierId?: string; onClose: () => void;
}) {
  const { t } = useLanguage();
  const effectiveSupplier = quote?.supplierId ?? supplierId;
  const suppliers = state.suppliers.filter((supplier) => supplier.active || supplier.id === effectiveSupplier);
  const products = state.products.filter((product) => product.active || product.id === quote?.productId);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const details = {
      id: quote?.id,
      supplierId: String(form.get("supplier")),
      productId: String(form.get("product")),
      unitCost: Number(form.get("cost")),
      minimum: Number(form.get("minimum")),
      packSize: Number(form.get("pack")),
      deliveryFee: Number(form.get("delivery")),
      leadTime: Number(form.get("lead")),
      discount: Number(form.get("discount")),
    };
    if (commit((current) => saveQuote(current, details), quote ? "Quote updated. Previous prices were kept." : "Supplier quote added.")) onClose();
  }

  return <Modal title={quote ? t("Edit supplier quote") : t("Add supplier quote")} description={t("Enter terms provided by the supplier for this demo. Purchasing uses them to calculate the total cost.")} onClose={onClose}>
    {(!products.length || !suppliers.length) ? <Empty title={t("Add a product and an active supplier first")} /> :
      <form onSubmit={submit} className="rp-stack" autoComplete="off">
        <div className="rp-fields">
          <label className="rp-field">{t("Supplier")}<select name="supplier" required defaultValue={effectiveSupplier ?? ""}><option value="" disabled>{t("Select a supplier")}</option>{suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select></label>
          <label className="rp-field">{t("Product")}<select name="product" required defaultValue={quote?.productId ?? ""}><option value="" disabled>{t("Select a product")}</option>{products.map((product) => <option key={product.id} value={product.id}>{product.name} ({product.unit})</option>)}</select></label>
          <label className="rp-field">{t("Unit cost (RM)")}<input name="cost" type="number" min="0" step="0.01" inputMode="decimal" required defaultValue={quote?.unitCost} /></label>
          <label className="rp-field">{t("Delivery fee (RM)")}<input name="delivery" type="number" min="0" step="0.01" inputMode="decimal" required defaultValue={quote?.deliveryFee ?? 0} /></label>
          <label className="rp-field">{t("Minimum order quantity")}<input name="minimum" type="number" min="0.001" step="0.001" inputMode="decimal" required defaultValue={quote?.minimum ?? 1} /></label>
          <label className="rp-field">{t("Units per supplier pack")}<input name="pack" type="number" min="0.001" step="0.001" inputMode="decimal" required defaultValue={quote?.packSize ?? 1} /></label>
          <label className="rp-field">{t("Lead time (days)")}<input name="lead" type="number" min="0" step="1" inputMode="numeric" required defaultValue={quote?.leadTime ?? 1} /></label>
          <label className="rp-field">{t("Order discount (RM)")}<input name="discount" type="number" min="0" step="0.01" inputMode="decimal" required defaultValue={quote?.discount ?? 0} /></label>
        </div>
        <div className="rp-actions rp-op-form-actions"><button type="button" className="rp-btn rp-outline" onClick={onClose}>{t("Cancel")}</button><button type="submit" className="rp-btn rp-primary">{t("Save quote")}</button></div>
      </form>}
  </Modal>;
}

function QuotesTable({ quotes, state, showSupplier, onEdit }: {
  quotes: Quote[]; state: ScreenProps["state"]; showSupplier: boolean; onEdit: (quote: Quote) => void;
}) {
  const { money, displayQty } = useSampleFormat();
  const { t } = useLanguage();
  if (!quotes.length) return <Empty title={t("No quotes match")} description={t("Add a supplier quote or change the filters.")} />;
  const products = new Map(state.products.map((product) => [product.id, product]));
  const suppliers = new Map(state.suppliers.map((supplier) => [supplier.id, supplier]));
  const grouped = new Map<string, Quote[]>();
  for (const quote of quotes) {
    const group = grouped.get(quote.productId);
    if (group) group.push(quote);
    else grouped.set(quote.productId, [quote]);
  }

  return <Table label={t("Supplier quotes")} columns={["Product", ...(showSupplier ? ["Supplier"] : []), "Unit price", "Delivery", "Minimum / pack", "Lead time", "Discount", "Action"]}>
    {[...grouped.values()].flatMap((group) => group.map((quote, index) => {
      const product = products.get(quote.productId);
      const supplier = suppliers.get(quote.supplierId);
      return <tr key={quote.id}>
        {index === 0 && <td rowSpan={group.length}>{product ? <><ProductName product={product} />{showSupplier && <a className="rp-inline-link" href={`#purchasing/${product.id}`}>{t("Compare SKU offers")}</a>}</> : quote.productId}</td>}
        {showSupplier && <td>{supplier?.name ?? quote.supplierId}</td>}
        <td className="rp-op-number">{money(quote.unitCost)}</td><td className="rp-op-number">{quote.deliveryFee ? money(quote.deliveryFee) : t("Free")}</td>
        <td className="rp-op-number">{displayQty(quote.minimum)} / {displayQty(quote.packSize)}</td><td>{quote.leadTime} {quote.leadTime === 1 ? t("day") : t("days")}</td>
        <td className="rp-op-number">{quote.discount ? money(quote.discount) : "—"}</td>
        <td><button type="button" className="rp-op-link" aria-label={t("Edit quote for {0}{1}", [product?.name ?? quote.productId, showSupplier && supplier ? ` from ${supplier.name}` : ""])} onClick={() => onEdit(quote)}>{t("Edit quote")}</button></td>
      </tr>;
    }))}
  </Table>;
}

function SupplierProfile({ supplier, state, onClose, edit, editQuote }: {
  supplier: Supplier; state: ScreenProps["state"]; onClose: () => void; edit: () => void; editQuote: (quote?: Quote) => void;
}) {
  const { money, displayDate } = useSampleFormat();
  const { t } = useLanguage();
  const [tab, setTab] = useState("catalog");
  const tabs = [{ id: "catalog", label: "Product catalog" }, { id: "prices", label: "Price history" }, { id: "orders", label: "Purchase history" }, { id: "conversation", label: "Conversation" }];
  const quotes = state.quotes.filter((quote) => quote.supplierId === supplier.id);
  const orders = state.orders.filter((order) => order.supplierId === supplier.id).sort((left, right) => right.createdOn.localeCompare(left.createdOn));
  const prices = state.quoteHistory.filter((entry) => entry.supplierId === supplier.id).sort((left, right) => right.updatedOn.localeCompare(left.updatedOn));

  return <Modal title={supplier.name} description={t("Supplier profile")} onClose={onClose}>
    <div className="rp-op-supplier-profile">
      <dl className="rp-op-contact">
        <div><dt>{t("Contact person")}</dt><dd>{supplier.contact || "—"}</dd></div>
        <div><dt>{t("Email")}</dt><dd>{supplier.email || "—"}</dd></div>
        <div><dt>{t("Phone")}</dt><dd>{supplier.phone || "—"}</dd></div>
        <div><dt>{t("Status")}</dt><dd><Tag tone={supplier.active ? "green" : "neutral"}>{supplier.active ? t("Active") : t("Inactive")}</Tag></dd></div>
      </dl>
      <button type="button" className="rp-btn rp-outline" onClick={edit}>{t("Edit supplier")}</button>
    </div>
    <Tabs items={tabs} value={tab} onChange={setTab} />
    {tab === "catalog" && <><QuotesTable quotes={quotes} state={state} showSupplier={false} onEdit={editQuote} /><div className="rp-actions rp-op-form-actions"><button type="button" className="rp-btn rp-primary" onClick={() => editQuote()}>{t("Add quote")}</button></div></>}
    {tab === "prices" && (prices.length ? <Table label={t("Supplier price history")} columns={["Product", "Quoted date", "Unit price", "Delivery fee", "Discount"]}>
      {prices.map((entry, index) => <tr key={`${entry.id}-${entry.updatedOn}-${index}`}><td>{state.products.find((product) => product.id === entry.productId)?.name ?? entry.productId}</td><td>{displayDate(entry.updatedOn)}</td><td>{money(entry.unitCost)}</td><td>{money(entry.deliveryFee)}</td><td>{money(entry.discount)}</td></tr>)}
    </Table> : <Empty title={t("No previous prices")} description={t("When you edit a quote, the previous terms appear here.")} />)}
    {tab === "orders" && (orders.length ? <Table label={t("Supplier purchase history")} columns={["Order", "Created", "Expected", "Status", "Total"]}>
      {orders.map((order) => <tr key={order.id}><td translate="no">{order.id}</td><td>{displayDate(order.createdOn)}</td><td>{displayDate(order.expectedOn)}</td><td><Tag>{order.status}</Tag></td><td>{money(Math.max(0, order.lines.reduce((sum, line) => sum + line.quantity * line.unitCost, order.deliveryFee) - order.discount))}</td></tr>)}
    </Table> : <Empty title={t("No purchase orders")} description={t("Purchase orders for this supplier will appear here.")} />)}
    {tab === "conversation" && <Empty title={t("Supplier conversation unavailable in the sample")} description={t("Stockvia needs a connected messaging provider to show verified sends, replies and quote changes.")} />}
  </Modal>;
}

const supplierTabs = [{ id: "directory", label: "Supplier directory" }, { id: "catalog", label: "Quotes & catalog" }];
const pageSize = 12;

export function Suppliers(props: ScreenProps) {
  return <SupplierRegister key={props.tab ?? ""} {...props} />;
}

function SupplierRegister({ state, role, commit, go, tab }: ScreenProps) {
  const { t } = useLanguage();
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const [profile, setProfile] = useState<string | null>(() => state.suppliers.some((item) => item.id === tab) ? tab! : null);
  const [supplierEditor, setSupplierEditor] = useState<Supplier | "new" | null>(null);
  const [quoteEditor, setQuoteEditor] = useState<{ quote?: Quote; supplierId?: string } | null>(null);
  const view = tab === "catalog" ? "catalog" : "directory";
  const normalized = query.trim().toLowerCase();
  const suppliers = state.suppliers.filter((supplier) => [supplier.name, supplier.contact, supplier.email, supplier.phone].join(" ").toLowerCase().includes(normalized) && (
    !filter || view === "catalog" || supplier.active === (filter === "active")
  ));
  const products = new Map(state.products.map((product) => [product.id, product]));
  const supplierMap = new Map(state.suppliers.map((supplier) => [supplier.id, supplier]));
  const quotes = state.quotes.filter((quote) => {
    const product = products.get(quote.productId);
    return (!filter || view !== "catalog" || quote.supplierId === filter) && (
      supplierMap.get(quote.supplierId)?.name.toLowerCase().includes(normalized) || (product && matchesProduct(product, query))
    );
  }).sort((left, right) => left.productId.localeCompare(right.productId) || left.supplierId.localeCompare(right.supplierId));
  const count = view === "catalog" ? quotes.length : suppliers.length;
  const shownPage = Math.min(page, Math.max(0, Math.ceil(count / pageSize) - 1));
  const offset = shownPage * pageSize;
  const selected = profile ? supplierMap.get(profile) : undefined;

  if (role !== "owner") return <Panel><Empty title={t("Supplier details are restricted")} description={t("An owner can access supplier contacts, quotes, and purchase costs.")} /></Panel>;

  return <div className="rp-stack">
    <PageHead title={t("Suppliers")} description={t("Keep track of who supplies each product, their prices, and their delivery terms.")} action={view === "catalog" ?
      <button type="button" className="rp-btn rp-primary" onClick={() => setQuoteEditor({})}><Glyph name="plus" size={18} /> {" " + t("Add quote")}</button> :
      <button type="button" className="rp-btn rp-primary" onClick={() => setSupplierEditor("new")}><Glyph name="plus" size={18} /> {" " + t("Add supplier")}</button>} />
    <dl className="rp-op-stats">
      <div><dt>{t("Active suppliers")}</dt><dd>{state.suppliers.filter((supplier) => supplier.active).length}</dd></div>
      <div><dt>{t("Catalog quotes")}</dt><dd>{state.quotes.length}</dd></div>
      <div><dt>{t("Products with quotes")}</dt><dd>{new Set(state.quotes.map((quote) => quote.productId)).size}</dd></div>
    </dl>
    <Tabs items={supplierTabs} value={view} onChange={(id) => { setPage(0); setFilter(""); setQuery(""); go(id === "catalog" ? "suppliers/catalog" : "suppliers"); }} />
    <Panel>
      <div className="rp-toolbar">
        <SearchField name="supplier-search" value={query} onChange={(value) => { setQuery(value); setPage(0); }} placeholder={view === "catalog" ? t("Search products or suppliers…") : t("Search suppliers or contacts…")} />
        {view === "directory" ? <select name="supplier-status" aria-label={t("Supplier status")} value={filter} onChange={(event) => { setFilter(event.target.value); setPage(0); }}><option value="">{t("All statuses")}</option><option value="active">{t("Active suppliers")}</option><option value="inactive">{t("Inactive suppliers")}</option></select> : <select name="catalog-supplier" aria-label={t("Supplier")} value={filter} onChange={(event) => { setFilter(event.target.value); setPage(0); }}><option value="">{t("All suppliers")}</option>{state.suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}</select>}
      </div>
      {view === "catalog" ? <QuotesTable quotes={quotes.slice(offset, offset + pageSize)} state={state} showSupplier onEdit={(quote) => setQuoteEditor({ quote })} /> : count ? <Table label={t("Supplier directory")} columns={["Supplier", "Contact", "Quotes", "Status", "Actions"]}>
        {suppliers.slice(offset, offset + pageSize).map((supplier) => <tr key={supplier.id}>
          <td><span className="rp-op-supplier-name"><span className="rp-op-thumb" aria-hidden="true"><Glyph name="truck" size={17} /></span><strong>{supplier.name}</strong></span></td>
          <td><span className="rp-op-value-stack">{supplier.contact || "—"}{supplier.email && <small>{supplier.email}</small>}</span></td>
          <td className="rp-op-number">{state.quotes.filter((quote) => quote.supplierId === supplier.id).length}</td>
          <td><Tag tone={supplier.active ? "green" : "neutral"}>{supplier.active ? t("Active") : t("Inactive")}</Tag></td>
          <td><div className="rp-actions rp-op-row-actions"><button type="button" className="rp-op-link" aria-label={t("View {0} profile", [supplier.name])} onClick={() => setProfile(supplier.id)}>{t("View profile")}</button><button type="button" className="rp-op-link" aria-label={t("Edit {0}", [supplier.name])} onClick={() => setSupplierEditor(supplier)}>{t("Edit")}</button></div></td>
        </tr>)}
      </Table> : <Empty title={t("No suppliers match")} description={t("Try a different search or add a supplier profile.")} />}
      <Pager name={view === "catalog" ? "quotes" : "suppliers"} total={count} page={shownPage} pageSize={pageSize} setPage={setPage} />
    </Panel>
    {selected && !supplierEditor && !quoteEditor && <SupplierProfile supplier={selected} state={state} onClose={() => { setProfile(null); if (tab === selected.id) go("suppliers"); }} edit={() => setSupplierEditor(selected)} editQuote={(quote) => setQuoteEditor({ quote, supplierId: selected.id })} />}
    {supplierEditor && <SupplierEditor supplier={supplierEditor === "new" ? undefined : supplierEditor} commit={commit} onClose={() => setSupplierEditor(null)} />}
    {quoteEditor && <QuoteEditor state={state} commit={commit} onClose={() => setQuoteEditor(null)} {...quoteEditor} />}
  </div>;
}
