import { useLanguage, useSampleFormat } from "./i18n";
import { useMemo, useState } from "react";
import type { FormEvent } from "react";
import type { Product, StockMovementType } from "../../retail/development/model";
import { adjustStock, archiveProduct, DEMO_TODAY, inventoryRows, saveProduct, shiftDate, stockOf, UNITS } from "../../retail/development/model";
import { sampleStockActions } from "../../retail/development/stock-actions";
import { Empty, Glyph, Modal, PageHead, Panel, Tag } from "./view";
import { CatalogGallery, CatalogViewControl, type CatalogView } from "./catalog";
import { ProductIdentity, ProductImageField, ProductThumb } from "./product-identity";
import { inventoryDecisionLinks, InventoryNavigation } from "./workflow";
import { optimizationHref } from "./navigation";
import type { ScreenProps } from "./view";
import { matchesProduct, Pager, ProductName, quantityStep, SearchField, StockTag, Table } from "./operations-shared";
import { InventoryActionBrief } from "./inventory-action-brief";

const stockStatuses = ["In stock", "Low stock", "Out of stock", "Overstock"];
const pageSize = 12;

function newProduct(data: FormData, product?: Product) {
  return {
    id: product?.id,
    name: String(data.get("name")).trim(),
    sku: String(data.get("sku")).trim(),
    barcode: String(data.get("barcode")).trim(),
    category: String(data.get("category")).trim(),
    brand: String(data.get("brand")).trim(),
    packaging: String(data.get("packaging")).trim() || undefined,
    familyId: product?.familyId,
    unit: String(data.get("unit")),
    price: Number(data.get("price")),
    cost: Number(data.get("cost")),
    minStock: Number(data.get("minStock")),
    maxStock: Number(data.get("maxStock")),
    image: String(data.get("image")).trim() || String(data.get("sample-image") ?? "") || undefined,
    active: data.get("status") === "active",
  };
}

function ProductEditor({ product, state, commit, onClose }: Pick<ScreenProps, "state" | "commit"> & { product?: Product; onClose: () => void }) {
  const { t } = useLanguage();
  const [uploading, setUploading] = useState(false);
  const categories = [...new Set(state.products.map(({ category }) => category))].sort();
  const suppliers = state.quotes.filter((quote) => quote.productId === product?.id).map((quote) => state.suppliers.find((supplier) => supplier.id === quote.supplierId)?.name).filter(Boolean);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (uploading) return;
    const next = newProduct(new FormData(event.currentTarget), product);
    if (commit((current) => saveProduct(current, next), product ? "Product updated." : "Product added. Add stock when it arrives.")) onClose();
  }

  return <Modal title={product ? t("Edit product") : t("Add product")} description={t("Set the catalog details used for stock, sales, and purchasing.")} onClose={onClose}>
    <form onSubmit={submit} autoComplete="off" className="rp-stack">
      <div className="rp-fields">
        <label className="rp-field rp-op-wide">{t("Product name")}<input name="name" maxLength={80} required defaultValue={product?.name} placeholder={t("e.g. All-purpose Flour…")} /></label>
        <label className="rp-field">{t("SKU")}<input name="sku" maxLength={30} spellCheck={false} required defaultValue={product?.sku} /></label>
        <label className="rp-field">{t("Barcode")}<input name="barcode" maxLength={40} inputMode="numeric" spellCheck={false} defaultValue={product?.barcode} /></label>
        <label className="rp-field">{t("Category")}<input name="category" maxLength={50} list="rp-product-categories" required defaultValue={product?.category} /></label>
        <datalist id="rp-product-categories">{categories.map((category) => <option key={category} value={category} />)}</datalist>
        <label className="rp-field">{t("Brand")}<input name="brand" maxLength={50} defaultValue={product?.brand} /></label>
        <label className="rp-field">{t("Selling price (RM)")}<input name="price" type="number" inputMode="decimal" min="0" step="0.01" required defaultValue={product?.price} /></label>
        <label className="rp-field">{t("Unit cost (RM)")}<input name="cost" type="number" inputMode="decimal" min="0" step="0.01" required defaultValue={product?.cost} /></label>
        <label className="rp-field">{t("Packaging size")}<input name="packaging" maxLength={60} defaultValue={product?.packaging} /></label>
        <label className="rp-field">{t("Unit of measure")}<select name="unit" defaultValue={product?.unit ?? "pack"}>{[...new Set([...UNITS, ...(product ? [product.unit] : [])])].map((unit) => <option key={unit} value={unit}>{UNITS.some((standardUnit) => standardUnit === unit) ? t(unit) : unit}</option>)}</select></label>
        <label className="rp-field">{t("Product status")}<select name="status" defaultValue={product && !product.active ? "archived" : "active"}><option value="active">{t("Active")}</option><option value="archived">{t("Archived")}</option></select></label>
        <label className="rp-field">{t("Minimum stock")}<input name="minStock" type="number" min="0" step="0.001" required defaultValue={product?.minStock ?? 10} /></label>
        <label className="rp-field">{t("Maximum stock")}<input name="maxStock" type="number" min="0" step="0.001" required defaultValue={product?.maxStock ?? 100} /></label>
        <ProductImageField current={product?.image} productName={product?.name} sample busyChange={setUploading} />
      </div>
      {product && <p className="rp-muted">{t("Supplied by") + " "}{suppliers.length ? [...new Set(suppliers)].join(", ") : t("no suppliers yet")}.</p>}
      <div className="rp-actions rp-op-form-actions"><button className="rp-btn rp-outline" type="button" onClick={onClose}>{t("Cancel")}</button><button className="rp-btn rp-primary" disabled={uploading}>{t("Save product")}</button></div>
    </form>
  </Modal>;
}

export function Products({ state, role, commit, tab }: ScreenProps) {
  const { money, displayQty } = useSampleFormat();
  const { t } = useLanguage();
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("");
  const [brand, setBrand] = useState("");
  const [layout, setLayout] = useState<CatalogView>("grid");
  const [status, setStatus] = useState("active");
  const [page, setPage] = useState(0);
  const [editing, setEditing] = useState<Product | "new" | null>(null);
  const [archiving, setArchiving] = useState<Product | null>(null);
  const owner = role === "owner";
  const selected = state.products.find((product) => product.id === tab);
  const categories = [...new Set(state.products.map((product) => product.category))].sort();
  const brands = [...new Set(state.products.map((product) => product.brand).filter(Boolean))].sort();
  const matches = state.products.filter((product) => matchesProduct(product, query) && (!category || product.category === category) && (!brand || product.brand === brand) && (status === "all" || product.active === (status === "active")));
  const grouped = new Map<string, { product: Product; count: number }>();
  for (const product of matches) {
    const key = JSON.stringify([product.familyId ?? product.id, product.brand, product.familyId ? product.name : ""]);
    const group = grouped.get(key);
    if (group) { group.count++; if (!group.product.image && product.image) group.product = product; }
    else grouped.set(key, { product, count: 1 });
  }
  const rows = [...grouped.values()];
  const shownPage = Math.min(page, Math.max(0, Math.ceil(rows.length / pageSize) - 1));
  const visible = rows.slice(shownPage * pageSize, (shownPage + 1) * pageSize);
  const variants = selected?.familyId ? state.products.filter((product) => product.familyId === selected.familyId && product.brand === selected.brand && product.name === selected.name) : [];

  if (selected) return <div className="rp-stack">
    <PageHead title={selected.name} description={`${selected.category} · ${selected.sku}`} action={<div className="rp-actions">
      <a className="rp-btn rp-outline" href="#products">{t("All products")}</a><a className="rp-btn rp-outline" href={`#inventory/sku:${encodeURIComponent(selected.sku)}`}>{t("View stock")}</a>
      {owner && <a className="rp-btn rp-outline" href={optimizationHref(selected.id)}>{t("Stock optimization")}</a>}
      {owner && <button className="rp-btn rp-primary" type="button" onClick={() => setEditing(selected)}>{t("Edit product")}</button>}
    </div>} />
    <Panel title={t("Product details")} action={<Tag tone={selected.active ? "green" : "neutral"}>{selected.active ? t("Active") : t("Archived")}</Tag>}>
      <div className="rp-product-detail">
        <ProductThumb name={selected.name} src={selected.image} large />
        <dl className="rp-op-contact">
          <div><dt>{t("Packaging")}</dt><dd>{selected.packaging ?? t("Not recorded")}</dd></div>
          <div><dt>{t("Barcode")}</dt><dd translate="no">{selected.barcode || "—"}</dd></div>
          <div><dt>{t("Selling price")}</dt><dd>{money(selected.price)}</dd></div>
          <div><dt>{t("Available stock")}</dt><dd>{displayQty(stockOf(state, selected.id))} {selected.unit}</dd></div>
          <div><dt>{t("Restock minimum")}</dt><dd>{displayQty(selected.minStock)} {selected.unit}</dd></div>
          {owner && <><div><dt>{t("Unit cost")}</dt><dd>{money(selected.cost)}</dd></div><div><dt>{t("Suppliers")}</dt><dd>{state.suppliers.filter((supplier) => state.quotes.some((quote) => quote.supplierId === supplier.id && quote.productId === selected.id)).map((supplier) => supplier.name).join(", ") || t("No supplier quotes")}</dd></div></>}
        </dl>
      </div>
    </Panel>
    {variants.length > 1 && <Panel title={t("Product variants")}><Table label={t("Product variants")} columns={["Packaging", "SKU", "Barcode", "Selling price", "Available"]}>
      {variants.map((product) => <tr key={product.id}><td><a href={`#products/${product.id}`}>{product.packaging ?? product.name}</a></td><td>{product.sku}</td><td>{product.barcode}</td><td>{money(product.price)}</td><td>{displayQty(stockOf(state, product.id))} {product.unit}</td></tr>)}
    </Table></Panel>}
    {owner && editing && <ProductEditor product={selected} state={state} commit={commit} onClose={() => setEditing(null)} />}
  </div>;

  return <div className="rp-stack">
    <PageHead title={t("Product catalog")} description={t("Browse product master records, packaging and prices.")} action={owner && <button className="rp-btn rp-primary" type="button" onClick={() => setEditing("new")}><Glyph name="plus" size={18} /> {" " + t("Add product")}</button>} />
    <Panel className="rp-catalog" title={t("Shop assortment")} description={t("{0} matching products or families", [rows.length])} action={<a className="rp-inline-link" href="/sample-products/credits.md" target="_blank" rel="noreferrer">{t("Photo credits")}</a>}>
      <div className="rp-catalog-search"><div className="rp-toolbar">
        <SearchField name="product-search" value={query} onChange={(value) => { setQuery(value); setPage(0); }} placeholder={t("Search products, SKUs, or barcodes…")} />
        <select name="product-category" aria-label={t("Product category")} value={category} onChange={(event) => { setCategory(event.target.value); setPage(0); }}><option value="">{t("All categories")}</option>{categories.map((name) => <option key={name}>{name}</option>)}</select>
        <select name="product-brand" aria-label={t("Brand")} value={brand} onChange={(event) => { setBrand(event.target.value); setPage(0); }}><option value="">{t("All brands")}</option>{brands.map((name) => <option key={name}>{name}</option>)}</select>
        <select name="product-status" aria-label={t("Product status")} value={status} onChange={(event) => { setStatus(event.target.value); setPage(0); }}><option value="active">{t("Active products")}</option><option value="archived">{t("Archived products")}</option><option value="all">{t("All statuses")}</option></select>
      </div><CatalogViewControl value={layout} change={setLayout} /></div>
      {layout === "grid" ? <CatalogGallery items={visible.map(({ product, count }) => ({ ...product, count, price: money(product.price) }))} /> : rows.length ? <Table label={t("Product catalog")} columns={["Product", "SKU / barcode", "Category", "Selling price", ...(owner ? ["Unit cost"] : []), "Available", "Status", "Actions"]}>
        {visible.map(({ product, count }) => <tr key={product.id}>
          <td><a className="rp-op-product-link" href={`#products/${product.id}`}><ProductName product={product} /></a></td>
          <td>{count > 1 ? t("{0} variants", [count]) : <span className="rp-op-value-stack" translate="no">{product.sku}{product.barcode && <small>{product.barcode}</small>}</span>}</td>
          <td>{product.category}</td>
          <td className="rp-op-number">{count > 1 ? t("See variants") : money(product.price)}</td>
          {owner && <td className="rp-op-number">{count > 1 ? t("See variants") : money(product.cost)}</td>}
          <td className="rp-op-number">{count > 1 ? t("See variants") : `${displayQty(stockOf(state, product.id))} ${product.unit}`}</td>
          <td><Tag tone={product.active ? "green" : "neutral"}>{product.active ? t("Active") : t("Archived")}</Tag></td>
          <td><div className="rp-actions rp-op-row-actions">{owner && count === 1 ? <>
            <button type="button" className="rp-op-link" onClick={() => setEditing(product)} aria-label={t("Edit {0}", [product.name])}>{t("Edit")}</button>
            {product.active && <button type="button" className="rp-op-link" onClick={() => setArchiving(product)} aria-label={t("Archive {0}", [product.name])}>{t("Archive")}</button>}
          </> : <a className="rp-op-link" href={`#products/${product.id}`}>{t("View details")}</a>}</div></td>
        </tr>)}
      </Table> : <Empty title={t("No matching products")} description={t("Change the search, category, or status to see more products.")} />}
      <Pager name="products" total={rows.length} page={shownPage} pageSize={pageSize} setPage={setPage} />
    </Panel>
    {editing && <ProductEditor product={editing === "new" ? undefined : editing} state={state} commit={commit} onClose={() => setEditing(null)} />}
    {archiving && <Modal title={t("Archive {0}?", [archiving.name])} description={t("The product will be hidden from checkout. Its sales and inventory history remain available.")} onClose={() => setArchiving(null)}>
      <div className="rp-actions rp-op-form-actions"><button className="rp-btn rp-outline" type="button" onClick={() => setArchiving(null)}>{t("Keep active")}</button><button className="rp-btn rp-danger" type="button" onClick={() => {
        if (commit((current) => archiveProduct(current, archiving.id), "Product archived.")) setArchiving(null);
      }}>{t("Archive product")}</button></div>
    </Modal>}
  </div>;
}

type MovementType = Parameters<typeof adjustStock>[1]["type"];
const movementLabels: Record<StockMovementType, string> = {
  "stock-in": "Stock in", "stock-out": "Stock out", adjustment: "Adjustment", damaged: "Damaged stock", expired: "Expired stock",
  sale: "Sale", receipt: "Purchase receipt",
};
const manualTypes: MovementType[] = ["stock-in", "stock-out", "adjustment", "damaged", "expired"];

function StockEditor({ state, commit, productId, batchId, startingType, onClose }: Pick<ScreenProps, "state" | "commit"> & {
  productId?: string; batchId?: string; startingType: MovementType; onClose: () => void;
}) {
  const { displayQty, displayDate } = useSampleFormat();
  const { t } = useLanguage();
  const [type, setType] = useState(startingType);
  const [id, setId] = useState(productId ?? state.products.find((product) => product.active)?.id ?? "");
  const [direction, setDirection] = useState("add");
  const product = state.products.find((entry) => entry.id === id);
  const choices = state.batches.filter((batch) => batch.productId === id && batch.quantity > 0 && (
    type === "expired" ? batch.expiry && batch.expiry < DEMO_TODAY : !batch.expiry || batch.expiry >= DEMO_TODAY
  ));
  const createsBatch = type === "stock-in" || (type === "adjustment" && direction === "add");
  const step = quantityStep(product?.unit);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const sign = type === "adjustment" && direction === "remove" ? -1 : 1;
    const payload = {
      productId: id,
      type,
      quantity: Number(data.get("quantity")) * sign,
      batchId: String(data.get("batch") ?? "") || undefined,
      expiry: String(data.get("expiry") ?? "") || undefined,
      code: String(data.get("code") ?? "").trim() || undefined,
      note: String(data.get("note") ?? "").trim(),
    };
    if (commit((current) => adjustStock(current, payload), "Stock movement recorded.")) onClose();
  }

  return <Modal title={t("Record stock movement")} description={t("Record a stock receipt, outgoing stock, or a count correction.")} onClose={onClose}>
    <form onSubmit={submit} autoComplete="off" className="rp-stack">
      <div className="rp-fields">
        <label className="rp-field rp-op-wide">{t("Product")}<select name="product" required value={id} onChange={(event) => setId(event.target.value)}><option value="" disabled>{t("Select a product")}</option>{state.products.filter((entry) => entry.active || entry.id === id).map((entry) => <option key={entry.id} value={entry.id}>{entry.name} · {entry.sku}</option>)}</select></label>
        <label className="rp-field">{t("Movement type")}<select name="movement" value={type} onChange={(event) => setType(event.target.value as MovementType)}>{manualTypes.map((key) => <option key={key} value={key}>{t(movementLabels[key])}</option>)}</select></label>
        <label className="rp-field">{t("Quantity") + " "}{product ? `(${product.unit})` : ""}<input key={`${id}-${type}`} name="quantity" type="number" inputMode="decimal" min={step} step={step} defaultValue={type === "expired" ? choices.find((batch) => batch.id === batchId)?.quantity : undefined} required /></label>
        {type === "adjustment" && <label className="rp-field rp-op-wide">{t("Adjustment direction")}<select name="direction" value={direction} onChange={(event) => setDirection(event.target.value)}><option value="add">{t("Increase stock")}</option><option value="remove">{t("Decrease stock")}</option></select></label>}
        {createsBatch ? <>
          <label className="rp-field">{t("Batch code (optional)")}<input name="code" maxLength={40} spellCheck={false} /></label>
          <label className="rp-field">{t("Expiry date (optional)")}<input name="expiry" type="date" min={DEMO_TODAY} /></label>
        </> : <label className="rp-field rp-op-wide">{t("Batch")}<select key={`${id}-${type}`} name="batch" defaultValue={choices.some((batch) => batch.id === batchId) ? batchId : ""} required={type === "expired"}>
          <option value="">{type === "expired" ? t("Select an expired batch") : t("Use batches with the closest expiry first")}</option>
          {choices.map((batch) => <option key={batch.id} value={batch.id}>{batch.code} · {displayQty(batch.quantity)} {product?.unit} · {displayDate(batch.expiry)}</option>)}
        </select></label>}
        <label className="rp-field rp-op-wide">{t("Reason")}<input name="note" required maxLength={120} placeholder={t("e.g. Count corrected after shelf check…")} /></label>
      </div>
      <div className="rp-actions rp-op-form-actions"><button className="rp-btn rp-outline" type="button" onClick={onClose}>{t("Cancel")}</button><button className="rp-btn rp-primary">{t("Record movement")}</button></div>
    </form>
  </Modal>;
}

export function Inventory({ state, role, commit, go, tab }: ScreenProps) {
  const { money, displayQty, displayDate } = useSampleFormat();
  const { t } = useLanguage();
  const [search, setQuery] = useState<string>();
  const query = search ?? (tab?.startsWith("sku:") ? tab.slice(4) : "");
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(0);
  const [editor, setEditor] = useState<{ id?: string; batchId?: string; type: MovementType } | null>(null);
  const batchId = tab?.startsWith("batch:") ? tab.slice(6) : undefined;
  const view = batchId || tab === "batches" ? "batches" : tab === "movements" ? "movements" : "stock";
  const switchView = (id: typeof view) => { setPage(0); setFilter(""); setQuery(undefined); go(id === "stock" ? "inventory" : `inventory/${id}`); };
  const rows = inventoryRows(state).filter(({ product, stock, expired }) => product.active || stock > 0 || expired > 0);
  const shown = rows.filter(({ product, status, expiring, expired }) => matchesProduct(product, query) && (
    !filter || view !== "stock" || (filter === "Expiry risk" ? expiring > 0 || expired > 0 : status === filter)
  ));
  const products = new Map(state.products.map((product) => [product.id, product]));
  const batches = state.batches.filter((batch) => (!batchId || batch.id === batchId) && batch.quantity > 0 && (batch.code.toLowerCase().includes(query.toLowerCase().trim()) || (products.has(batch.productId) && matchesProduct(products.get(batch.productId)!, query))));
  const dayInWeek = shiftDate(DEMO_TODAY, 7);
  const actions = useMemo(() => role === "owner" ? sampleStockActions(state) : undefined, [role, state]);
  const decisions = role === "owner" ? [inventoryDecisionLinks.risk, inventoryDecisionLinks.replenish] : [];
  const moves = state.movements.filter((movement) => products.has(movement.productId) && matchesProduct(products.get(movement.productId)!, query));
  const expiringSkus = rows.filter(({ expiring, expired }) => expiring > 0 || expired > 0).length;
  const lowSkus = rows.filter(({ status }) => status === "Low stock" || status === "Out of stock").length;
  const total = view === "stock" ? shown.length : view === "batches" ? batches.length : moves.length;
  const shownPage = Math.min(page, Math.max(0, Math.ceil(total / pageSize) - 1));
  const start = shownPage * pageSize;
  const end = start + pageSize;

  return <div className="rp-stack">
    <PageHead title={t("Inventory")} description={t("Monitor available stock, trace batches, and record every stock movement.")} action={
      <button className="rp-btn rp-outline" type="button" onClick={() => setEditor({ type: "stock-in" })}><Glyph name="plus" size={18} /> {" " + t("Record movement")}</button>
    } />
    {actions && <InventoryActionBrief items={actions} decisions={decisions} sample />}
    <dl className="rp-op-stats">
      <div><dt>{t("Products tracked")}</dt><dd>{rows.length}</dd></div>
      <div><dt>{t("Low or out of stock")}</dt><dd>{lowSkus}</dd></div>
      <div><dt>{t("Products with expiry risk")}</dt><dd><button className="rp-op-link" type="button" onClick={() => { switchView("stock"); setFilter("Expiry risk"); }}>{expiringSkus} <span className="rp-sr-only">{t("products with expiry risk")}</span><Glyph name="arrow" size={16} /></button></dd></div>
      {role === "owner" && <div><dt>{t("Available stock value")}</dt><dd>{money(rows.reduce((sum, row) => sum + row.value, 0))}</dd></div>}
    </dl>
    <InventoryNavigation active={view} onChange={switchView} showActions={role === "owner"} hasBrief={!!actions} decisions={decisions} />
    <Panel className="rp-trade-table rp-inventory-results">
      <div className="rp-toolbar">
        <SearchField name="inventory-search" value={query} onChange={(value) => { setQuery(value); setPage(0); }} placeholder={view === "batches" ? t("Search products or batch codes…") : t("Search products or SKUs…")} />
        {view === "stock" && <select name="stock-status" aria-label={t("Stock status")} value={filter} onChange={(event) => { setFilter(event.target.value); setPage(0); }}><option value="">{t("All stock statuses")}</option>{[...stockStatuses, "Expiry risk"].map((status) => <option key={status} value={status}>{t(status)}</option>)}</select>}
      </div>
      {total === 0 && <Empty title={view === "movements" ? t("No matching stock movements") : t("No matching inventory")} description={t("Try another search or filter. New stock movements appear after you record them.")} />}
      {total > 0 && view === "stock" && <Table label={t("Stock levels")} columns={["Product", "SKU", "Available", "Minimum", "Incoming", "Expiry risk", "Status", "Actions"]}>
        {shown.slice(start, end).map(({ product, stock, status, expiring, expired, incoming }) => <tr key={product.id}>
          <td><ProductName product={product} /></td><td translate="no">{product.sku}</td>
          <td className="rp-op-number"><strong>{displayQty(stock)}</strong> {product.unit}</td><td className="rp-op-number">{displayQty(product.minStock)}</td>
          <td className="rp-op-number">{incoming ? displayQty(incoming) : "—"}</td>
          <td>{expired ? <Tag tone="red">{displayQty(expired)} {" " + t("expired")}</Tag> : expiring ? <Tag tone="amber">{displayQty(expiring)} {" " + t("expiring")}</Tag> : "—"}</td>
          <td><StockTag status={status} /></td>
          <td><button className="rp-op-link" type="button" aria-label={t("Adjust {0} stock", [product.name])} onClick={() => setEditor({ id: product.id, type: "adjustment" })}>{t("Adjust stock")}</button></td>
        </tr>)}
      </Table>}
      {total > 0 && view === "batches" && <Table label={t("Inventory batches")} columns={["Batch", "Product", "Quantity", "Received", "Expiry date", "Condition", "Action"]}>
        {[...batches].sort((first, second) => (first.expiry ?? "9999").localeCompare(second.expiry ?? "9999")).slice(start, end).map((batch) => {
          const product = products.get(batch.productId);
          const condition = batch.expiry && batch.expiry < DEMO_TODAY ? "Expired" : batch.expiry && batch.expiry <= dayInWeek ? "Expiring soon" : "In stock";
          return <tr key={batch.id}><td translate="no">{batch.code}</td><td>{product ? <ProductName product={product} /> : batch.productId}</td><td className="rp-op-number">{displayQty(batch.quantity)} {product?.unit}</td><td>{displayDate(batch.receivedOn)}</td><td>{displayDate(batch.expiry)}{batch.expiry && batch.expiry >= DEMO_TODAY && <div className="rp-muted">{Math.round((Date.parse(batch.expiry) - Date.parse(DEMO_TODAY)) / 86_400_000)} {" " + t("days remaining")}</div>}</td><td><StockTag status={condition} /></td><td>{condition === "Expired" ? <button type="button" className="rp-op-link" onClick={() => setEditor({ id: batch.productId, batchId: batch.id, type: "expired" })}>{t("Record write-off")}<span className="rp-sr-only"> {" " + t("for") + " "}{batch.code}</span></button> : "—"}</td></tr>;
        })}
      </Table>}
      {total > 0 && view === "movements" && <Table label={t("Stock movement history")} columns={["Date", "Product", "Movement", "Quantity", "Reason"]}>
        {[...moves].sort((first, second) => second.date.localeCompare(first.date)).slice(start, end).map((movement) => {
          const product = products.get(movement.productId);
          return <tr key={movement.id}>
            <td>{displayDate(movement.date)}</td><td><ProductIdentity name={product?.name ?? movement.productId} src={product?.image} /></td><td>{movementLabels[movement.type]}</td><td className="rp-op-number">{displayQty(movement.quantity)}</td><td>{movement.note || "—"}</td>
          </tr>;
        })}
      </Table>}
      <Pager name={view === "batches" ? "batches" : view === "movements" ? "movements" : "products"} total={total} page={shownPage} pageSize={pageSize} setPage={setPage} />
    </Panel>
    {editor && <StockEditor state={state} commit={commit} productId={editor.id} batchId={editor.batchId} startingType={editor.type} onClose={() => setEditor(null)} />}
  </div>;
}
