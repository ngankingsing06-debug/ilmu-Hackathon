"use client";

import { useLanguage } from "./i18n";
import { useState } from "react";
import { movementTypes, type ProductInput, type ReadQuery, type ReadResult } from "../../retail/contracts";
import { useRead, useRetail } from "../../retail/live-state";
import { packshotMatch } from "../../retail/product-images";
import { AmountField, DataTable, FilterBar, FormModal, LabelStatus, PageControls, RecordPicker, RemoteState, ResourceTable, TextField, numericField, stringField, useAllowed, useDisplay } from "./live-controls";
import { Empty, FilePicker, Glyph, Modal, PageHead, Panel, Tabs, Tag } from "./view";

import { ProductIdentity, ProductImageField, ProductThumb } from "./product-identity";
import { InsightLinks, inventoryDecisionLinks, InventoryNavigation } from "./workflow";
import { LiveInventoryActionBrief } from "./inventory-action-brief";
import { optimizationHref } from "./navigation";

import { RevenueChart } from "./revenue-chart";
import { ConversationHistory } from "./procurement";
import { CatalogGallery, CatalogViewControl, type CatalogView } from "./catalog";
import { ConnectionNotice, ConnectionsLive, salesTabs } from "./integration";

type Product = ReadResult<"product">;
type Supplier = ReadResult<"supplier">;

export function ProductsLive({ id }: { id?: string }) {
  return id ? <ProductDetail key={id} id={id} /> : <LiveCatalog />;
}

function provenance(item: Product) {
  if (item.syncState === "conflict") return "Sync conflict";
  if (item.syncState === "pending") return "Pending sync";
  if (item.syncState === "synced") return "Synced";
  return item.source === "stockvia" ? "Stockvia" : item.source === "business-database" ? "Business database" : undefined;
}

function LiveCatalog() {
  const { t } = useLanguage();
  const [adding, setAdding] = useState(false);
  const [layout, setLayout] = useState<CatalogView>("grid");
  const [query, setQuery] = useState<ReadQuery>({});
  const [cursor, setCursor] = useState<string>();
  const canSave = useAllowed("saveProduct");
  const { money } = useDisplay();
  const { session } = useRetail();
  const grouped = session.actions.includes("viewProductVariants");
  const products = useRead("products", { ...query, cursor, limit: 25, kind: grouped ? "families" : undefined });
  return <>
    <PageHead title={t("Product catalog")} description={t("Browse master records, packaging and prices by SKU.")}
      action={<>{session.actions.includes("viewIntegrations") && session.sections.includes("settings") && <a className="rp-btn rp-outline" href="#settings/integrations">{t("Catalog data source")}</a>}{canSave && <button className="rp-btn rp-primary" type="button" onClick={() => setAdding(true)}><Glyph name="plus" /> {" " + t("Add product")}</button>}</>} />
    <div className="rp-catalog-search">
      <FilterBar searchLabel={t("Search records")} filters={[{ name: "category", label: "Category" }, { name: "brand", label: "Brand" }, { name: "status", label: "Status", options: ["Active", "Archived"] }]} apply={(value) => { setQuery(value); setCursor(undefined); }} />
      <CatalogViewControl value={layout} change={setLayout} />
    </div>
    {products.result.status === "ready" ? <>
      {layout === "grid" ? <CatalogGallery items={products.result.data.items.map((item) => ({ ...item, name: item.familyName ?? item.name, price: money(item.sellingPrice), image: item.imageUrl, count: item.variantCount, provenance: provenance(item) }))} />
        : <Panel className="rp-catalog"><DataTable label={t("Product catalog")} items={products.result.data.items} rowKey={(item) => item.id} columns={[
          { label: "Product", render: (item) => <a className="rp-op-product-link" href={`#products/${encodeURIComponent(item.id)}`}><ProductIdentity name={item.familyName ?? item.name} detail={[item.brand, item.packaging].filter(Boolean).join(" · ")} src={item.imageUrl} /></a> },
          { label: "SKU / variants", render: (item) => (item.variantCount ?? 1) > 1 ? `${item.variantCount} variants` : item.sku },
          { label: "Category", render: (item) => item.category },
          { label: "Selling price", render: (item) => (item.variantCount ?? 1) > 1 ? "See variants" : money(item.sellingPrice) },
          { label: "Source", render: (item) => provenance(item) ?? "—" },
          { label: "Status", render: (item) => <LabelStatus value={item.active ? "Active" : "Archived"} /> },
        ]} /></Panel>}
      <PageControls page={products.result.data} move={setCursor} />
    </> : <RemoteState loading={products.result.status === "loading"} error={products.result.status === "error" ? products.result.error : undefined} retry={products.retry} />}
    {adding && <ProductForm close={() => setAdding(false)} />}
  </>;
}

function ProductDetail({ id }: { id: string }) {
  const { t } = useLanguage();
  const data = useRead("product", { id });
  const [edit, setEdit] = useState(false);
  const [archive, setArchive] = useState(false);
  const canSave = useAllowed("saveProduct");
  const canArchive = useAllowed("archiveProduct");
  const { money, quantity } = useDisplay();
  const { submit, go, session } = useRetail();
  if (data.result.status !== "ready") return <RemoteState loading={data.result.status === "loading"} error={data.result.status === "error" ? data.result.error : undefined} retry={data.retry} />;
  const product = data.result.data;
  return <>
    <PageHead title={product.name} description={`${product.category} · ${product.sku}`}
      action={<><a className="rp-btn rp-outline" href="#products">{t("All products")}</a>{session.sections.includes("inventory") && <a className="rp-btn rp-outline" href={`#inventory/sku:${encodeURIComponent(product.sku)}`}>{t("View stock")}</a>}{session.sections.includes("promotions") && <a className="rp-btn rp-outline" href={optimizationHref(product.id)}>{t("Stock optimization")}</a>}{canSave && (product.editable ?? product.source !== "business-database") && <button type="button" className="rp-btn rp-primary" onClick={() => setEdit(true)}>{t("Edit product")}</button>}</>} />
    <Panel title={t("Product details")} action={<LabelStatus value={product.active ? "Active" : "Archived"} />}>
      <div className="rp-product-detail"><ProductThumb name={product.name} src={product.imageUrl} large />
      <dl className="rp-definition"><div><dt>{t("Barcode")}</dt><dd>{product.barcode || "—"}</dd></div><div><dt>{t("Brand")}</dt><dd>{product.brand || "—"}</dd></div><div><dt>{t("Available")}</dt><dd>{quantity(product.available)} {product.unit}</dd></div><div><dt>{t("Minimum")}</dt><dd>{quantity(product.minimum)} {product.unit}</dd></div><div><dt>{t("Selling price")}</dt><dd>{money(product.sellingPrice)}</dd></div>{product.costPrice !== undefined && <div><dt>{t("Cost price")}</dt><dd>{money(product.costPrice)}</dd></div>}</dl>
      </div>
      {canArchive && (product.editable ?? product.source !== "business-database") && product.active && <button type="button" className="rp-btn rp-danger" onClick={() => setArchive(true)}>{t("Archive product")}</button>}
    </Panel>
    {product.familyId && session.actions.includes("viewProductVariants") && <ResourceTable resource="productVariants" title={t("Product variants")} query={{ familyId: product.familyId }} rowKey={(row) => row.id} searchable={false} columns={[
      { label: "Variant", render: (row) => <a className="rp-op-product-link" href={`#products/${encodeURIComponent(row.id)}`}><ProductIdentity name={row.name} src={row.imageUrl} detail={row.packaging} /></a> },
      { label: "SKU", render: (row) => row.sku }, { label: "Barcode", render: (row) => row.barcode || "—" },
      { label: "Selling price", render: (row) => money(row.sellingPrice) }, { label: "Available", render: (row) => `${quantity(row.available)} ${row.unit}` },
    ]} />}
    {edit && <ProductForm product={product} close={() => setEdit(false)} />}
    {archive && <FormModal title={t("Archive {0}?", [product.name])} description={t("The product will leave active sale and purchase lists. Historical records remain available.")} submitLabel={t("Archive product")} close={() => setArchive(false)}
      save={async () => {
        const saved = await submit("archiveProduct", { id, version: product.version }, "Product archived.");
        if (saved) go("products");
        return !!saved;
      }}><p className="rp-muted">{t("Review any open stock or orders before archiving this item.")}</p></FormModal>}
  </>;
}

function ProductForm({ product, close }: { product?: Product; close: () => void }) {
  const { t } = useLanguage();
  const { submit, session, service } = useRetail();
  const [lookup, setLookup] = useState(false);
  const [selectedPhoto, setSelectedPhoto] = useState<{ url: string; selection: number }>();
  const [uploading, setUploading] = useState(false);
  const canLookup = !!product && session.actions.includes("findProductPhotos");
  const canUpload = !!product && session.actions.includes("uploadProductPhoto");
  const photos = useRead("productPhotoCandidates", { id: product?.id, limit: 12 }, canLookup && lookup);
  const rank = { barcode: 3, "brand-size": 2, review: 1, conflict: 0 };
  const candidates = photos.result.status === "ready" && product ? photos.result.data.items.map((candidate) => ({ candidate, match: packshotMatch(product, candidate) }))
    .sort((left, right) => Number(right.candidate.licensePermitsUse === true) - Number(left.candidate.licensePermitsUse === true)
      || rank[right.match] - rank[left.match]
      || Math.min(right.candidate.width ?? 0, right.candidate.height ?? 0) - Math.min(left.candidate.width ?? 0, left.candidate.height ?? 0)) : [];
  return <FormModal title={product ? t("Edit product") : t("Add product")} submitLabel={t("Save product")} ready={!uploading} close={close} save={async (fields) => {
    const input: ProductInput = {
      name: stringField(fields, "name"), sku: stringField(fields, "sku"), barcode: stringField(fields, "barcode"),
      brand: stringField(fields, "brand"), category: stringField(fields, "category"), unit: stringField(fields, "unit"),
      sellingPrice: numericField(fields, "price"), minimum: numericField(fields, "minimum"), active: !product || product.active || fields.get("active") === "on",
      costPrice: stringField(fields, "cost") ? numericField(fields, "cost") : undefined,
      imageUrl: stringField(fields, "image") || undefined,
      packaging: stringField(fields, "packaging") || undefined,
    };
    return !!await submit("saveProduct", { ...input, id: product?.id, version: product?.version }, "Product saved.");
  }}>
    <div className="rp-fields">
      <TextField label={t("Name")} name="name" value={product?.name} /><TextField label={t("SKU")} name="sku" value={product?.sku} />
      <TextField label={t("Barcode")} name="barcode" value={product?.barcode} required={false} /><TextField label={t("Brand")} name="brand" value={product?.brand} required={false} />
      <TextField label={t("Category")} name="category" value={product?.category} /><TextField label={t("Stock unit")} name="unit" value={product?.unit} />
      <TextField label={t("Packaging size")} name="packaging" value={product?.packaging} required={false} /><AmountField label={t("Selling price")} name="price" value={product?.sellingPrice} />{(!product || product.costPrice !== undefined) && <AmountField label={t("Cost price")} name="cost" value={product?.costPrice} required={false} />}
      <AmountField label={t("Restock minimum")} name="minimum" value={product?.minimum ?? 0} step=".001" />
      <ProductImageField key={selectedPhoto?.selection ?? 0} current={selectedPhoto?.url ?? product?.imageUrl} productName={product?.name} busyChange={setUploading}
        upload={canUpload ? (file, signal) => service.uploadProductPhoto({ id: product.id, version: product.version }, file, { csrfToken: session.csrfToken, key: crypto.randomUUID() }, signal) : undefined} />
      {product && <div className="rp-full rp-stack">{canLookup ? <div><button type="button" className="rp-btn rp-outline" disabled={uploading} onClick={() => { setLookup(true); if (lookup) photos.retry(); }}><Glyph name="search" size={16} /> {t(lookup ? "Search again" : "Find packshots")}</button></div> : <p className="rp-muted">{t("Automatic image lookup is unavailable for this workspace. You can enter an approved HTTPS product image URL.")}</p>}
        {lookup && (photos.result.status === "ready" ? candidates.length ? <ul className="rp-action-list">{candidates.map(({ candidate, match }) => <li key={candidate.id}>
          <ProductIdentity name={candidate.title} src={candidate.url} detail={[candidate.brand, candidate.packaging, candidate.barcode ?? t("Barcode not supplied")].join(" · ")} />
          <div><Tag tone={match === "conflict" ? "red" : match === "review" ? "amber" : "green"}>{t({ barcode: "Barcode match", "brand-size": "Brand and size match", review: "Check product details", conflict: "Product details conflict" }[match])}</Tag>
            <p><a href={candidate.sourceUrl} target="_blank" rel="noreferrer">{candidate.license}</a>{candidate.licensePermitsUse !== true && <> · {t("Usage rights unverified")}</>}</p></div>
          <button type="button" className="rp-btn rp-outline" disabled={uploading || match === "conflict" || candidate.licensePermitsUse !== true}
            onClick={() => setSelectedPhoto((previous) => ({ url: candidate.url, selection: (previous?.selection ?? 0) + 1 }))}>{t("Use packshot")}</button>
        </li>)}</ul> : <Empty title={t("No matching packshots")} description={t("Confirm the SKU, brand and pack size or enter a verified URL.")} />
          : <RemoteState loading={photos.result.status === "loading"} error={photos.result.status === "error" ? photos.result.error : undefined} retry={photos.retry} />)}
      </div>}
      {product && !product.active && <label className="rp-check"><input type="checkbox" name="active" /> {" " + t("Restore to active catalog")}</label>}
    </div>
  </FormModal>;
}

export function InventoryLive({ tab }: { tab?: string }) {
  const { t } = useLanguage();
  const batchId = tab?.startsWith("batch:") ? tab.slice(6) : undefined;
  const active = batchId || tab === "batches" ? "batches" : tab === "movements" ? "movements" : "stock";
  const { submit, go, session } = useRetail();
  const canAdjust = useAllowed("adjustStock");
  const [adjust, setAdjust] = useState(false);
  const [writeOff, setWriteOff] = useState<ReadResult<"batches">["items"][number]>();
  const [movement, setMovement] = useState<ReadResult<"movements">["items"][number]>();
  const [kind, setKind] = useState<"stock-in" | "stock-out" | "adjustment" | "damaged" | "expired">("stock-in");
  const { quantity, date, money } = useDisplay();
  const stats = useRead("dashboard", {}, session.sections.includes("dashboard"));
  const summary = stats.result.status === "ready" && session.sections.includes("dashboard") ? stats.result.data : undefined;
  const [stockFilter, setStockFilter] = useState("");
  const sku = tab?.startsWith("sku:") ? tab.slice(4) : undefined;
  const showActions = session.sections.includes("promotions");
  const hasBrief = showActions && session.actions.includes("viewStockRecoveryCases");
  const decisions = [
    ...(session.sections.includes("insights") ? [inventoryDecisionLinks.risk] : []),
    ...(session.sections.includes("purchasing") ? [inventoryDecisionLinks.replenish] : []),
  ];
  return <>
    <PageHead title={t("Inventory")} description={t("Check available stock, batch expiry and movement history.")}
      action={canAdjust && <button className="rp-btn rp-outline" type="button" onClick={() => { setWriteOff(undefined); setKind("stock-in"); setAdjust(true); }}>{t("Record stock movement")}</button>} />
    {hasBrief && <LiveInventoryActionBrief decisions={decisions} />}
    {summary && <dl className="rp-op-stats">
      <div><dt>{t("Active products")}</dt><dd>{quantity(summary.activeProducts)}</dd></div>
      <div><dt>{t("Low stock")}</dt><dd><button className="rp-op-link" type="button" onClick={() => { setStockFilter("Low stock"); go("inventory/stock"); }}>{quantity(summary.lowStock)} <span className="rp-sr-only">{t("products with low stock")}</span><Glyph name="arrow" size={16} /></button></dd></div>
      {summary.inventoryValue !== undefined && <div><dt>{t("Inventory value")}</dt><dd>{money(summary.inventoryValue)}</dd></div>}
    </dl>}
    <InventoryNavigation active={active} showActions={showActions} hasBrief={hasBrief} decisions={decisions}
      onChange={(value) => { setStockFilter(""); go(`inventory/${value}`); }} />
    {active === "stock" && <ResourceTable key={`${stockFilter}:${sku ?? ""}`} resource="inventory" className="rp-trade-table rp-inventory-results" query={{ status: stockFilter || undefined, q: sku }} title={t("Stock levels")} rowKey={(item) => item.productId}
      filters={[{ name: "status", label: "Stock status", options: ["In stock", "Low stock", "Out of stock", "Overstock"] }]}
      columns={[{ label: "Product", render: (item) => <ProductIdentity name={item.productName} detail={[item.brand, item.packaging, item.sku].filter(Boolean).join(" · ")} src={item.imageUrl} /> },
        { label: "Available", render: (item) => `${quantity(item.available)} ${item.unit}` }, { label: "Minimum", render: (item) => quantity(item.minimum) }, { label: "Incoming", render: (item) => quantity(item.incoming) },
        { label: "Next expiry", render: (item) => date(item.nextExpiry) }, { label: "Stock cover", render: (item) => item.daysRemaining === undefined ? "—" : t(item.daysRemaining === 1 ? "{0} day" : "{0} days", [quantity(item.daysRemaining)]) },
        { label: "Status", render: (item) => <LabelStatus value={item.status} /> }]} />}
    {active === "batches" && <ResourceTable resource="batches" query={{ id: batchId }} className="rp-trade-table" title={t("Inventory batches")} rowKey={(item) => item.id}
      columns={[{ label: "Batch", render: (item) => item.code }, { label: "Product", render: (item) => <ProductIdentity name={item.productName} detail={[item.brand, item.packaging, item.sku].filter(Boolean).join(" · ")} src={item.imageUrl} /> },
        { label: "Quantity", render: (item) => `${quantity(item.quantity)} ${item.unit}` }, { label: "Received", render: (item) => date(item.receivedOn) },
        { label: "Expiry", render: (item) => {
          const days = item.expiresOn ? Math.round((Date.parse(item.expiresOn) - Date.parse(session.workspace.businessDate)) / 86_400_000) : null;
          return <>{date(item.expiresOn)}{item.condition === "unsafe" ? <div><Tag tone="red">{t("Unsafe")}</Tag></div> : days !== null && <div>{days < 0 ? <LabelStatus value="Expired" /> : <span className={days <= 7 ? "rp-warning-text" : "rp-muted"}>{days} {" " + t("days remaining")}</span>}</div>}</>;
        } },
        ...(canAdjust ? [{ label: "Action", render: (item: ReadResult<"batches">["items"][number]) => item.quantity > 0 &&
          (item.condition === "unsafe" || item.condition === "expired" || (item.expiresOn && item.expiresOn < session.workspace.businessDate))
          ? <button type="button" className="rp-op-link" onClick={() => { setWriteOff(item); setKind(item.condition === "unsafe" ? "damaged" : "expired"); setAdjust(true); }}>{t("Record write-off")}<span className="rp-sr-only"> {" " + t("for") + " "}{item.code}</span></button> : "—" }] : []),
      ]} />}
    {active === "movements" && <ResourceTable resource="movements" className="rp-trade-table" title={t("Stock movements")} rowKey={(item) => item.id} dateRange
      filters={[{ name: "kind", label: "Movement type", options: [...movementTypes] }]}
      columns={[{ label: "Product", render: (item) => <ProductIdentity name={item.productName} detail={item.sku} src={item.imageUrl} /> }, { label: "Date", render: (item) => date(item.date) }, { label: "Type", render: (item) => t(item.type) }, { label: "Quantity", render: (item) => `${quantity(item.quantity)} ${item.unit}` }, { label: "Reference", render: (item) => item.note || "—" },
        { label: "Detail", render: (item) => <button className="rp-btn rp-outline" type="button" onClick={() => setMovement(item)}>{t("Review movement")}<span className="rp-sr-only"> {item.id}</span></button> }]} />}
    {movement && <MovementDetail item={movement} close={() => setMovement(undefined)} />}
    {adjust && <FormModal title={writeOff ? t(kind === "damaged" ? "Record write-off" : "Record expired stock write-off") : t("Record stock movement")} submitLabel={t("Record movement")} close={() => setAdjust(false)} save={async (fields) => !!await submit("adjustStock", {
      productId: stringField(fields, "product"), type: kind, quantity: numericField(fields, "quantity"), note: stringField(fields, "note"),
      batchId: writeOff?.id, batchCode: stringField(fields, "batch") || undefined, expiresOn: stringField(fields, "expiry") || undefined,
    }, "Stock movement recorded.")}>
      <div className="rp-stack">
        {writeOff ? <div className="rp-source-banner">
          <ProductIdentity name={writeOff.productName} detail={writeOff.code} src={writeOff.imageUrl} />
          <input type="hidden" name="product" value={writeOff.productId} /><input type="hidden" name="batch" value={writeOff.code} />
        </div> : <><RecordPicker resource="productOptions" label={t("Product")} name="product" />
        <label className="rp-field">{t("Movement type")}<select value={kind} onChange={(event) => setKind(event.target.value as typeof kind)}><option value="stock-in">{t("Stock in")}</option><option value="stock-out">{t("Stock out")}</option><option value="adjustment">{t("Adjustment")}</option><option value="damaged">{t("Damaged")}</option><option value="expired">{t("Expired")}</option></select></label></>}
        <div className="rp-fields"><AmountField label={kind === "adjustment" ? t("Quantity change (positive or negative)") : t("Quantity")} name="quantity" min={kind === "adjustment" ? -999999999 : .001} max={writeOff?.quantity} value={writeOff?.quantity} step=".001" />
          {!writeOff && <TextField label={t("Batch code")} name="batch" required={kind === "expired" || kind === "damaged"} />}
          {kind === "stock-in" && <TextField label={t("Expiry date")} name="expiry" type="date" required={false} />}
          <TextField label={t("Reason or reference")} name="note" />
        </div>
      </div>
    </FormModal>}
  </>;
}

function MovementDetail({ item, close }: { item: ReadResult<"movements">["items"][number]; close: () => void }) {
  const { t, locale } = useLanguage();
  const { session } = useRetail();
  const { money, date, quantity } = useDisplay();
  const details = item.details;
  const time = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short", timeZone: session.workspace.timeZone });
  const waste = item.type === "damaged" || item.type === "expired";
  return <Modal title={t(waste ? "Write-off details" : "Movement details")} description={item.id} onClose={close}>
    <div className="rp-stack">
      <ProductIdentity name={item.productName} detail={item.sku} src={item.imageUrl} />
      <dl className="rp-definition">
        <div><dt>{t("Movement type")}</dt><dd>{t(item.type)}</dd></div>
        <div><dt>{t("Quantity")}</dt><dd>{quantity(waste ? Math.abs(item.quantity) : item.quantity)} {item.unit}</dd></div>
        <div><dt>{t("Reason or reference")}</dt><dd>{item.note || "—"}</dd></div>
        <div><dt>{t("Date")}</dt><dd>{details?.occurredAt ? time.format(new Date(details.occurredAt)) : date(item.date)}</dd></div>
        <div><dt>{t("Batch code")}</dt><dd translate="no">{details?.batchCode ?? "—"}</dd></div>
        <div><dt>{t("Recorded by")}</dt><dd translate="no">{details?.actor ?? "—"}</dd></div>
        {waste && details?.actualLoss !== undefined && <div><dt>{t("Recorded inventory loss")}</dt><dd>{money(details.actualLoss)}</dd></div>}
        {details?.evidence && <div><dt>{t("Evidence")}</dt><dd>{details.evidence}</dd></div>}
        {details?.correctionReference && <div><dt>{t("Correction reference")}</dt><dd translate="no">{details.correctionReference}</dd></div>}
      </dl>
      {waste && <p className="rp-muted">{t("A write-off correction needs a linked ledger entry. This record is preserved.")}</p>}
      {waste && session.sections.includes("reports") && <a className="rp-inline-link" href="#reports/inventory" onClick={close}>{t("Inventory report")}</a>}
    </div>
  </Modal>;
}

function Receipt({ id, close }: { id: string; close: () => void }) {
  const { t } = useLanguage();
  const receipt = useRead("sale", { id });
  const { money, quantity, date } = useDisplay();
  return <Modal title={t("Receipt {0}", [id])} onClose={close}>
    {receipt.result.status === "ready" ? <div className="rp-stack">
      <p className="rp-muted">{date(receipt.result.data.date)} · {receipt.result.data.channel}</p>
      <DataTable label={t("Receipt lines")} items={receipt.result.data.lines} rowKey={(item) => item.id}
        columns={[{ label: "Product", render: (item) => <ProductIdentity name={item.productName} src={item.imageUrl} detail={[item.brand, item.packaging, item.sku].filter(Boolean).join(" · ")} /> }, { label: "Quantity", render: (item) => `${quantity(item.quantity)} ${item.unit}` }, { label: "Unit price", render: (item) => money(item.unitPrice) }, { label: "Total", render: (item) => money(item.total) }]} />
      <dl className="rp-definition"><div><dt>{t("Discount")}</dt><dd>{money(receipt.result.data.discount)}</dd></div><div><dt>{t("Total")}</dt><dd>{money(receipt.result.data.total)}</dd></div></dl>
    </div> : <RemoteState loading={receipt.result.status === "loading"} error={receipt.result.status === "error" ? receipt.result.error : undefined} retry={receipt.retry} />}
  </Modal>;
}

export function SalesLive({ tab }: { tab?: string }) {
  const { t } = useLanguage();
  const { session, go } = useRetail();
  const allowImport = useAllowed("importSales");
  const { submit } = useRetail();
  const { money, date, quantity } = useDisplay();
  const [receipt, setReceipt] = useState<string>();
  const [importing, setImporting] = useState(false);
  const [importAccepted, setImportAccepted] = useState(false);
  const [csv, setCsv] = useState("");
  const [fileError, setFileError] = useState("");
  const [reading, setReading] = useState(false);
  const view = salesTabs.find((item) => item.id === tab)?.id ?? "transactions";
  return <>
    <PageHead title={t("Sales")} description={t("Review external POS transactions, product performance and synchronization.")}
      action={<>{allowImport && <button type="button" className="rp-btn rp-outline" onClick={() => { setCsv(""); setFileError(""); setImporting(true); }}>{t("Import sales CSV")}</button>}</>} />
    <div className="rp-viewbar"><Tabs items={salesTabs} value={view} onChange={(id) => go(`sales/${id}`)} />
    {session.sections.includes("insights") && <InsightLinks items={[{ href: "#insights/forecast", label: "Demand forecast" }, { href: "#insights/basket", label: "Market basket", icon: "link" }]} />}</div>
    {view === "integration" && <><ConnectionNotice /><ConnectionsLive salesOnly /></>}
    {importAccepted && view !== "integration" && <p className="rp-source-banner" role="status">{t("Import request accepted. Review the run for actual results.")}{" "}
      {session.actions.includes("viewSyncRuns") && <a className="rp-inline-link" href="#sales/integration">{t("Review import result")}</a>}</p>}
    {view !== "integration" && session.actions.includes("viewSalesOverview") && <SalesOverview />}
    {view === "transactions" && <ResourceTable resource="sales" title={t("Transactions")} dateRange rowKey={(item) => item.id} columns={[
      { label: "Receipt", render: (item) => item.id }, { label: "Date", render: (item) => date(item.date) },
      { label: "Items", render: (item) => item.itemCount }, { label: "Source", render: (item) => item.channel },
      { label: "Total", render: (item) => money(item.total) }, { label: "Action", render: (item) => <button className="rp-btn rp-outline" type="button" onClick={() => setReceipt(item.id)}>{t("View")}<span className="rp-sr-only"> {" " + t("receipt") + " "}{item.id}</span></button> },
    ]} />}
    {(view === "products" || view === "categories") && (session.actions.includes("viewSalesBreakdown") ? <ResourceTable key={view} resource="salesBreakdown" query={{ kind: view }} dateRange title={view === "products" ? t("Sales by product") : t("Sales by category")} rowKey={(row) => row.id} columns={[
      { label: view === "products" ? "Product" : "Category", render: (row) => view === "products" ? <ProductIdentity name={row.label} src={row.imageUrl} detail={[row.brand, row.packaging, row.sku].filter(Boolean).join(" · ")} /> : row.label },
      { label: "Quantity sold", render: (row) => view === "products" ? `${quantity(row.quantity)} ${row.unit ?? ""}` : quantity(row.quantity) },
      { label: "Net sales", render: (row) => money(row.revenue) },
    ]} /> : <Panel title={t("Sales breakdown")}><Empty title={t("Breakdown unavailable")} description={t("The connected sales service must provide product and category totals for the selected period.")} /></Panel>)}
    {receipt && <Receipt id={receipt} close={() => setReceipt(undefined)} />}
    {importing && <FormModal title={t("Import sales CSV")} description={t("Use the shop's POS CSV export. Each sold line takes the units off stock once; importing the same receipts again changes nothing.")} ready={!reading && !!csv.trim() && !fileError} submitLabel={t("Import transactions")} close={() => setImporting(false)}
      save={async (fields) => {
        if (reading) return false;
        const result = await submit("importSales", { csv: stringField(fields, "csv"), mode: "affect-inventory" }, "Transaction import accepted.");
        if (result) setImportAccepted(true);
        return !!result;
      }}>
      <div className="rp-stack">
        <FilePicker label={t("CSV file")} name="file" accept=".csv,text/csv" disabled={reading} onSelect={async (file) => {
          setCsv("");
          setFileError("");
          if (!file.name.toLowerCase().endsWith(".csv")) { setFileError("Choose a .csv export."); return; }
          if (file.size > 2_000_000) { setFileError("Choose a file under 2 MB or split the file by date."); return; }
          setReading(true);
          try { setCsv(await file.text()); }
          catch { setFileError("Could not read this file. Try another file or paste CSV text."); }
          finally { setReading(false); }
        }} />
        {fileError && <p className="rp-inline-error" role="alert">{t(fileError)}</p>}
        {reading && <p role="status">{t("Reading CSV…")}</p>}
        <label className="rp-field">{t("CSV text")}<textarea name="csv" required disabled={reading} maxLength={2_000_000} value={csv} onChange={(event) => { setCsv(event.target.value); setFileError(""); }} /></label>
      </div>
    </FormModal>}
  </>;
}

function SalesOverview() {
  const { t } = useLanguage();
  const [days, setDays] = useState(30);
  const overview = useRead("salesOverview", { days });
  const { money, quantity, date } = useDisplay();
  return <Panel className="rp-performance" title={t("Sales overview")} description={t("Recorded POS revenue for this overview period.")} action={<label className="rp-range"><span className="rp-sr-only">{t("Sales overview period")}</span><select value={days} onChange={(event) => setDays(Number(event.target.value))}><option value={1}>{t("Today")}</option><option value={7}>{t("Last 7 days")}</option><option value={30}>{t("Last 30 days")}</option></select></label>}>
    {overview.result.status === "ready" ? <>
      <dl className="rp-op-stats"><div><dt>{t("Net sales")}</dt><dd>{money(overview.result.data.revenue)}</dd></div><div><dt>{t("Transactions")}</dt><dd>{quantity(overview.result.data.transactions)}</dd></div>
        {overview.result.data.averageReceipt !== undefined && <div><dt>{t("Average receipt")}</dt><dd>{money(overview.result.data.averageReceipt)}</dd></div>}
        {overview.result.data.discounts !== undefined && <div><dt>{t("Discounts")}</dt><dd>{money(overview.result.data.discounts)}</dd></div>}
      </dl>
      {overview.result.data.trend.length > 0 && <RevenueChart wide data={overview.result.data.trend} formatMoney={money} formatDate={date} />}
    </> : <RemoteState loading={overview.result.status === "loading"} error={overview.result.status === "error" ? overview.result.error : undefined} retry={overview.retry} />}
  </Panel>;
}

export function SuppliersLive({ id }: { id?: string }) {
  const { t } = useLanguage();
  const { session, go } = useRetail();
  const canSave = useAllowed("saveSupplier");
  const [adding, setAdding] = useState(false);
  if (id && id !== "catalog") return <SupplierDetail key={id} id={id} />;
  return <>
    <PageHead title={t("Suppliers")} description={t("Manage supplier contacts and purchasing terms.")}
      action={canSave && <button className="rp-btn rp-primary" type="button" onClick={() => setAdding(true)}><Glyph name="plus" /> {" " + t("Add supplier")}</button>} />
    <Tabs items={[{ id: "directory", label: "Supplier directory" }, ...(session.actions.includes("viewQuotes") ? [{ id: "catalog", label: "Quotes & catalog" }] : [])]} value={id === "catalog" ? "catalog" : "directory"} onChange={(value) => go(value === "catalog" ? "suppliers/catalog" : "suppliers")} />
    {id === "catalog" && session.actions.includes("viewQuotes") ? <QuoteCatalog /> : <ResourceTable resource="suppliers" title={t("Supplier directory")} rowKey={(item) => item.id} filters={[{ name: "status", label: "Status", options: ["Active", "Inactive"] }]}
      columns={[{ label: "Supplier", render: (item) => <a className="rp-inline-link" href={`#suppliers/${encodeURIComponent(item.id)}`}>{item.name}</a> }, { label: "Contact", render: (item) => item.contact || "—" }, { label: "Email", render: (item) => item.email || "—" }, { label: "Phone", render: (item) => item.phone || "—" }, { label: "Status", render: (item) => <LabelStatus value={item.active ? "Active" : "Inactive"} /> }]} />}
    {adding && <SupplierForm close={() => setAdding(false)} />}
  </>;
}

function QuoteCatalog() {
  const { t } = useLanguage();
  const { money, date, quantity } = useDisplay();
  const { session } = useRetail();
  return <ResourceTable resource="quotes" title={t("Supplier catalog")} description={t("Search by SKU or supplier. Compare quotes for the same SKU from Purchasing.")} rowKey={(row) => row.id} columns={[
    { label: "Product", render: (row) => <ProductIdentity name={row.productName} src={row.imageUrl} /> },
    { label: "Supplier", render: (row) => <a href={`#suppliers/${encodeURIComponent(row.supplierId)}`}>{row.supplierName}</a> },
    { label: "Unit cost", render: (row) => money(row.unitCost) }, { label: "Minimum / pack", render: (row) => `${quantity(row.minimum)} / ${quantity(row.packSize)}` },
    { label: "Delivery", render: (row) => `${money(row.deliveryFee)} · ${t(row.leadDays === 1 ? "{0} day" : "{0} days", [quantity(row.leadDays)])}` }, { label: "Recorded", render: (row) => date(row.recordedOn) },
    ...(session.sections.includes("purchasing") ? [{ label: "Comparison", render: (row: ReadResult<"quotes">["items"][number]) => <a href={`#purchasing/${encodeURIComponent(row.productId)}`}>{t("Compare quotes")}</a> }] : []),
  ]} />;
}

function SupplierDetail({ id }: { id: string }) {
  const { t } = useLanguage();
  const data = useRead("supplier", { id });
  const [editing, setEditing] = useState(false);
  const canSave = useAllowed("saveSupplier");
  const { money, date } = useDisplay();
  const { session } = useRetail();
  if (data.result.status !== "ready") return <RemoteState loading={data.result.status === "loading"} error={data.result.status === "error" ? data.result.error : undefined} retry={data.retry} />;
  const supplier = data.result.data;
  return <>
    <PageHead title={supplier.name} description={t("Supplier profile and activity")} action={<><a className="rp-btn rp-outline" href="#suppliers">{t("All suppliers")}</a>{canSave && <button className="rp-btn rp-primary" type="button" onClick={() => setEditing(true)}>{t("Edit supplier")}</button>}</>} />
    <Panel title={t("Contact details")} action={<LabelStatus value={supplier.active ? "Active" : "Inactive"} />}>
      <dl className="rp-definition"><div><dt>{t("Contact")}</dt><dd>{supplier.contact || "—"}</dd></div><div><dt>{t("Email")}</dt><dd>{supplier.email || "—"}</dd></div><div><dt>{t("Phone")}</dt><dd>{supplier.phone || "—"}</dd></div></dl>
    </Panel>
    {session.sections.includes("purchasing") && <ResourceTable resource="quotes" title={t("Supplier quotations")} rowKey={(item) => item.id} query={{ id, kind: "supplier-history" }}
      columns={[{ label: "Product", render: (item) => <ProductIdentity name={item.productName} src={item.imageUrl} /> }, { label: "Unit cost", render: (item) => money(item.unitCost) }, { label: "Delivery", render: (item) => money(item.deliveryFee) }, { label: "Lead days", render: (item) => item.leadDays }, { label: "Recorded", render: (item) => date(item.recordedOn) }]} />}
    <ConversationHistory id={id} kind="supplier" />
    {editing && <SupplierForm supplier={supplier} close={() => setEditing(false)} />}
  </>;
}

function SupplierForm({ supplier, close }: { supplier?: Supplier; close: () => void }) {
  const { t } = useLanguage();
  const { submit } = useRetail();
  return <FormModal title={supplier ? t("Edit supplier") : t("Add supplier")} submitLabel={t("Save supplier")} close={close} save={async (fields) => !!await submit("saveSupplier", {
    id: supplier?.id, version: supplier?.version, name: stringField(fields, "name"), contact: stringField(fields, "contact"),
    email: stringField(fields, "email"), phone: stringField(fields, "phone"), active: fields.get("active") === "on",
  }, "Supplier saved.")}>
    <div className="rp-fields"><TextField label={t("Supplier name")} name="name" value={supplier?.name} /><TextField label={t("Contact name")} name="contact" value={supplier?.contact} required={false} />
      <TextField label={t("Email")} name="email" type="email" value={supplier?.email} required={false} /><TextField label={t("Telephone")} name="phone" type="tel" value={supplier?.phone} required={false} />
      <label className="rp-check"><input type="checkbox" name="active" defaultChecked={supplier?.active ?? true} /> {" " + t("Active supplier")}</label></div>
  </FormModal>;
}
